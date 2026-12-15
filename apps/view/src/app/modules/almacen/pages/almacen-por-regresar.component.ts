import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import type {
  ConsolaSurtidoAlmacen,
  Devolucion,
  DevolucionPorRegresar,
  DevolucionPorRegresarResponse,
  DevolucionRenglon,
} from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { todayMx } from '../../../core/utils/mx-date';
import { motivoHttp } from '../shared/http-motivo';
import { DevolucionService } from '../devolucion.service';
import {
  cuando,
  notaValida,
  ordenarPorRegresar,
  piezasEnPiso,
  textoAvance,
  textoCantidad,
  textoCierre,
  textoLugar,
  textoResuelto,
} from './almacen-por-regresar.util';

type Confirmar = 'etiquetas' | 'cerrar' | null;

/**
 * `[GP.16]` **Por regresar** — los pedidos que Kepler canceló cuando ya estaban en el piso, y su devolución
 * (tipo `bandeja`). Absorbe GP.4.3 (UI.6).
 *
 * Ficha de pantalla: /almacen/por-regresar
 * 1. Ve, en orden: cuántos pedidos cancelados esperan regresarse y cuántas devoluciones van a medias; luego las
 *    devoluciones en curso y los pedidos por regresar, el más viejo arriba, con lo que tienen en el piso.
 * 2. No ve: pedidos vivos ni devoluciones de otros días; lo regresado hoy queda a un toque, con su conteo.
 * 3. Alcance: celular a 390 px o PC; toques de 44 px; la devolución se abre en una ventana encima, renglón por
 *    renglón, con el lugar a donde regresa cada producto.
 * 4. Ligas: viene de Kepler (pedido cancelado) y del piso (ola, carreta, checado, posición, unidad); al cerrar
 *    se liberan la carreta y la posición y se baja de la unidad (Embarque). Nada se escribe en Kepler.
 * 5. Le toca: sí, a quien embarca. Cancelar una ola que sigue en surtido vive en la Fila de surtido.
 */
