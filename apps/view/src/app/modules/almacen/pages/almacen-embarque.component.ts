import { ChangeDetectionStrategy, Component, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import type {
  BultoContenidoPedido,
  BultoContenidoResponse,
  ConsolaSurtidoAlmacen,
  EmbarqueCarga,
  EmbarquePedidoSinUnidad,
  EmbarquePosicion,
  EmbarqueUnidad,
} from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { motivoHttp } from '../shared/http-motivo';
import { EmbarqueService } from '../embarque.service';
import {
  ICONO_TONO,
  PALABRA_TONO,
  estibaInicial,
  estibasDe,
  filtrarUnidades,
  leerCampo,
  dondeEstaBulto,
  textoAvance,
  textoDelCampo,
  textoPendiente,
  tonoDeAcomodo,
  tonoDeEscaneo,
  type Tono,
} from './almacen-embarque.util';

type Modo = 'cargar' | 'acomodar' | 'ver';
interface Respuesta { tono: Tono; mensaje: string }

/**
 * `[GP.14]` `[GP.15]` `[GP.ST.6]` **Embarque** — cargar la unidad escaneando cada bulto (tipo `piso`).
 *
 * Ficha de pantalla: /almacen/embarque
 * 1. Ve, en orden: la unidad que carga y cuántos bultos van arriba; la estiba elegida y el campo de escaneo con
 *    el foco; la respuesta al último escaneo, grande; los pedidos en el orden en que se cargan, con lo que falta.
 * 2. No ve: análisis ni cargas de otros días; los pedidos por asignar, a un toque («Asignar pedidos»).
 * 3. Alcance: celular a 390 px o PC con pistola; toques de 44 px; el foco vuelve solo al campo de escaneo.
 * 4. Ligas: viene del checado (sus etiquetas); al subir el último bulto se libera la carreta; con la carga
 *    terminada, otra pieza escribe EMBARCADO en Kepler.
 * 5. Le toca: sí. El plan de carga por parada es de otra pantalla; aquí sólo se ordena por parada.
 */
@Component({
  selector: 'app-almacen-embarque',
  standalone: true,
  imports: [FormsModule, ButtonModule, SelectModule, LoadStateComponent, SegmentedComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="em surf-page">
      <header class="em-head">
        <h1 class="em-title">Embarque</h1>
        @if (almacenes().length > 1) {
          <p-select inputId="em-alm" [options]="almacenes()" optionLabel="nombre" optionValue="id" [ngModel]="almacenId() || null"
                    (ngModelChange)="elegirAlmacen($event ?? '')" placeholder="Elige tu sucursal" appendTo="body"
                    class="em-pselect" ariaLabel="Sucursal donde cargas" />
        } @else if (almacenes().length === 1) {
          <p class="em-sub">{{ almacenes()[0].nombre }}</p>
        }
      </header>

      <app-load-state [loading]="cargandoAlmacenes()" [error]="errorAlmacenes()" [isEmpty]="!almacenes().length"
                      [skeletonRows]="3" errorTitle="No se pudieron cargar tus sucursales" emptyIcon="pi-lock"
                      [emptyTitle]="sinPermiso() ? 'No tienes permiso para cargar unidades' : 'No tienes una sucursal asignada'"
                      [emptyHint]="sinPermiso() ? 'Pídelo a tu jefe de almacén.' : 'Pídele a Sistemas que te asigne tu sucursal.'"
                      (retry)="cargarAlmacenes()">
        @if (almacenId()) {
          <app-segmented [options]="modos" [value]="modo()" (valueChange)="cambiarModo($event)" ariaLabel="Qué vas a hacer" />

          <!-- El campo de escaneo: uno solo, siempre con el foco. Lo que se lee depende del modo. -->
          @if (modo() !== 'cargar' || carga()?.status === 'abierta') {
            <section class="em-scan" aria-label="Escaneo">
              @if (modo() === 'cargar') {
                <p class="em-where">
                  <span class="em-where-l">Unidad</span>
                  <span class="em-where-v">{{ carga()!.unidad.etiqueta }}</span>
                  <span class="em-where-n">{{ avance() }}</span>
                </p>
                @if (carga()!.unidad.estibas == null) {
                  <form class="em-estibas-alta" (ngSubmit)="guardarEstibas()">
                    <label for="em-est-n" class="em-l">¿Cuántas estibas tiene esta unidad?</label>
                    <div class="em-row">
                      <input id="em-est-n" name="estibas" class="em-input em-input--sm" type="number" inputmode="numeric" min="1" max="60"
                             [ngModel]="estibasNuevas()" (ngModelChange)="estibasNuevas.set($event)" autocomplete="off" />
                      <button pButton type="submit" class="em-btn" [disabled]="ocupado() || !(estibasNuevas() > 0)">
                        <span class="p-button-label">Guardar estibas</span>
                      </button>
                    </div>
                  </form>
                } @else {
                  <p class="em-l" id="em-est-l">Estiba donde va lo que escaneas</p>
                  <div class="em-estibas" role="radiogroup" aria-labelledby="em-est-l">
                    @for (e of estibas(); track e) {
                      <button type="button" role="radio" class="em-estiba" [class.em-estiba--on]="estiba() === e"
                              [attr.aria-checked]="estiba() === e" (click)="elegirEstiba(e)">{{ e }}</button>
                    }
                  </div>
                }
              } @else if (modo() === 'acomodar') {
                <p class="em-where">
                  <span class="em-where-l">Posición</span>
                  <span class="em-where-v">{{ posicion() ?? 'Escanea la posición' }}</span>
                </p>
              }
              <label for="em-codigo" class="em-l">{{ etiquetaDelCampo() }}</label>
              <input #campo id="em-codigo" class="em-input" type="text" inputmode="numeric" enterkeyhint="done" autocomplete="off"
                     [ngModel]="codigo()" (ngModelChange)="codigo.set($event)" (keydown.enter)="enviar()"
                     [attr.aria-busy]="ocupado()" aria-describedby="em-resp" />
              <div id="em-resp" class="em-resp" [class.em-resp--mal]="respuesta()?.tono === 'mal'" aria-live="assertive">
                @if (respuesta(); as r) {
                  <i class="pi {{ icono(r.tono) }}" aria-hidden="true"></i>
                  <span><b>{{ palabra(r.tono) }}.</b> {{ r.mensaje }}</span>
                }
              </div>
            </section>
          }

          @if (modo() === 'cargar') {
            @if (!carga()) {
              <!-- Elegir la unidad -->
              <section class="em-sec" aria-label="Unidades">
                <label for="em-q" class="em-l">Elige la unidad que vas a cargar</label>
                <input id="em-q" class="em-input" type="search" enterkeyhint="search" autocomplete="off" placeholder="Número o placa"
                       [ngModel]="q()" (ngModelChange)="q.set($event)" />
                <app-load-state [loading]="cargandoUnidades()" [error]="errorUnidades()" [isEmpty]="!unidadesFiltradas().length"
                                [skeletonRows]="4" errorTitle="No se pudieron cargar las unidades" emptyIcon="pi-truck"
                                [emptyTitle]="q() ? 'Ninguna unidad con ese número o placa' : 'No hay unidades activas'"
                                (retry)="cargarUnidades()">
                  <ul class="em-list">
                    @for (u of unidadesFiltradas(); track u.id) {
                      <li>
                        <button type="button" class="em-unidad" [disabled]="ocupado()" (click)="abrir(u)">
                          <span class="em-unidad-n">{{ u.etiqueta }}</span>
                          <span class="em-unidad-d">
                            @if (u.carga_abierta; as c) {
                              Cargando · {{ c.cargados }} de {{ c.total_bultos }} bultos · {{ c.pedidos }} {{ c.pedidos === 1 ? 'pedido' : 'pedidos' }}
                            } @else if (u.estibas != null) {
                              {{ u.estibas }} {{ u.estibas === 1 ? 'estiba' : 'estibas' }}
                            } @else {
                              Estibas sin dar de alta
                            }
                          </span>
                        </button>
                      </li>
                    }
                  </ul>
                </app-load-state>
              </section>
            } @else {
              @if (carga()!.status !== 'abierta') {
                <section class="em-fin" aria-live="polite">
                  <i class="pi pi-check-circle" aria-hidden="true"></i>
                  <p class="em-fin-t">Carga terminada · {{ carga()!.unidad.etiqueta }}</p>
                  <p class="em-sub">{{ carga()!.total_bultos }} bultos de {{ carga()!.pedidos.length }} {{ carga()!.pedidos.length === 1 ? 'pedido' : 'pedidos' }}</p>
                  <button pButton type="button" class="em-btn" (click)="otraUnidad()"><span class="p-button-label">Cargar otra unidad</span></button>
                </section>
              }

              <!-- Los pedidos, en el orden en que se cargan (la última parada primero) -->
              <section class="em-sec" aria-label="Pedidos de la unidad">
                <div class="em-sec-h">
                  <h2 class="em-h2">Pedidos ({{ carga()!.pedidos.length }})</h2>
                  @if (carga()!.status === 'abierta') {
                    <button pButton type="button" class="p-button-outlined em-btn-sec" (click)="verSinUnidad()">
                      <span class="p-button-label">{{ verAsignar() ? 'Cerrar' : 'Asignar pedidos' }}</span>
                    </button>
                  }
                </div>

                @if (verAsignar()) {
                  <div class="em-asignar">
                    <app-load-state [loading]="cargandoSinUnidad()" [error]="errorSinUnidad()" [isEmpty]="!sinUnidad().length"
                                    [skeletonRows]="3" errorTitle="No se pudieron cargar los pedidos checados" emptyIcon="pi-inbox"
                                    emptyTitle="No hay pedidos checados sin unidad" [emptyHint]="'Se ven los checados de los últimos ' + diasSinUnidad() + ' días.'"
                                    (retry)="verSinUnidad(true)">
                      <ul class="em-list">
                        @for (p of sinUnidad(); track p.check_id) {
                          <li class="em-sin">
                            <span class="em-sin-t">
                              <b>{{ p.order_code }}</b> · {{ p.destino ?? 'Sin destino' }}
                              <span class="em-mut">{{ p.bultos }} {{ p.bultos === 1 ? 'bulto' : 'bultos' }}@if (p.sugerido) { · su unidad en Kepler }</span>
                            </span>
                            <button pButton type="button" class="p-button-outlined em-btn-sec" [disabled]="ocupado()" (click)="asignar(p)">
                              <span class="p-button-label">Asignar</span>
                            </button>
                          </li>
                        }
                      </ul>
                    </app-load-state>
                  </div>
                }

                @if (!carga()!.pedidos.length) {
                  <p class="em-mut em-vacio">Esta unidad no tiene pedidos. Asígnale los que va a llevar antes de cargar.</p>
                }
                @for (p of carga()!.pedidos; track p.load_order_id) {
                  <article class="em-ped" [class.em-ped--ok]="p.completo">
                    <header class="em-ped-h">
                      <span class="em-ped-c">{{ p.order_code }}</span>
                      <span class="em-ped-n">{{ p.cargados }}/{{ p.total }}@if (p.completo) { · <i class="pi pi-check" aria-hidden="true"></i> completo }</span>
                    </header>
                    <p class="em-mut">{{ p.destino ?? 'Sin destino' }} · Parada {{ p.parada ?? '—' }}</p>
                    <ul class="em-bultos" [attr.aria-label]="'Bultos de ' + p.order_code">
                      @for (b of p.bultos; track b.codigo) {
                        <li class="em-bulto" [class.em-bulto--arriba]="b.cargado">
                          <span class="em-bulto-e">{{ b.etiqueta }}</span>
                          <span class="em-bulto-s">
                            @if (b.cargado) { <i class="pi pi-check" aria-hidden="true"></i> estiba {{ b.estiba }} } @else { falta@if (b.posicion) { · {{ b.posicion }} } }
                          </span>
                        </li>
                      }
                    </ul>
                    @if (carga()!.status === 'abierta' && p.cargados === 0) {
                      <button type="button" class="em-link" [disabled]="ocupado()" (click)="quitar(p.load_order_id)">Quitar de esta unidad</button>
                    }
                  </article>
                }
              </section>

              @if (carga()!.recientes.length && carga()!.status === 'abierta') {
                <section class="em-sec" aria-label="Últimos escaneos">
                  <h2 class="em-h2">Últimos escaneos</h2>
                  <ul class="em-list">
                    @for (r of carga()!.recientes; track r.id) {
                      <li class="em-sin">
                        <span class="em-sin-t">{{ r.etiqueta }} · {{ r.order_code }} <span class="em-mut">estiba {{ r.estiba }}</span></span>
                        <button type="button" class="em-link" [disabled]="ocupado()" (click)="deshacer(r.id)">Bajar</button>
                      </li>
                    }
                  </ul>
                </section>
              }

              @if (carga()!.status === 'abierta') {
                <footer class="em-bar">
                  @if (carga()!.faltan.length) {
                    <p class="em-faltan" aria-live="polite">
                      <b>{{ pendiente() }}</b>
                      @for (f of carga()!.faltan; track f) { <span class="em-faltan-l">{{ f }}</span> }
                    </p>
                  }
                  <div class="em-row">
                    <button type="button" class="em-link" [disabled]="ocupado()" (click)="otraUnidad()">Cambiar unidad</button>
                    <button pButton type="button" class="em-btn em-btn--main" [disabled]="ocupado() || !carga()!.puede_terminar" (click)="terminar()">
                      <span class="p-button-label">Terminar carga</span>
                    </button>
                  </div>
                </footer>
              }
            }
          } @else if (modo() === 'ver') {
            <!-- [GP.ST.11] Qué lleva un bulto: sólo lee, no sube ni acomoda nada -->
            <section class="em-sec" aria-label="Qué lleva el bulto" aria-live="polite">
              @if (buscandoBulto()) {
                <p class="em-mut">Buscando el bulto…</p>
              } @else if (bulto(); as b) {
                @if (b.encontrado) {
                  @for (p of b.pedidos; track p.order_code) {
                    <article class="em-bulto">
                      <p class="em-bulto-h"><b>{{ p.order_code }}</b> · bulto {{ p.etiqueta }}</p>
                      <p class="em-mut">{{ p.destino ?? 'Sin destino' }} · {{ dondeEsta(p) }}</p>
                      @if (p.renglones.length) {
                        <ul class="em-list">
                          @for (r of p.renglones; track $index) {
                            <li class="em-sin"><span class="em-sin-t">{{ r.producto ?? r.sku ?? 'Producto sin nombre' }}</span>
                              <span class="em-bulto-c">{{ r.cantidad }} {{ r.unidad ?? '' }}</span></li>
                          }
                        </ul>
                      } @else {
                        <p class="em-mut">El checado no registró nada en este bulto.</p>
                      }
                    </article>
                  }
                } @else {
                  <p class="em-mut">{{ b.motivo }}</p>
                }
              } @else {
                <p class="em-mut">Escanea la etiqueta de cualquier bulto checado de esta sucursal para ver de qué pedido es y qué lleva.</p>
              }
            </section>
          } @else {
            <!-- Acomodar: lo checado espera en su posición -->
            <section class="em-sec" aria-label="Posiciones de embarque">
              <app-load-state [loading]="cargandoPosiciones()" [error]="errorPosiciones()" [isEmpty]="!posiciones().length"
                              [skeletonRows]="3" errorTitle="No se pudieron cargar las posiciones" emptyIcon="pi-map-marker"
                              emptyTitle="Esta sucursal no tiene posiciones de embarque" (retry)="cargarPosiciones()">
                <ul class="em-list">
                  @for (p of posiciones(); track p.id) {
                    <li class="em-sin" [class.em-pos--on]="p.code === posicion()">
                      <span class="em-sin-t"><b>{{ p.code }}</b>
                        <span class="em-mut">@if (p.bultos) { {{ p.bultos }} {{ p.bultos === 1 ? 'bulto' : 'bultos' }} · {{ p.pedidos.join(', ') }} } @else { Libre }</span>
                      </span>
                    </li>
                  }
                </ul>
              </app-load-state>
              @if (!cargandoPosiciones() && !errorPosiciones()) {
                <form class="em-alta" (ngSubmit)="altaPosiciones()">
                  <span class="em-l" id="em-alta-l">Dar de alta posiciones</span>
                  <div class="em-row" role="group" aria-labelledby="em-alta-l">
                    <label class="em-mut" for="em-alta-d">De E</label>
                    <input id="em-alta-d" name="desde" class="em-input em-input--sm" type="number" inputmode="numeric" min="1" max="99"
                           [ngModel]="altaDesde()" (ngModelChange)="altaDesde.set($event)" />
                    <label class="em-mut" for="em-alta-h">a E</label>
                    <input id="em-alta-h" name="hasta" class="em-input em-input--sm" type="number" inputmode="numeric" min="1" max="99"
                           [ngModel]="altaHasta()" (ngModelChange)="altaHasta.set($event)" />
                    <button pButton type="submit" class="p-button-outlined em-btn-sec" [disabled]="ocupado()">
                      <span class="p-button-label">Dar de alta</span>
                    </button>
                  </div>
                </form>
              }
            </section>
          }
        }
      </app-load-state>
    </main>
  `,
  styles: [`
    :host { display: block; }
    .em { max-width: 44rem; margin: 0 auto; padding: var(--sp-3) var(--sp-3) calc(var(--sp-12) + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: var(--sp-4); }
    .em-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .em-title { margin: 0; font-size: var(--fs-h2); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .em-sub { margin: 0; color: var(--text-muted); font-size: var(--fs-body); }
    .em-pselect { min-width: 14rem; }
    .em-l { display: block; margin: 0 0 var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); }
    .em-mut { color: var(--text-muted); font-size: var(--fs-sm); }
    .em-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
    .em-input { width: 100%; min-height: 44px; padding: 0 var(--sp-3); font-size: var(--fs-lg); border: 1px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); box-sizing: border-box; font-variant-numeric: tabular-nums; }
    .em-input:focus-visible { outline: 2px solid var(--action); outline-offset: 1px; }
    .em-input--sm { width: 6rem; }
    .em-scan { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); }
    .em-where { margin: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-2); }
    .em-where-l { font-size: var(--fs-sm); color: var(--text-muted); }
    .em-where-v { font-size: var(--fs-h2); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .em-where-n { margin-left: auto; font-size: var(--fs-body); font-weight: var(--fw-bold, 700); color: var(--text-main); font-variant-numeric: tabular-nums; }
    .em-estibas { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .em-estiba { min-width: 44px; min-height: 44px; padding: 0 var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); font-size: var(--fs-lg); font-weight: var(--fw-bold, 700); cursor: pointer; }
    .em-estiba--on { border-color: var(--action); box-shadow: inset 0 0 0 2px var(--action); }
    .em-estiba:focus-visible, .em-link:focus-visible, .em-unidad:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .em-resp { min-height: 2.75rem; display: flex; align-items: flex-start; gap: var(--sp-2); font-size: var(--fs-lg); color: var(--text-main); }
    .em-resp .pi { font-size: var(--fs-h2); margin-top: .1rem; }
    .em-resp--mal { color: var(--bad-fg); }
    .em-sec { display: flex; flex-direction: column; gap: var(--sp-2); }
    .em-sec-h { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .em-h2 { margin: 0; font-size: var(--fs-body); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .em-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .em-unidad { width: 100%; min-height: 44px; display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: var(--sp-2);
      padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); color: var(--text-main); cursor: pointer; text-align: left; }
    .em-unidad:hover { background: var(--overlay-hover); }
    .em-unidad-n { font-size: var(--fs-lg); font-weight: var(--fw-bold, 700); }
    .em-unidad-d { font-size: var(--fs-sm); color: var(--text-muted); }
    .em-sin { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); min-height: 44px; padding: var(--sp-1) 0; border-bottom: 1px solid var(--border-color); }
    .em-sin-t { display: flex; flex-direction: column; gap: 2px; min-width: 0; color: var(--text-main); }
    .em-pos--on .em-sin-t b { color: var(--action); }
    .em-bulto { display: flex; flex-direction: column; gap: var(--sp-1); padding-bottom: var(--sp-3); }
    .em-bulto-h { margin: 0; font-size: var(--fs-lg); color: var(--text-main); }
    .em-bulto-c { font-variant-numeric: tabular-nums; color: var(--text-main); white-space: nowrap; }
    .em-asignar { padding: var(--sp-2) var(--sp-3); border: 1px dashed var(--border-color); border-radius: var(--r-md); }
    .em-ped { padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); display: flex; flex-direction: column; gap: var(--sp-1); }
    .em-ped-h { display: flex; justify-content: space-between; align-items: baseline; gap: var(--sp-2); }
    .em-ped-c { font-size: var(--fs-body); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .em-ped-n { font-variant-numeric: tabular-nums; color: var(--text-main); }
    .em-ped p { margin: 0; }
    .em-bultos { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--sp-1); }
    .em-bulto { display: flex; flex-direction: column; padding: var(--sp-1) var(--sp-2); border: 1px dashed var(--border-color); border-radius: var(--r-sm); min-width: 5.5rem; }
    .em-bulto--arriba { border-style: solid; }
    .em-bulto-e { font-weight: var(--fw-bold, 700); color: var(--text-main); font-variant-numeric: tabular-nums; }
    .em-bulto-s { font-size: var(--fs-sm); color: var(--text-muted); }
    .em-vacio { margin: 0; }
    .em-link { min-height: 44px; padding: 0 var(--sp-2); background: none; border: 0; color: var(--text-muted); text-decoration: underline; cursor: pointer; font-size: var(--fs-sm); align-self: flex-start; }
    .em-btn, .em-btn-sec { min-height: 44px; }
    .em-bar { position: sticky; bottom: 0; display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-2) 0 calc(var(--sp-2) + env(safe-area-inset-bottom));
      background: var(--surface-ground, var(--card-bg)); border-top: 1px solid var(--border-color); }
    .em-bar .em-row { justify-content: space-between; }
    .em-btn--main { flex: 1 1 12rem; justify-content: center; }
    .em-faltan { margin: 0; display: flex; flex-direction: column; gap: 2px; font-size: var(--fs-sm); color: var(--text-main); max-height: 6.5rem; overflow: auto; }
    .em-faltan-l { color: var(--text-muted); }
    .em-fin { display: flex; flex-direction: column; align-items: center; gap: var(--sp-2); padding: var(--sp-4); border: 1px solid var(--border-color); border-radius: var(--r-lg); text-align: center; }
    .em-fin .pi { font-size: var(--fs-display); color: var(--text-main); }
    .em-fin-t { margin: 0; font-size: var(--fs-h2); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .em-alta { display: flex; flex-direction: column; gap: var(--sp-1); margin-top: var(--sp-2); }
  `],
})
export class AlmacenEmbarqueComponent implements OnInit {
  private readonly api = inject(EmbarqueService);
  private readonly campo = viewChild<ElementRef<HTMLInputElement>>('campo');

  readonly modos: SegOption[] = [
    { label: 'Cargar unidad', value: 'cargar' },
    { label: 'Acomodar en posición', value: 'acomodar' },
    // [GP.ST.11] Ver qué lleva un bulto escaneando su etiqueta (sólo lee).
    { label: 'Ver un bulto', value: 'ver' },
  ];

  readonly almacenes = signal<ConsolaSurtidoAlmacen[]>([]);
  readonly cargandoAlmacenes = signal(true);
  readonly errorAlmacenes = signal<string | null>(null);
  readonly sinPermiso = signal(false);
  readonly almacenId = signal('');
  readonly modo = signal<Modo>('cargar');

  readonly unidades = signal<EmbarqueUnidad[]>([]);
  readonly cargandoUnidades = signal(false);
  readonly errorUnidades = signal<string | null>(null);
  readonly q = signal('');
  readonly unidadesFiltradas = computed(() => filtrarUnidades(this.unidades(), this.q()));

  readonly carga = signal<EmbarqueCarga | null>(null);
  readonly estiba = signal<number | null>(null);
  readonly estibas = computed(() => estibasDe(this.carga()?.unidad.estibas));
  readonly estibasNuevas = signal<number>(0);
  readonly avance = computed(() => { const c = this.carga(); return c ? textoAvance(c) : ''; });
  readonly pendiente = computed(() => { const c = this.carga(); return c ? textoPendiente(c) : ''; });

  readonly verAsignar = signal(false);
  readonly sinUnidad = signal<EmbarquePedidoSinUnidad[]>([]);
  readonly cargandoSinUnidad = signal(false);
  readonly errorSinUnidad = signal<string | null>(null);
  readonly diasSinUnidad = signal(7);

  readonly posiciones = signal<EmbarquePosicion[]>([]);
  readonly cargandoPosiciones = signal(false);
  readonly errorPosiciones = signal<string | null>(null);
  readonly posicion = signal<string | null>(null);
  readonly altaDesde = signal<number>(1);
  readonly altaHasta = signal<number>(10);

  /** [GP.ST.11] Lo último que se escaneó en «Ver un bulto». */
  readonly bulto = signal<BultoContenidoResponse | null>(null);
  readonly buscandoBulto = signal(false);
  readonly etiquetaDelCampo = computed(() => textoDelCampo(this.modo(), this.posicion()));

  readonly codigo = signal('');
  readonly respuesta = signal<Respuesta | null>(null);
  /** Se pone ANTES de pedir y se quita al responder: el doble toque no manda dos veces. */
  readonly ocupado = signal(false);

  ngOnInit(): void {
    this.cargarAlmacenes();
  }

  icono(t: Tono): string { return ICONO_TONO[t]; }
  palabra(t: Tono): string { return PALABRA_TONO[t]; }
  dondeEsta(p: BultoContenidoPedido): string { return dondeEstaBulto(p); }

  cargarAlmacenes(): void {
    this.cargandoAlmacenes.set(true);
    this.errorAlmacenes.set(null);
    this.sinPermiso.set(false);
    this.api.almacenes().subscribe({
      next: (a) => {
        this.almacenes.set(a);
        this.cargandoAlmacenes.set(false);
        if (a.length === 1) this.elegirAlmacen(a[0].id);
      },
      error: (e) => {
        this.cargandoAlmacenes.set(false);
        if (e?.status === 403) { this.sinPermiso.set(true); this.almacenes.set([]); return; }
        this.errorAlmacenes.set(motivoHttp(e, 'cargar tus sucursales'));
      },
    });
  }

  elegirAlmacen(id: string): void {
    if (!id || id === this.almacenId()) return;
    this.almacenId.set(id);
    this.carga.set(null);
    this.posicion.set(null);
    this.respuesta.set(null);
    this.cargarUnidades();
    if (this.modo() === 'acomodar') this.cargarPosiciones();
  }

  cambiarModo(v: string): void {
    const m: Modo = v === 'acomodar' || v === 'ver' ? v : 'cargar';
    this.modo.set(m);
    this.respuesta.set(null);
    this.codigo.set('');
    if (m === 'acomodar') this.cargarPosiciones();
    else if (m === 'cargar' && !this.carga()) this.cargarUnidades();
    this.enfocar();
  }

  cargarUnidades(): void {
    const w = this.almacenId();
    if (!w) return;
    this.cargandoUnidades.set(true);
    this.errorUnidades.set(null);
    this.api.unidades(w).subscribe({
      next: (r) => { this.unidades.set(r.unidades); this.cargandoUnidades.set(false); },
      error: (e) => { this.cargandoUnidades.set(false); this.errorUnidades.set(motivoHttp(e, 'cargar las unidades')); },
    });
  }

  abrir(u: EmbarqueUnidad): void {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.api.abrirCarga(this.almacenId(), u.id).subscribe({
      next: (c) => this.ponerCarga(c, null),
      error: (e) => this.fallo(motivoHttp(e, 'abrir la carga')),
    });
  }

  otraUnidad(): void {
    this.carga.set(null);
    this.verAsignar.set(false);
    this.respuesta.set(null);
    this.cargarUnidades();
  }

  elegirEstiba(e: number): void {
    this.estiba.set(e);
    this.enfocar();
  }

  guardarEstibas(): void {
    const c = this.carga();
    const n = Number(this.estibasNuevas());
    if (!c || this.ocupado() || !(n > 0)) return;
    this.ocupado.set(true);
    this.api.definirEstibas(c.unidad.id, n).subscribe({
      next: () => this.api.carga(c.id).subscribe({
        next: (nc) => this.ponerCarga(nc, null),
        error: (e) => this.fallo(motivoHttp(e, 'recargar la unidad')),
      }),
      error: (e) => this.fallo(motivoHttp(e, 'guardar las estibas')),
    });
  }

  /** Enter en el campo: en «Cargar», sube el bulto; en «Acomodar», cambia de posición o acomoda el bulto. */
  enviar(): void {
    if (this.ocupado()) return;
    const leido = leerCampo(this.codigo());
    if (leido.tipo === 'vacio') return;
    this.codigo.set('');
    if (this.modo() === 'ver') {
      // Aquí nada se cuenta: lo que no se encontró va en el panel, no en la respuesta «No se contó».
      if (leido.tipo === 'posicion') { this.bulto.set({ encontrado: false, codigo: leido.code, motivo: 'Eso es una posición. Escanea la etiqueta del bulto.' }); this.enfocar(); return; }
      this.ocupado.set(true);
      this.buscandoBulto.set(true);
      this.respuesta.set(null);
      this.api.contenidoDeBulto(this.almacenId(), leido.codigo).subscribe({
        next: (b) => { this.bulto.set(b); this.buscandoBulto.set(false); this.ocupado.set(false); this.enfocar(); },
        error: (e) => {
          this.buscandoBulto.set(false);
          this.ocupado.set(false);
          this.bulto.set({ encontrado: false, codigo: leido.codigo, motivo: motivoHttp(e, 'buscar el bulto') });
          this.enfocar();
        },
      });
      return;
    }
    if (this.modo() === 'acomodar') {
      if (leido.tipo === 'posicion') {
        this.posicion.set(leido.code);
        this.respuesta.set({ tono: 'bien', mensaje: `Ahora acomodas en ${leido.code}.` });
        this.enfocar();
        return;
      }
      const pos = this.posicion();
      if (!pos) { this.decir('mal', 'Escanea primero la posición (E01, E02…).'); return; }
      this.ocupado.set(true);
      this.api.acomodar(this.almacenId(), pos, leido.codigo).subscribe({
        next: (r) => {
          if (r.posicion) this.posiciones.update((ps) => ps.map((p) => (p.id === r.posicion!.id ? r.posicion! : p)));
          this.decir(tonoDeAcomodo(r.resultado), r.mensaje);
        },
        error: (e) => this.fallo(motivoHttp(e, 'acomodar el bulto')),
      });
      return;
    }
    const c = this.carga();
    if (!c || c.status !== 'abierta') return;
    if (leido.tipo === 'posicion') { this.decir('mal', 'Eso es una posición. Escanea la etiqueta del bulto.'); return; }
    this.ocupado.set(true);
    this.api.escanear(c.id, leido.codigo, this.estiba()).subscribe({
      next: (r) => this.ponerCarga(r.carga, { tono: tonoDeEscaneo(r.resultado), mensaje: r.mensaje }),
      error: (e) => this.fallo(motivoHttp(e, 'subir el bulto')),
    });
  }

  verSinUnidad(forzar = false): void {
    const c = this.carga();
    if (!c) return;
    if (this.verAsignar() && !forzar) { this.verAsignar.set(false); this.enfocar(); return; }
    this.verAsignar.set(true);
    this.cargandoSinUnidad.set(true);
    this.errorSinUnidad.set(null);
    this.api.sinUnidad(c.id).subscribe({
      next: (r) => { this.sinUnidad.set(r.pedidos); this.diasSinUnidad.set(r.dias); this.cargandoSinUnidad.set(false); },
      error: (e) => { this.cargandoSinUnidad.set(false); this.errorSinUnidad.set(motivoHttp(e, 'cargar los pedidos checados')); },
    });
  }

  asignar(p: EmbarquePedidoSinUnidad): void {
    const c = this.carga();
    if (!c || this.ocupado()) return;
    this.ocupado.set(true);
    this.api.asignar(c.id, p.check_id).subscribe({
      next: (nc) => {
        this.sinUnidad.update((l) => l.filter((x) => x.check_id !== p.check_id));
        this.ponerCarga(nc, { tono: 'bien', mensaje: `${p.order_code} va en esta unidad.` });
      },
      error: (e) => this.fallo(motivoHttp(e, 'asignar el pedido')),
    });
  }

  quitar(loadOrderId: string): void {
    const c = this.carga();
    if (!c || this.ocupado()) return;
    this.ocupado.set(true);
    this.api.quitar(c.id, loadOrderId).subscribe({
      next: (nc) => { this.ponerCarga(nc, { tono: 'aviso', mensaje: 'Se quitó el pedido de esta unidad.' }); if (this.verAsignar()) this.verSinUnidad(true); },
      error: (e) => this.fallo(motivoHttp(e, 'quitar el pedido')),
    });
  }

  deshacer(scanId: string): void {
    const c = this.carga();
    if (!c || this.ocupado()) return;
    this.ocupado.set(true);
    this.api.deshacer(c.id, scanId).subscribe({
      next: (nc) => this.ponerCarga(nc, { tono: 'aviso', mensaje: 'Se bajó el bulto: vuelve a escanearlo cuando suba.' }),
      error: (e) => this.fallo(motivoHttp(e, 'bajar el bulto')),
    });
  }

  terminar(): void {
    const c = this.carga();
    if (!c || this.ocupado() || !c.puede_terminar) return;
    this.ocupado.set(true);
    this.api.terminar(c.id).subscribe({
      next: (nc) => this.ponerCarga(nc, null),
      error: (e) => this.fallo(motivoHttp(e, 'terminar la carga')),
    });
  }

  cargarPosiciones(): void {
    const w = this.almacenId();
    if (!w) return;
    this.cargandoPosiciones.set(true);
    this.errorPosiciones.set(null);
    this.api.posiciones(w).subscribe({
      next: (r) => { this.posiciones.set(r.posiciones); this.cargandoPosiciones.set(false); this.enfocar(); },
      error: (e) => { this.cargandoPosiciones.set(false); this.errorPosiciones.set(motivoHttp(e, 'cargar las posiciones')); },
    });
  }

  altaPosiciones(): void {
    const desde = Number(this.altaDesde());
    const hasta = Number(this.altaHasta());
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.api.altaPosiciones(this.almacenId(), desde, hasta).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        this.decir('bien', r.creadas.length
          ? `Se dieron de alta ${r.creadas.length} ${r.creadas.length === 1 ? 'posición' : 'posiciones'}.${r.ya_existian.length ? ` Ya existían ${r.ya_existian.length}.` : ''}`
          : 'Esas posiciones ya existían.');
        this.cargarPosiciones();
      },
      error: (e) => this.fallo(motivoHttp(e, 'dar de alta las posiciones')),
    });
  }

  // ── Internos ──

  private ponerCarga(c: EmbarqueCarga, r: Respuesta | null): void {
    const cambiaUnidad = this.carga()?.unidad.id !== c.unidad.id;
    this.carga.set(c);
    if (cambiaUnidad || this.estiba() == null || !estibasDe(c.unidad.estibas).includes(this.estiba()!)) {
      this.estiba.set(estibaInicial(this.estiba(), c.unidad.estibas));
    }
    this.ocupado.set(false);
    this.respuesta.set(r);
    if (r?.tono === 'mal') this.vibrar();
    this.enfocar();
  }

  private decir(tono: Tono, mensaje: string): void {
    this.ocupado.set(false);
    this.respuesta.set({ tono, mensaje });
    if (tono === 'mal') this.vibrar();
    this.enfocar();
  }

  private fallo(mensaje: string): void {
    this.decir('mal', mensaje);
  }

  private vibrar(): void {
    try { navigator.vibrate?.(200); } catch { /* sin vibración en este equipo: no pasa nada */ }
  }

  /** El foco vuelve al campo de escaneo después de cada acción (la pistola teclea ahí). */
  private enfocar(): void {
    setTimeout(() => this.campo()?.nativeElement.focus(), 0);
  }
}