@Component({
  selector: 'app-almacen-por-regresar',
  standalone: true,
  imports: [FormsModule, ButtonModule, DialogModule, SelectModule, LoadStateComponent, MetricStripComponent, FreshnessPillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="pr surf-page">
      <header class="pr-head">
        <div class="pr-head-t">
          <h1 class="pr-title">Por regresar</h1>
          <p class="pr-sub">Pedidos que Kepler canceló cuando ya estaban en el piso: su mercancía regresa a su lugar.</p>
        </div>
        @if (almacenes().length > 1) {
          <p-select inputId="pr-alm" [options]="almacenes()" optionLabel="nombre" optionValue="id" [ngModel]="almacenId() || null"
                    (ngModelChange)="elegirAlmacen($event ?? '')" placeholder="Elige tu sucursal" appendTo="body"
                    class="pr-pselect" ariaLabel="Sucursal" />
        } @else if (almacenes().length === 1) {
          <p class="pr-sub">{{ almacenes()[0].nombre }}</p>
        }
      </header>

      <app-load-state [loading]="cargandoAlmacenes()" [error]="errorAlmacenes()" [isEmpty]="!almacenes().length"
                      [skeletonRows]="3" errorTitle="No se pudieron cargar tus sucursales" emptyIcon="pi-lock"
                      [emptyTitle]="sinPermiso() ? 'No tienes permiso para regresar pedidos' : 'No tienes una sucursal asignada'"
                      [emptyHint]="sinPermiso() ? 'Pídelo a tu jefe de almacén.' : 'Pídele a Sistemas que te asigne tu sucursal.'"
                      (retry)="cargarAlmacenes()">
        @if (almacenId()) {
          <div class="pr-estado">
            <app-metric-strip [items]="cifras()" density="compact" ariaLabel="Pedidos cancelados por regresar" />
            @if (datos(); as r) {
              @if (r.kepler_al) {
                <app-freshness-pill measures="data" [since]="r.kepler_al" label="Pedidos de Kepler" [staleAfterSec]="1800" />
              } @else {
                <p class="pr-nomedido" role="status">No se pudo medir hasta cuándo llegan los pedidos de Kepler: puede faltar una cancelación reciente.</p>
              }
            }
          </div>

          @if (fallo(); as f) {
            <p class="pr-fallo" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ f }}</p>
          }
          @if (aviso(); as a) {
            <p class="pr-aviso" role="status"><i class="pi pi-check" aria-hidden="true"></i> {{ a }}</p>
          }

          <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="vacio()" [skeletonRows]="4"
                          errorTitle="No se pudieron cargar los pedidos por regresar" emptyIcon="pi-check-circle"
                          emptyTitle="No hay pedidos cancelados por regresar"
                          [emptyHint]="'Aquí aparecen los pedidos que Kepler canceló con trabajo en el piso, de los últimos ' + (datos()?.dias ?? 14) + ' días.'"
                          (retry)="cargar()">
            @if (datos(); as r) {
              @if (r.abiertas.length) {
                <section class="pr-sec" aria-labelledby="pr-h-abiertas">
                  <h2 class="pr-h2" id="pr-h-abiertas">En devolución</h2>
                  <ul class="pr-list">
                    @for (d of r.abiertas; track d.id) {
                      <li>
                        <button type="button" class="pr-fila" [disabled]="ocupado()" (click)="verDevolucion(d.id)"
                                [attr.aria-label]="'Seguir la devolución de ' + d.order_code">
                          <span class="pr-fila-t"><b class="pr-code">{{ d.order_code }}</b>
                            <span class="pr-mut">{{ d.destino ?? 'Sin destino' }} · abrió {{ d.abierta_por }} a las {{ hora(d.abierta_at) }}</span></span>
                          <span class="pr-fila-n">{{ d.resueltos }}/{{ d.renglones }} <i class="pi pi-angle-right" aria-hidden="true"></i></span>
                        </button>
                      </li>
                    }
                  </ul>
                </section>
              }

              @if (pendientes().length) {
                <section class="pr-sec" aria-labelledby="pr-h-pend">
                  <h2 class="pr-h2" id="pr-h-pend">Por regresar</h2>
                  @for (p of pendientes(); track p.order_id) {
                    <article class="pr-ped">
                      <header class="pr-ped-h">
                        <span class="pr-code">{{ p.order_code }}</span>
                        <span class="pr-mut">desde {{ hora(p.desde) }}</span>
                      </header>
                      <p class="pr-mut">{{ p.destino ?? 'Sin destino' }} · cancelado en Kepler</p>
                      <ul class="pr-piezas" [attr.aria-label]="'Lo que tiene en el piso ' + p.order_code">
                        @for (x of piezas(p); track x) { <li class="pr-pieza">{{ x }}</li> }
                      </ul>
                      @if (p.bloqueo) {
                        <p class="pr-bloqueo"><i class="pi pi-clock" aria-hidden="true"></i> {{ p.bloqueo_texto }}</p>
                      } @else {
                        <button pButton type="button" class="pr-btn" [disabled]="ocupado()" (click)="abrir(p)">
                          <span class="p-button-label">Regresar {{ p.order_code }}</span>
                        </button>
                      }
                    </article>
                  }
                </section>
              }
            }
          </app-load-state>

          @if (datos()?.cerradas_hoy?.length) {
            <section class="pr-sec">
              <button type="button" class="pr-link" (click)="verCerradas.set(!verCerradas())" [attr.aria-expanded]="verCerradas()">
                {{ verCerradas() ? 'Ocultar' : 'Ver' }} lo regresado hoy ({{ datos()!.cerradas_hoy.length }})
              </button>
              @if (verCerradas()) {
                <ul class="pr-list">
                  @for (d of datos()!.cerradas_hoy; track d.id) {
                    <li>
                      <button type="button" class="pr-fila" (click)="verDevolucion(d.id)" [attr.aria-label]="'Ver la devolución de ' + d.order_code">
                        <span class="pr-fila-t"><b class="pr-code">{{ d.order_code }}</b>
                          <span class="pr-mut">{{ d.destino ?? 'Sin destino' }} · regresó {{ d.cerrada_por ?? 'Sin dato' }} a las {{ hora(d.cerrada_at) }}</span></span>
                        <i class="pi pi-angle-right" aria-hidden="true"></i>
                      </button>
                    </li>
                  }
                </ul>
              }
            </section>
          }
        }
      </app-load-state>

      <!-- La devolución: renglón por renglón, luego las etiquetas, luego cerrar. -->
      <p-dialog [visible]="!!dev() || cargandoDev()" (visibleChange)="$event || cerrarVentana()" [modal]="true"
                [style]="{ width: '40rem' }" [breakpoints]="{ '40rem': '100vw' }" [dismissableMask]="!ocupado()"
                [header]="dev() ? 'Regresar ' + dev()!.order_code : 'Abriendo la devolución…'" styleClass="pr-dlg">
        @if (cargandoDev()) {
          <p class="pr-mut" role="status">Abriendo la devolución…</p>
        } @else if (dev(); as d) {
          <div class="pr-dev">
            <p class="pr-mut">{{ d.destino ?? 'Sin destino' }} · abrió {{ d.abierta_por }} a las {{ hora(d.abierta_at) }}</p>
            @if (errorDev(); as e) { <p class="pr-err" role="alert">{{ e }}</p> }

            @if (d.status === 'cerrada') {
              <p class="pr-cerrada"><i class="pi pi-check-circle" aria-hidden="true"></i>
                Regresado. Cerró {{ d.cerrada_por ?? 'Sin dato' }} a las {{ hora(d.cerrada_at) }}.</p>
            }

            <section class="pr-sec" aria-labelledby="pr-h-merc">
              <div class="pr-sec-h">
                <h3 class="pr-h2" id="pr-h-merc">1. Regresa la mercancía</h3>
                <span class="pr-mut">{{ avance() }}</span>
              </div>
              <ul class="pr-list">
                @for (r of d.renglones; track r.id) {
                  <li class="pr-ren" [class.pr-ren--ok]="!!r.resultado">
                    <div class="pr-ren-t">
                      <span class="pr-ren-p">{{ r.producto ?? r.sku ?? 'Producto sin nombre' }}</span>
                      <span class="pr-mut">{{ r.sku ?? '' }} · {{ lugar(r) }}</span>
                    </div>
                    <span class="pr-ren-c">{{ cantidad(r) }}</span>
                    @if (r.resultado) {
                      <div class="pr-ren-a">
                        <span class="pr-res">{{ resuelto(r) }}</span>
                        @if (d.status === 'abierta') {
                          <button type="button" class="pr-link" [disabled]="ocupado()" (click)="deshacer(r)">Deshacer</button>
                        }
                      </div>
                    } @else if (d.status === 'abierta') {
                      @if (notaDe() === r.id) {
                        <form class="pr-nota" (ngSubmit)="faltante(r)">
                          <label class="pr-mut" [for]="'pr-nota-' + r.id">¿Qué pasó con lo que faltó?</label>
                          <input [id]="'pr-nota-' + r.id" name="nota" class="pr-input" type="text" maxlength="300"
                                 [ngModel]="nota()" (ngModelChange)="nota.set($event)" placeholder="Ej. no estaba en la carreta" />
                          <div class="pr-row">
                            <button type="button" class="pr-link" (click)="notaDe.set(null)">Cancelar</button>
                            <button pButton type="submit" class="p-button-outlined pr-btn-sec" [disabled]="ocupado() || !notaOk()">
                              <span class="p-button-label">Guardar faltante</span>
                            </button>
                          </div>
                        </form>
                      } @else {
                        <div class="pr-ren-a">
                          <button pButton type="button" class="p-button-outlined pr-btn-sec" [disabled]="ocupado()" (click)="regresado(r)">
                            <span class="p-button-label">Ya lo regresé</span>
                          </button>
                          <button type="button" class="pr-link" [disabled]="ocupado()" (click)="pedirNota(r)">Faltó</button>
                        </div>
                      }
                    }
                  </li>
                }
              </ul>
              @if (d.status === 'abierta' && pendientesDev() > 1) {
                <button type="button" class="pr-link" [disabled]="ocupado()" (click)="todoRegresado()">
                  Ya regresé todo lo que falta ({{ pendientesDev() }})
                </button>
              }
            </section>

            <section class="pr-sec" aria-labelledby="pr-h-etq">
              <h3 class="pr-h2" id="pr-h-etq">2. Quita las etiquetas</h3>
              @if (!d.etiquetas.length) {
                <p class="pr-mut">Este pedido no se etiquetó: no hay etiquetas que quitar.</p>
              } @else {
                <ul class="pr-etqs">
                  @for (e of d.etiquetas; track e.codigo) {
                    <li class="pr-etq">{{ e.etiqueta }}@if (e.posicion) { <span class="pr-mut"> · {{ e.posicion }}</span> }</li>
                  }
                </ul>
                @if (d.etiquetas_retiradas_at) {
                  <p class="pr-res">Quitadas · {{ d.etiquetas_retiradas_por ?? 'Sin dato' }} a las {{ hora(d.etiquetas_retiradas_at) }}</p>
                } @else if (d.status === 'abierta') {
                  @if (confirmar() === 'etiquetas') {
                    <div class="pr-conf" role="group" aria-label="Confirmar etiquetas">
                      <p>¿Ya quitaste las {{ d.etiquetas.length }} etiquetas de los bultos? Después ya no se pueden escanear.</p>
                      <div class="pr-row">
                        <button type="button" class="pr-link" (click)="confirmar.set(null)">Todavía no</button>
                        <button pButton type="button" class="pr-btn-sec" [disabled]="ocupado()" (click)="etiquetas()">
                          <span class="p-button-label">Sí, ya las quité</span>
                        </button>
                      </div>
                    </div>
                  } @else {
                    <button pButton type="button" class="p-button-outlined pr-btn-sec" [disabled]="ocupado()" (click)="confirmar.set('etiquetas')">
                      <span class="p-button-label">Ya quité las etiquetas</span>
                    </button>
                  }
                }
              }
            </section>

            @if (d.status === 'abierta') {
              <footer class="pr-bar">
                @if (d.faltan.length) {
                  <ul class="pr-faltan" aria-live="polite">
                    @for (f of d.faltan; track f) { <li>{{ f }}</li> }
                  </ul>
                }
                @if (confirmar() === 'cerrar') {
                  <div class="pr-conf" role="group" aria-label="Confirmar cierre">
                    <p>Se liberan su carreta y su posición@if (d.en_piso.unidad) { y se baja de la unidad {{ d.en_piso.unidad.etiqueta }}}. No se puede deshacer.</p>
                    <div class="pr-row">
                      <button type="button" class="pr-link" (click)="confirmar.set(null)">Todavía no</button>
                      <button pButton type="button" class="pr-btn" [disabled]="ocupado()" (click)="cerrar()">
                        <span class="p-button-label">Sí, cerrar la devolución</span>
                      </button>
                    </div>
                  </div>
                } @else {
                  <button pButton type="button" class="pr-btn" [disabled]="ocupado() || !d.puede_cerrar" (click)="confirmar.set('cerrar')">
                    <span class="p-button-label">Cerrar devolución</span>
                  </button>
                }
              </footer>
            }
          </div>
        }
      </p-dialog>
    </main>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    /* Angosto (celular o con el menú abierto): la sucursal baja bajo el título y ocupa el ancho. */
    @container (max-width: 30rem) {
      .pr-head { flex-direction: column; align-items: stretch; }
      .pr-pselect { min-width: 0; width: 100%; }
    }
    .pr { max-width: 44rem; margin: 0 auto; padding: var(--sp-3) var(--sp-3) calc(var(--sp-12) + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: var(--sp-4); }
    .pr-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: var(--sp-2); }
    .pr-head-t { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
    .pr-title { margin: 0; font-size: var(--fs-h2); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .pr-sub { margin: 0; color: var(--text-muted); font-size: var(--fs-body); }
    .pr-pselect { min-width: 14rem; }
    .pr-estado { display: flex; flex-direction: column; gap: var(--sp-1); }
    .pr-nomedido { margin: 0; font-size: var(--fs-sm); color: var(--warn-soft-fg); }
    .pr-aviso { margin: 0; display: flex; gap: var(--sp-2); align-items: flex-start; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); color: var(--text-main); }
    .pr-fallo { margin: 0; display: flex; gap: var(--sp-2); align-items: flex-start; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--bad-fg); border-radius: var(--r-md); color: var(--text-main); }
    .pr-mut { color: var(--text-muted); font-size: var(--fs-sm); }
    .pr-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--sp-2); }
    .pr-sec { display: flex; flex-direction: column; gap: var(--sp-2); }
    .pr-sec-h { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: var(--sp-2); }
    .pr-h2 { margin: 0; font-size: var(--fs-body); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .pr-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .pr-code { font-size: var(--fs-lg); font-weight: var(--fw-bold, 700); color: var(--text-main); font-variant-numeric: tabular-nums; }
    .pr-fila { width: 100%; min-height: 44px; display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2);
      padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); color: var(--text-main); cursor: pointer; text-align: left; }
    .pr-fila:hover { background: var(--overlay-hover); }
    .pr-fila-t { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .pr-fila-n { white-space: nowrap; font-variant-numeric: tabular-nums; color: var(--text-main); }
    .pr-ped { padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); display: flex; flex-direction: column; gap: var(--sp-1); }
    .pr-ped p { margin: 0; }
    .pr-ped-h { display: flex; justify-content: space-between; align-items: baseline; gap: var(--sp-2); }
    .pr-piezas { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--sp-1); }
    .pr-pieza { padding: 2px var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-sm); font-size: var(--fs-sm); color: var(--text-main); }
    .pr-bloqueo { display: flex; gap: var(--sp-2); align-items: flex-start; font-size: var(--fs-sm); color: var(--text-main); }
    .pr-btn, .pr-btn-sec { min-height: 44px; }
    .pr-btn { align-self: stretch; justify-content: center; }
    .pr-link { min-height: 44px; padding: 0 var(--sp-2); background: none; border: 0; color: var(--text-muted); text-decoration: underline; cursor: pointer; font-size: var(--fs-sm); align-self: flex-start; }
    .pr-fila:focus-visible, .pr-link:focus-visible, .pr-input:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .pr-dev { display: flex; flex-direction: column; gap: var(--sp-4); }
    .pr-dev p { margin: 0; }
    .pr-err { color: var(--bad-fg); font-size: var(--fs-body); }
    .pr-cerrada { display: flex; gap: var(--sp-2); align-items: center; color: var(--text-main); font-weight: var(--fw-bold, 700); }
    .pr-ren { display: grid; grid-template-columns: 1fr auto; gap: var(--sp-1) var(--sp-2); padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
    .pr-ren-t { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .pr-ren-p { color: var(--text-main); font-size: var(--fs-body); }
    .pr-ren--ok .pr-ren-p { color: var(--text-muted); }
    .pr-ren-c { font-size: var(--fs-lg); font-weight: var(--fw-bold, 700); color: var(--text-main); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pr-ren-a, .pr-nota { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
    .pr-nota { flex-direction: column; align-items: stretch; }
    .pr-res { font-size: var(--fs-sm); color: var(--text-main); }
    .pr-input { width: 100%; min-height: 44px; padding: 0 var(--sp-3); font-size: var(--fs-body); border: 1px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); box-sizing: border-box; }
    .pr-etqs { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--sp-1); }
    .pr-etq { padding: var(--sp-1) var(--sp-2); border: 1px dashed var(--border-color); border-radius: var(--r-sm); font-weight: var(--fw-bold, 700); color: var(--text-main); font-variant-numeric: tabular-nums; }
    .pr-conf { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .pr-conf p { margin: 0; color: var(--text-main); }
    .pr-bar { position: sticky; bottom: 0; display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-2) 0 calc(var(--sp-2) + env(safe-area-inset-bottom));
      background: var(--surface-overlay, var(--card-bg)); border-top: 1px solid var(--border-color); }
    .pr-faltan { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; font-size: var(--fs-sm); color: var(--text-main); }
  `],
})
export class AlmacenPorRegresarComponent implements OnInit {
  private readonly api = inject(DevolucionService);
  private readonly hoy = todayMx();

  readonly almacenes = signal<ConsolaSurtidoAlmacen[]>([]);
  readonly cargandoAlmacenes = signal(true);
  readonly errorAlmacenes = signal<string | null>(null);
  readonly sinPermiso = signal(false);
  readonly almacenId = signal('');

  readonly datos = signal<DevolucionPorRegresarResponse | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly verCerradas = signal(false);
  /** Lo que pasó al cerrar la última devolución (qué se liberó). */
  readonly aviso = signal<string | null>(null);
  /** Por qué no se pudo abrir una devolución (p. ej. alguien lo está checando). */
  readonly fallo = signal<string | null>(null);

  readonly pendientes = computed(() => ordenarPorRegresar(this.datos()?.pendientes ?? []));
  readonly vacio = computed(() => { const r = this.datos(); return !!r && !r.pendientes.length && !r.abiertas.length; });
  readonly cifras = computed<MetricStripItem[]>(() => {
    const r = this.datos();
    // Mientras no llega, la cifra no se pinta como cero.
    if (!r) return [{ label: 'Por regresar', value: '—', format: 'text' }, { label: 'En devolución', value: '—', format: 'text', tone: 'muted' }];
    return [
      { label: 'Por regresar', value: r.pendientes.length, format: 'number' },
      { label: 'En devolución', value: r.abiertas.length, format: 'number', tone: 'muted' },
    ];
  });

  readonly dev = signal<Devolucion | null>(null);
  readonly cargandoDev = signal(false);
  readonly errorDev = signal<string | null>(null);
  /** Se pone ANTES de pedir y se quita al responder: el doble toque no manda dos veces. */
  readonly ocupado = signal(false);
  readonly notaDe = signal<string | null>(null);
  readonly nota = signal('');
  readonly notaOk = computed(() => notaValida(this.nota()));
  readonly confirmar = signal<Confirmar>(null);
  readonly avance = computed(() => { const d = this.dev(); return d ? textoAvance(d) : ''; });
  readonly pendientesDev = computed(() => (this.dev()?.renglones ?? []).filter((r) => !r.resultado).length);

  ngOnInit(): void {
    this.cargarAlmacenes();
  }

  piezas(p: DevolucionPorRegresar): string[] { return piezasEnPiso(p.en_piso); }
  cantidad(r: DevolucionRenglon): string { return textoCantidad(r); }
  lugar(r: DevolucionRenglon): string { return textoLugar(r); }
  resuelto(r: DevolucionRenglon): string { return textoResuelto(r); }
  hora(iso: string | null | undefined): string { return cuando(iso, this.hoy); }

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
    this.datos.set(null);
    this.aviso.set(null);
    this.cargar();
  }

  cargar(): void {
    const w = this.almacenId();
    if (!w) return;
    this.cargando.set(true);
    this.error.set(null);
    this.api.porRegresar(w).subscribe({
      next: (r) => { this.datos.set(r); this.cargando.set(false); },
      error: (e) => { this.cargando.set(false); this.error.set(motivoHttp(e, 'cargar los pedidos por regresar')); },
    });
  }

  abrir(p: DevolucionPorRegresar): void {
    if (this.ocupado()) return;
    this.prepararVentana();
    this.api.abrir(this.almacenId(), p.order_id).subscribe({
      next: (d) => { this.ponerDev(d); this.cargar(); },
      error: (e) => { this.cargandoDev.set(false); this.ocupado.set(false); this.errorAbrir(motivoHttp(e, `abrir la devolución de ${p.order_code}`)); },
    });
  }

  verDevolucion(id: string): void {
    if (this.ocupado()) return;
    this.prepararVentana();
    this.api.detalle(id).subscribe({
      next: (d) => this.ponerDev(d),
      error: (e) => { this.cargandoDev.set(false); this.ocupado.set(false); this.errorAbrir(motivoHttp(e, 'abrir la devolución')); },
    });
  }

  regresado(r: DevolucionRenglon): void {
    this.escribir((id) => this.api.resolver(id, r.id, { resultado: 'regresado' }), 'marcar el producto como regresado');
  }

  pedirNota(r: DevolucionRenglon): void {
    this.nota.set('');
    this.notaDe.set(r.id);
  }

  faltante(r: DevolucionRenglon): void {
    if (!this.notaOk()) return;
    const nota = this.nota().trim();
    this.escribir((id) => this.api.resolver(id, r.id, { resultado: 'faltante', nota }), 'guardar el faltante');
  }

  deshacer(r: DevolucionRenglon): void {
    this.escribir((id) => this.api.deshacer(id, r.id), 'deshacer');
  }

  todoRegresado(): void {
    this.escribir((id) => this.api.todoRegresado(id), 'marcar todo como regresado');
  }

  etiquetas(): void {
    this.escribir((id) => this.api.etiquetasRetiradas(id), 'guardar que quitaste las etiquetas');
  }

  cerrar(): void {
    const d = this.dev();
    if (!d || this.ocupado()) return;
    this.ocupado.set(true);
    this.errorDev.set(null);
    this.api.cerrar(d.id).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        this.confirmar.set(null);
        this.aviso.set(textoCierre(r));
        this.dev.set(null);
        this.cargar();
      },
      error: (e) => { this.ocupado.set(false); this.confirmar.set(null); this.errorDev.set(motivoHttp(e, 'cerrar la devolución')); this.refrescarDev(d.id); },
    });
  }

  cerrarVentana(): void {
    if (this.ocupado()) return;
    this.dev.set(null);
    this.cargandoDev.set(false);
    this.errorDev.set(null);
    this.notaDe.set(null);
    this.confirmar.set(null);
    this.cargar();
  }

  private prepararVentana(): void {
    this.ocupado.set(true);
    this.cargandoDev.set(true);
    this.errorDev.set(null);
    this.notaDe.set(null);
    this.confirmar.set(null);
    this.aviso.set(null);
    this.fallo.set(null);
  }

  private ponerDev(d: Devolucion): void {
    this.dev.set(d);
    this.cargandoDev.set(false);
    this.ocupado.set(false);
    this.notaDe.set(null);
    this.confirmar.set(null);
  }

  /** No se pudo abrir: el motivo va arriba de la lista, donde está quien lo tocó. */
  private errorAbrir(m: string): void {
    this.dev.set(null);
    this.fallo.set(m);
    this.cargar();
  }

  private escribir(llamar: (id: string) => ReturnType<DevolucionService['detalle']>, accion: string): void {
    const d = this.dev();
    if (!d || this.ocupado()) return;
    this.ocupado.set(true);
    this.errorDev.set(null);
    llamar(d.id).subscribe({
      next: (x) => { this.errorDev.set(null); this.ponerDev(x); },
      error: (e) => { this.ocupado.set(false); this.errorDev.set(motivoHttp(e, accion)); this.refrescarDev(d.id); },
    });
  }

  /** Tras un error, se vuelve a leer: lo que se ve es lo que hay en el servidor. */
  private refrescarDev(id: string): void {
    this.api.detalle(id).subscribe({ next: (x) => { const err = this.errorDev(); this.dev.set(x); this.errorDev.set(err); }, error: () => undefined });
  }
}
