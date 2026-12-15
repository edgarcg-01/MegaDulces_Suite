import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { from, fromEvent, of, type Subscription } from 'rxjs';
import { catchError, map, mergeMap, toArray } from 'rxjs/operators';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { DatePickerModule } from 'primeng/datepicker';
import { DialogModule } from 'primeng/dialog';
import { CheckboxModule } from 'primeng/checkbox';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ConfirmationService, MessageService } from 'primeng/api';
import {
  diaMxDeInstante, mesCorto, warehouseName,
  type CajaRegistrada, type CajasDelDiaResponse, type EtiquetaCajaRecepcion, type ProductoParaCaja,
} from '@megadulces/contracts';
import { esNumeroDeCaja } from '@megadulces/contracts/http/codigo-de-barras';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { CajasAlRecibirService } from '../cajas-al-recibir.service';
import {
  cajasDelPedido, finDeMes, nuevaLlave, recordarSucursal, sucursalPropuesta, sucursalRecordada, totalDeCajas,
} from '../cajas-al-recibir.logic';
import { imprimirEtiquetasRecepcion } from '../etiquetas-caja-impresion';
import { motivoHttp } from '../shared/http-motivo';
import { DataScopeService, puedeEscribirEn } from '../../../core/services/data-scope.service';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';

/** Un renglón de caducidad en pantalla: el mes del empaque, como lo da el calendario. */
interface GrupoUi {
  cajas: number | null;
  fecha: Date | null;
}

/** La última tanda impresa, para reimprimirla entera si la impresora no la sacó. */
interface Tanda {
  nombre: string;
  numeros: string[];
}

const UNIDAD_LARGA: Record<string, [string, string]> = {
  PZA: ['pieza', 'piezas'], PZ: ['pieza', 'piezas'], PIEZA: ['pieza', 'piezas'],
  PAQ: ['paquete', 'paquetes'], CJA: ['caja', 'cajas'], CAJA: ['caja', 'cajas'],
  BTO: ['bulto', 'bultos'], BULTO: ['bulto', 'bultos'], CUB: ['cubeta', 'cubetas'], CUBETA: ['cubeta', 'cubetas'],
};

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * `[PQ.112.12]` **Etiquetas al recibir** — la PC del andén con su TSC da número a cada caja que llega y le imprime su
 * etiqueta horizontal, con la caducidad de esa caja (E1 de la recepción por escaneo en CEDIS, anexo R §9b; DR18,
 * DR21–DR23 firmadas). Tipo `captura`.
 *
 * Ficha (skill diseno §0b):
 *  1. Ve, en orden: dónde etiqueta (la sucursal) y qué rollo tiene que estar puesto; el campo de escaneo con el foco;
 *     el producto con su caja, cuántas cajas y el MES de caducidad (el que dice el empaque), y «Imprimir N etiquetas».
 *     Abajo, lo etiquetado hoy.
 *  2. No ve: la cola de órdenes de entrada de Kepler (pestaña «Por etiquetar»), costos ni existencia.
 *  3. Alcance: PC con lector USB (teclea y da Enter); todo con teclado. Escanear una etiqueta ya impresa abre esa caja
 *     para reimprimirla, corregir su caducidad o anularla. La última tanda se reimprime entera con un botón.
 *  4. Ligas: el producto, su caja y el número de caja del día los da el servidor (la ficha de Kepler de la sucursal),
 *     no la pantalla. La OC se liga en la rebanada siguiente, con la sesión de recepción.
 *  5. Le toca: sí, a quien etiqueta cajas (ALMACEN_ETIQUETAS_CAJA, la misma clave de «Por etiquetar»).
 * Jerarquía: primario = el producto y el botón de imprimir; secundario = el rollo y las cajas de hoy; terciario = el
 * número de cada etiqueta y su hora.
 * No resuelve: que la etiqueta se lea en papel térmico (prueba física RE.ETQ.3.5) y la liga con la OC.
 */
@Component({
  selector: 'app-almacen-etiquetas-recibir',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule, ButtonModule, SelectModule, InputTextModule, DatePickerModule,
    DialogModule, CheckboxModule, ToastModule, ConfirmDialogModule, LoadStateComponent],
  providers: [MessageService, ConfirmationService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast></p-toast>
    <p-confirmdialog></p-confirmdialog>
    <div class="surf-page in">
      <header class="surf-page-head ar-head">
        <h1>Etiquetas al recibir</h1>
        <div class="ar-ctx">
          @if (sucursales().length > 1) {
            <p-select [options]="sucursales()" optionLabel="label" optionValue="value" [ngModel]="sucursalMostrada() ?? sucursal()" (ngModelChange)="elegirSucursal($event)"
                      appendTo="body" inputId="ar-suc" ariaLabel="Sucursal donde etiquetas" class="ar-sel"></p-select>
          } @else if (sucursal()) {
            <span class="ar-suc">{{ nombreSucursal(sucursal()!) }}</span>
          }
          @if (errorRollo()) {
            <span class="ar-bad" role="alert">
              <i class="pi pi-exclamation-circle" aria-hidden="true"></i> No se pudo saber qué rollo va hoy. Sin eso no se imprime.
              <button pButton type="button" class="p-button-text p-button-sm" (click)="cargarRollo()"><span class="p-button-label">Reintentar</span></button>
            </span>
          } @else if (rollo(); as r) {
            @if (r.color) {
              <span class="ar-rollo" role="status">
                <span class="ar-swatch" [style.background]="r.hex" aria-hidden="true"></span>
                Rollo de {{ mesLargo(r.dia) }}: <strong>{{ r.color }}</strong>
              </span>
            } @else {
              <span class="ar-bad" role="alert"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> No hay color de rollo para {{ mesLargo(r.dia) }}. Pide a Sistemas que lo dé de alta.</span>
            }
          }
        </div>
      </header>

      @if (sinSucursal()) {
        <p class="ar-bad" role="alert">Tu usuario no puede etiquetar en ninguna sucursal. Pide a tu jefe que te dé la sucursal.</p>
      } @else {
        <section class="ar-paso" aria-labelledby="ar-p1-h">
          <label id="ar-p1-h" for="ar-scan" class="ar-paso-h">Producto</label>
          <div class="ar-scan-row">
            <input #scan pInputText id="ar-scan" type="search" class="ar-scan" [ngModel]="q()" (ngModelChange)="q.set($event)"
                   (keydown.enter)="buscar()" placeholder="Escanea la pieza, o escribe SKU o nombre"
                   enterkeyhint="search" autocomplete="off" [disabled]="!sucursal()" />
            <button pButton type="button" class="p-button-outlined" [disabled]="!q().trim() || buscando()" (click)="buscar()">
              <span class="p-button-label">Buscar</span>
            </button>
          </div>
          @if (buscando()) {
            <p class="ar-ter" role="status">Buscando…</p>
          } @else if (errorBusqueda()) {
            <p class="ar-bad" role="alert">{{ errorBusqueda() }}</p>
          } @else if (buscado() && !resultados().length) {
            <p class="ar-ter" role="status">«{{ buscado() }}» no está en la ficha de {{ nombreSucursal(sucursal()!) }}.</p>
          } @else if (resultados().length > 1 && !elegido()) {
            <ul class="ar-res" aria-label="Productos encontrados">
              @for (p of resultados(); track p.sku) {
                <li>
                  <button type="button" class="ar-res-btn" (click)="elegir(p)">
                    <span class="ar-res-n">{{ p.nombre || p.sku }}</span>
                    <span class="ar-ter">{{ p.sku }} · {{ p.caja ? 'caja de ' + p.caja.uxc + ' ' + unidadLarga(p.unidad_base, p.caja.uxc) : 'sin caja' }}</span>
                  </button>
                </li>
              }
            </ul>
            @if (masResultados()) { <p class="ar-ter">Hay más productos con esas palabras: escribe más del nombre.</p> }
          }
          @if (tanda(); as t) {
            <p class="ar-tanda">
              <span>Última tanda: {{ t.numeros.length }} {{ t.numeros.length === 1 ? 'etiqueta' : 'etiquetas' }} de {{ t.nombre }}.</span>
              <button pButton type="button" class="p-button-text p-button-sm" [disabled]="enviando()" (click)="reimprimirTanda()">
                <span class="p-button-icon pi pi-print" aria-hidden="true"></span><span class="p-button-label">Reimprimir la tanda</span>
              </button>
            </p>
          }
        </section>

        @if (elegido(); as p) {
          <section class="ar-paso ar-prod" aria-labelledby="ar-p2-h">
            <div class="ar-prod-head">
              <div>
                <h2 id="ar-p2-h" class="ar-prod-n">{{ p.nombre || p.sku }}</h2>
                <span class="ar-ter">SKU {{ p.sku }}{{ p.caja ? ' · caja de ' + p.caja.uxc + ' ' + unidadLarga(p.unidad_base, p.caja.uxc) : '' }}</span>
              </div>
              <button pButton type="button" class="p-button-text p-button-sm" (click)="cambiarProducto()"><span class="p-button-label">Cambiar producto</span></button>
            </div>

            @if (!p.caja) {
              <p class="ar-bad" role="alert"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> {{ p.sin_caja }}</p>
            } @else {
              <div class="ar-grupos" role="group" aria-label="Cajas por caducidad">
                @for (g of grupos(); track $index; let i = $index) {
                  <div class="ar-grupo">
                    <label class="ar-campo">
                      <span>Cajas</span>
                      <input pInputText [id]="'ar-cajas-' + i" type="text" inputmode="numeric" class="ar-num" autocomplete="off"
                             [value]="g.cajas ?? ''" (input)="cambiarCajas(i, $event)" (blur)="intento.set(true)"
                             (keydown.enter)="imprimir()" />
                    </label>
                    @if (!sinCaducidad()) {
                      <label class="ar-campo">
                        <span>Caduca (mes del empaque)</span>
                        <p-datepicker [ngModel]="g.fecha" (ngModelChange)="cambiarGrupo(i, { fecha: $event })" view="month" dateFormat="mm/yy"
                                      [minDate]="primerDiaDelMes()" [showIcon]="true" appendTo="body" [inputId]="'ar-cad-' + i"
                                      placeholder="mm/aa" (onClose)="intento.set(true)"></p-datepicker>
                      </label>
                    }
                    @if (grupos().length > 1) {
                      <button pButton type="button" class="p-button-text p-button-sm ar-quitar" (click)="quitarGrupo(i)" [attr.aria-label]="'Quitar el renglón ' + (i + 1)">
                        <span class="p-button-icon pi pi-times" aria-hidden="true"></span>
                      </button>
                    }
                  </div>
                }
              </div>
              <div class="ar-opciones">
                @if (!sinCaducidad()) {
                  <button pButton type="button" class="p-button-text p-button-sm" (click)="agregarGrupo()">
                    <span class="p-button-icon pi pi-plus" aria-hidden="true"></span><span class="p-button-label">Otra caducidad</span>
                  </button>
                }
                <label class="ar-check">
                  <p-checkbox [binary]="true" [ngModel]="sinCaducidad()" (ngModelChange)="cambiarSinCaducidad($event)" inputId="ar-sincad"></p-checkbox>
                  <span>No lleva caducidad</span>
                </label>
              </div>

              <div class="ar-pie">
                <span class="ar-resumen">
                  @if (total() > 0) {
                    <strong>{{ total() }} {{ total() === 1 ? 'caja' : 'cajas' }}</strong> · {{ total() * p.caja.uxc }} {{ unidadLarga(p.unidad_base, total() * p.caja.uxc) }}
                  }
                </span>
                @if (problema(); as m) { <span class="ar-falta" role="status"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ m }}</span> }
                <button pButton type="button" class="ar-imprimir" [disabled]="!puedeImprimir()" (click)="imprimir()">
                  <span class="p-button-icon pi pi-print" aria-hidden="true"></span>
                  <span class="p-button-label">Imprimir {{ total() || '' }} {{ total() === 1 ? 'etiqueta' : 'etiquetas' }}</span>
                </button>
              </div>
            }
          </section>
        }

        <section class="ar-hoy" aria-labelledby="ar-hoy-h">
          <div class="ar-hoy-head">
            <h2 id="ar-hoy-h" class="ar-hoy-t">Etiquetadas hoy</h2>
            @if (hoy(); as h) {
              <span class="ar-ter">
                {{ h.vigentes }} {{ h.vigentes === 1 ? 'caja' : 'cajas' }}{{ h.total > h.vigentes ? ' · ' + (h.total - h.vigentes) + ((h.total - h.vigentes) === 1 ? ' anulada' : ' anuladas') : '' }}{{ filtro() ? ' · ' + hoyVisibles().length + ' coinciden' : '' }}
              </span>
            }
            <input pInputText type="search" class="ar-filtro" [ngModel]="filtro()" (ngModelChange)="filtro.set($event)"
                   placeholder="Producto, SKU o número" aria-label="Buscar en lo etiquetado hoy" autocomplete="off" />
          </div>
          <app-load-state class="dt-scope" [loading]="cargandoHoy() && !hoy()" [error]="errorHoy()" [isEmpty]="!!hoy() && !hoyVisibles().length"
                          emptyIcon="pi-box" [emptyTitle]="filtro() ? 'Nada coincide' : 'Todavía no hay cajas etiquetadas hoy'"
                          [emptyHint]="filtro() ? 'Prueba con otro nombre o número.' : 'Las cajas que etiquetes aparecen aquí.'" (retry)="cargarHoy()">
            <p-table [value]="hoyVisibles()" dataKey="numero" size="small" [rowHover]="true" sortField="registrada_at" [sortOrder]="-1"
                     [paginator]="hoyVisibles().length > 50" [rows]="50"
                     class="surf-table surf-table--plain surf-table--sticky dt-stack">
              <ng-template #header>
                <tr>
                  <th pSortableColumn="registrada_at">Hora <p-sort-icon field="registrada_at" /></th>
                  <th pSortableColumn="nombre">Producto <p-sort-icon field="nombre" /></th>
                  <th pSortableColumn="consecutivo" class="comm-num">Caja n.º <p-sort-icon field="consecutivo" /></th>
                  <th pSortableColumn="caducidad">Caduca <p-sort-icon field="caducidad" /></th>
                  <th>Etiqueta</th>
                  <th><span class="ar-oculto">Acción</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-c>
                <tr class="ar-fila" tabindex="0" (click)="abrir(c)" (keydown.enter)="abrir(c)" [attr.aria-label]="'Abrir la caja ' + c.numero">
                  <td data-label="Hora" role="cell">{{ hora(c.registrada_at) }}</td>
                  <td data-label="Producto" role="cell"><span class="ar-celda-n">{{ c.nombre || c.sku }}</span><span class="ar-ter">{{ c.sku }}</span></td>
                  <td class="comm-num dt-num" data-label="Caja n.º" role="cell">{{ c.consecutivo }}</td>
                  <td data-label="Caduca" role="cell">{{ c.caducidad ? mes(c.caducidad) : 'Sin caducidad' }}</td>
                  <td data-label="Etiqueta" role="cell">
                    <span class="ar-mono">{{ c.numero }}</span>
                    @if (c.estado === 'anulada') { <span class="ar-anulada"><i class="pi pi-ban" aria-hidden="true"></i> Anulada</span> }
                  </td>
                  <td class="dt-actions" data-label="Acción" role="cell">
                    @if (c.estado === 'vigente') {
                      <button pButton type="button" class="p-button-sm p-button-text" [disabled]="enviando()"
                              (click)="$event.stopPropagation(); reimprimir(c)" (keydown.enter)="$event.stopPropagation()" [attr.aria-label]="'Reimprimir la caja ' + c.numero">
                        <span class="p-button-icon pi pi-print" aria-hidden="true"></span><span class="p-button-label">Reimprimir</span>
                      </button>
                    }
                  </td>
                </tr>
              </ng-template>
              <ng-template #footer>
                <tr>
                  <td colspan="2" data-label="Total de cajas" role="cell">Total de cajas</td>
                  <td class="comm-num dt-num" data-label="Cajas" role="cell">{{ vigentesVisibles() }} {{ vigentesVisibles() === 1 ? 'caja' : 'cajas' }}</td>
                  <td colspan="3" role="cell" class="ar-ter">{{ hoyVisibles().length > vigentesVisibles() ? 'sin contar las anuladas' : '' }}</td>
                </tr>
              </ng-template>
            </p-table>
          </app-load-state>
          @if (hoy()?.has_more) { <p class="ar-ter">Se muestran las {{ hoy()!.cajas.length }} más recientes de {{ hoy()!.total }}.</p> }
        </section>
      }
    </div>

    <p-dialog [visible]="!!abierta()" (visibleChange)="$event ? null : cerrar()" [modal]="true" [style]="{ width: '30rem' }"
              [header]="abierta() ? 'Caja ' + abierta()!.consecutivo + ' · ' + abierta()!.numero : ''"
              [dismissableMask]="!modo()" [closeOnEscape]="!modo()" [closable]="!modo()">
      @if (abierta(); as c) {
        <p class="ar-dlg-n">{{ c.nombre || c.sku }}</p>
        <p class="ar-ter">SKU {{ c.sku }} · caja de {{ c.uxc }} {{ unidadLarga(c.unidad_base, c.uxc) }} · {{ c.caducidad ? 'caduca ' + mes(c.caducidad) : 'sin caducidad' }} · {{ nombreSucursal(c.sucursal) }}</p>
        @if (!puedeEscribir(c.sucursal)) {
          <p class="ar-ter" role="status">Es de {{ nombreSucursal(c.sucursal) }}: aquí sólo se consulta.</p>
        } @else if (c.estado === 'anulada') {
          <p class="ar-anulada" role="status"><i class="pi pi-ban" aria-hidden="true"></i> Anulada: {{ c.anulada_motivo }}</p>
        } @else {
          @switch (modo()) {
            @case ('caducidad') {
              <div class="ar-form">
                <label class="ar-campo"><span>Caduca (mes del empaque)</span>
                  <p-datepicker [(ngModel)]="nuevaFecha" view="month" dateFormat="mm/yy" [minDate]="primerDiaDelMes()" [showIcon]="true"
                                appendTo="body" inputId="ar-dlg-cad" placeholder="mm/aa" [disabled]="nuevaSinCad"></p-datepicker>
                </label>
                <label class="ar-check"><p-checkbox [binary]="true" [(ngModel)]="nuevaSinCad" inputId="ar-dlg-sincad"></p-checkbox><span>No lleva caducidad</span></label>
                <label class="ar-campo"><span>Por qué</span><input pInputText id="ar-dlg-motivo" [(ngModel)]="motivo" autocomplete="off" maxlength="300" /></label>
                @if (sinCambio(c)) { <p class="ar-ter">Es la misma caducidad que ya tiene.</p> }
                <div class="ar-dlg-acc">
                  <button pButton type="button" class="p-button-text" (click)="modo.set(null)"><span class="p-button-label">Volver</span></button>
                  <button pButton type="button" [disabled]="enviando() || !motivo.trim() || (!nuevaSinCad && !nuevaFecha) || sinCambio(c)" (click)="corregir(c)"><span class="p-button-label">Guardar e imprimir</span></button>
                </div>
              </div>
            }
            @case ('anular') {
              <div class="ar-form">
                <label class="ar-campo"><span>Por qué se anula</span><input pInputText id="ar-dlg-anular" [(ngModel)]="motivo" autocomplete="off" maxlength="300" /></label>
                <p class="ar-ter">La etiqueta deja de valer. La caja no se borra.</p>
                <div class="ar-dlg-acc">
                  <button pButton type="button" class="p-button-text" (click)="modo.set(null)"><span class="p-button-label">Volver</span></button>
                  <button pButton type="button" class="p-button-danger p-button-outlined" [disabled]="enviando() || !motivo.trim()" (click)="anular(c)"><span class="p-button-label">Anular caja</span></button>
                </div>
              </div>
            }
            @default {
              <div class="ar-dlg-acc ar-dlg-main">
                <button pButton type="button" [disabled]="enviando()" (click)="reimprimir(c, true)">
                  <span class="p-button-icon pi pi-print" aria-hidden="true"></span><span class="p-button-label">Reimprimir</span>
                </button>
                <button pButton type="button" class="p-button-outlined" (click)="empezar('caducidad')"><span class="p-button-label">Corregir caducidad</span></button>
                <button pButton type="button" class="p-button-outlined p-button-danger p-button-sm ar-dlg-lejos" (click)="empezar('anular')"><span class="p-button-label">Anular caja</span></button>
              </div>
            }
          }
        }
      }
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .ar-head { display: flex; justify-content: space-between; align-items: center; gap: var(--sp-4); flex-wrap: wrap; }
    .ar-ctx { display: flex; align-items: center; gap: var(--sp-4); flex-wrap: wrap; }
    .ar-suc { font-size: var(--fs-lg); font-weight: var(--fw-medium); }
    .ar-rollo { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-lg); }
    .ar-swatch { width: 1.5rem; height: 1.5rem; border-radius: var(--r-sm); border: 1px solid var(--border-color); }
    .ar-paso { margin-top: var(--sp-5); }
    .ar-paso-h { display: block; font-weight: var(--fw-medium); margin-bottom: var(--sp-2); }
    .ar-scan-row { display: flex; gap: var(--sp-2); max-width: 40rem; }
    .ar-scan { flex: 1 1 auto; min-width: 0; font-size: var(--fs-lg); }
    .ar-res { list-style: none; margin: var(--sp-3) 0 0; padding: 0; display: grid; gap: var(--sp-1); max-width: 40rem; }
    .ar-res-btn { display: flex; flex-direction: column; align-items: flex-start; width: 100%; text-align: left; padding: var(--sp-2) var(--sp-3);
      border: 1px solid var(--border-color); border-radius: var(--r-md); background: transparent; color: inherit; cursor: pointer; font: inherit; min-height: 44px; }
    .ar-res-btn:hover { background: var(--overlay-hover); }
    .ar-res-btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ar-res-n { font-weight: var(--fw-medium); }
    .ar-tanda { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; margin: var(--sp-3) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ar-prod { padding-top: var(--sp-4); border-top: 1px solid var(--border-color); }
    .ar-prod-head { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--sp-3); }
    .ar-prod-n { font-size: var(--fs-h2); font-weight: var(--fw-bold); margin: 0; }
    .ar-grupos { display: grid; gap: var(--sp-2); margin-top: var(--sp-4); }
    .ar-grupo { display: flex; align-items: flex-end; gap: var(--sp-3); flex-wrap: wrap; }
    .ar-campo { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); }
    .ar-num { width: 7rem; font-size: var(--fs-lg); font-variant-numeric: tabular-nums; }
    .ar-opciones { display: flex; align-items: center; gap: var(--sp-4); margin-top: var(--sp-2); flex-wrap: wrap; }
    .ar-check { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); }
    .ar-pie { display: flex; align-items: center; gap: var(--sp-4); margin-top: var(--sp-4); flex-wrap: wrap; }
    .ar-resumen { font-variant-numeric: tabular-nums; }
    .ar-imprimir { margin-left: auto; }
    .ar-hoy { margin-top: var(--sp-6); }
    .ar-hoy-head { display: flex; align-items: baseline; gap: var(--sp-3); flex-wrap: wrap; margin-bottom: var(--sp-2); }
    .ar-hoy-t { font-size: var(--fs-h3); font-weight: var(--fw-medium); margin: 0; }
    .ar-filtro { margin-left: auto; flex: 0 1 16rem; min-width: 0; }
    .ar-fila { cursor: pointer; }
    .ar-fila:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    .ar-celda-n { display: block; }
    .ar-mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .ar-ter { display: block; color: var(--text-muted); font-size: var(--fs-xs); }
    .ar-bad { color: var(--bad-soft-fg); display: inline-flex; align-items: center; gap: var(--sp-1); flex-wrap: wrap; }
    .ar-falta { color: var(--text-muted); display: inline-flex; align-items: center; gap: var(--sp-1); }
    .ar-anulada { display: inline-flex; align-items: center; gap: var(--sp-1); margin-left: var(--sp-2); color: var(--text-muted); }
    .ar-oculto { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .ar-dlg-n { font-weight: var(--fw-medium); margin: 0 0 var(--sp-1); }
    .ar-form { display: grid; gap: var(--sp-3); margin-top: var(--sp-3); }
    .ar-dlg-acc { display: flex; justify-content: flex-end; gap: var(--sp-2); margin-top: var(--sp-3); flex-wrap: wrap; }
    .ar-dlg-main { flex-direction: row-reverse; justify-content: flex-start; }
    .ar-dlg-lejos { margin-right: auto; }
  `],
})
export class AlmacenEtiquetasRecibirComponent implements OnInit {
  private readonly api = inject(CajasAlRecibirService);
  private readonly scope = inject(DataScopeService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly scanRef = viewChild<ElementRef<HTMLInputElement>>('scan');

  private readonly alcance = this.scope.alcanceSucursal();
  private readonly opciones = this.scope.misSucursales();

  readonly rollo = signal<{ dia: string; mes: string; color: string | null; hex: string | null } | null>(null);
  readonly errorRollo = signal(false);
  readonly sucursal = signal<string | null>(null);
  /** Lo que muestra el selector mientras se confirma el cambio; `null` = la sucursal actual. */
  readonly sucursalMostrada = signal<string | null>(null);
  private subHoy?: Subscription;
  readonly q = signal('');
  readonly buscado = signal('');
  readonly buscando = signal(false);
  readonly errorBusqueda = signal<string | null>(null);
  readonly resultados = signal<ProductoParaCaja[]>([]);
  readonly masResultados = signal(false);
  readonly elegido = signal<ProductoParaCaja | null>(null);
  readonly grupos = signal<GrupoUi[]>([{ cajas: null, fecha: null }]);
  readonly sinCaducidad = signal(false);
  /** Se avisa lo que falta hasta que la persona sale de un campo o intenta imprimir: no se regaña mientras teclea. */
  readonly intento = signal(false);
  readonly enviando = signal(false);
  readonly tanda = signal<Tanda | null>(null);
  /** La llave del envío en curso: se conserva si falla, para que reintentar no duplique; se renueva al cambiar algo. */
  private llave = nuevaLlave();

  readonly hoy = signal<CajasDelDiaResponse | null>(null);
  readonly cargandoHoy = signal(false);
  readonly errorHoy = signal<string | null>(null);
  readonly filtro = signal('');

  readonly abierta = signal<CajaRegistrada | null>(null);
  readonly modo = signal<'caducidad' | 'anular' | null>(null);
  motivo = '';
  nuevaFecha: Date | null = null;
  nuevaSinCad = false;

  /** Las sucursales donde puede ESCRIBIR, con su nombre. */
  readonly sucursales = computed(() => {
    const dim = this.alcance();
    const ops = this.opciones() ?? [];
    if (!dim) return [];
    return ops.filter((o) => puedeEscribirEn(dim, o.value) === true).map((o) => ({ value: o.value, label: this.nombreSucursal(o.value) }));
  });
  readonly sinSucursal = computed(() => this.alcance() != null && this.opciones() != null && this.sucursales().length === 0);

  readonly diaHoy = computed(() => this.rollo()?.dia ?? diaMxDeInstante(new Date()) ?? '');
  /** El calendario no ofrece meses que ya pasaron: no se etiqueta mercancía caducada. */
  readonly primerDiaDelMes = computed(() => {
    const d = this.diaHoy();
    return /^\d{4}-\d{2}/.test(d) ? new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, 1) : null;
  });
  readonly total = computed(() => totalDeCajas(this.grupos()));
  readonly pedido = computed(() =>
    cajasDelPedido(this.grupos().map((g) => ({ cajas: g.cajas, caducidad: finDeMes(g.fecha) })), 1, this.sinCaducidad(), this.diaHoy()));
  readonly tocado = computed(() => this.grupos().some((g) => g.cajas != null || g.fecha != null) || this.sinCaducidad());
  readonly problema = computed(() => {
    const p = this.pedido();
    return typeof p === 'string' && this.tocado() && this.intento() ? p : null;
  });
  readonly puedeImprimir = computed(() =>
    !this.enviando() && !!this.rollo()?.color && !!this.elegido()?.caja && Array.isArray(this.pedido()) && !!this.sucursal());

  readonly hoyVisibles = computed(() =>
    filtrarPorBusqueda(this.hoy()?.cajas ?? [], this.filtro(), (c) => [c.nombre, c.sku, c.numero]));
  readonly vigentesVisibles = computed(() => this.hoyVisibles().filter((c) => c.estado === 'vigente').length);

  constructor() {
    // La sucursal se propone sola en cuanto el servidor dice dónde puede escribir.
    effect(() => {
      const lista = this.sucursales().map((s) => s.value);
      const actual = this.sucursal();
      if (actual && lista.includes(actual)) return;
      const s = sucursalPropuesta(lista, sucursalRecordada());
      if (s && s !== actual) {
        this.sucursal.set(s);
        this.cargarHoy();
      }
    });
  }

  ngOnInit(): void {
    this.cargarRollo();
    // Una PC que se queda abierta de un día (o un mes) a otro vuelve a preguntar el rollo al regresar a la pestaña.
    fromEvent(document, 'visibilitychange').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (document.visibilityState === 'visible') this.cargarRollo();
    });
  }

  cargarRollo(): void {
    this.errorRollo.set(false);
    this.api.rollo().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.rollo.set(r),
      error: () => this.errorRollo.set(true),
    });
  }

  elegirSucursal(s: string): void {
    this.sucursalMostrada.set(s);
    this.siNoSePierde(() => {
      this.sucursalMostrada.set(null);
      this.sucursal.set(s);
      recordarSucursal(s);
      this.hoy.set(null);
      this.limpiar();
      this.cargarHoy();
    }, () => this.sucursalMostrada.set(null)); // se queda en la que estaba, y el selector vuelve a mostrarla
  }

  cambiarProducto(): void {
    this.siNoSePierde(() => this.limpiar());
  }

  cargarHoy(): void {
    const s = this.sucursal();
    if (!s) return;
    this.cargandoHoy.set(true);
    this.errorHoy.set(null);
    this.subHoy?.unsubscribe();
    this.subHoy = this.api.delDia(s).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { if (r.sucursal === this.sucursal()) this.hoy.set(r); this.cargandoHoy.set(false); },
      error: (e) => { this.errorHoy.set(motivoHttp(e, 'cargar lo etiquetado hoy')); this.cargandoHoy.set(false); },
    });
  }

  buscar(): void {
    const s = this.sucursal();
    const q = this.q().trim();
    if (!s || !q || this.buscando()) return;
    this.errorBusqueda.set(null);
    if (esNumeroDeCaja(q)) {
      this.abrirPorNumero(q);
      return;
    }
    this.buscando.set(true);
    this.api.productos(s, q).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.buscando.set(false);
        const actual = this.elegido();
        // Volver a escanear la misma pieza («¿sí la leyó?») no borra lo capturado.
        if (r.productos.length === 1 && actual && r.productos[0].sku === actual.sku) {
          this.q.set('');
          setTimeout(() => document.getElementById('ar-cajas-0')?.focus());
          return;
        }
        this.siNoSePierde(() => {
          this.elegido.set(null);
          this.buscado.set(q);
          this.resultados.set(r.productos);
          this.masResultados.set(r.has_more);
          // Lo que el sistema ya sabe no se pregunta: un solo producto queda elegido.
          if (r.productos.length === 1) this.elegir(r.productos[0]);
        });
      },
      error: (e) => { this.buscando.set(false); this.errorBusqueda.set(motivoHttp(e, 'buscar el producto')); },
    });
  }

  elegir(p: ProductoParaCaja): void {
    this.elegido.set(p);
    this.grupos.set([{ cajas: null, fecha: null }]);
    this.sinCaducidad.set(false);
    this.intento.set(false);
    this.llave = nuevaLlave();
    if (p.caja) setTimeout(() => document.getElementById('ar-cajas-0')?.focus());
  }

  limpiar(): void {
    this.elegido.set(null);
    this.resultados.set([]);
    this.buscado.set('');
    this.q.set('');
    this.grupos.set([{ cajas: null, fecha: null }]);
    this.sinCaducidad.set(false);
    this.intento.set(false);
    this.llave = nuevaLlave();
    this.enfocarEscaneo();
  }

  /**
   * Sólo dígitos, y el campo muestra lo que vale. Un código de barras escaneado aquí por error queda completo
   * (13 dígitos) y choca con el tope de cajas: no se recorta a un número creíble.
   */
  cambiarCajas(i: number, ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const t = String(input.value ?? '').replace(/\D/g, '');
    if (input.value !== t) input.value = t;
    this.cambiarGrupo(i, { cajas: t === '' ? null : Number(t) });
  }

  cambiarGrupo(i: number, cambio: Partial<GrupoUi>): void {
    this.grupos.update((gs) => gs.map((g, j) => (j === i ? { ...g, ...cambio } : g)));
    this.llave = nuevaLlave();
  }

  cambiarSinCaducidad(v: boolean): void {
    this.sinCaducidad.set(!!v);
    this.llave = nuevaLlave();
  }

  agregarGrupo(): void {
    this.grupos.update((gs) => [...gs, { cajas: null, fecha: null }]);
    this.llave = nuevaLlave();
    const i = this.grupos().length - 1;
    setTimeout(() => document.getElementById('ar-cajas-' + i)?.focus());
  }

  quitarGrupo(i: number): void {
    this.grupos.update((gs) => gs.filter((_, j) => j !== i));
    this.llave = nuevaLlave();
  }

  imprimir(): void {
    this.intento.set(true);
    const p = this.elegido();
    const s = this.sucursal();
    const cajas = this.pedido();
    if (!this.puedeImprimir() || !p || !s || !Array.isArray(cajas)) return;
    const hoyPc = diaMxDeInstante(new Date());
    if (hoyPc && this.rollo()?.dia && hoyPc.slice(0, 7) !== this.rollo()!.dia.slice(0, 7)) {
      this.cargarRollo();
      this.toast.add({ severity: 'warn', summary: `Ya es ${this.mesLargo(hoyPc)}: revisa el rollo`, detail: 'Pon el rollo que dice arriba y vuelve a imprimir.', sticky: true });
      return;
    }
    this.enviando.set(true); // síncrono: el doble clic no manda dos veces
    this.api.registrar({ request_key: this.llave, sucursal: s, sku: p.sku, cajas })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.alDiaDelRollo(r.cajas[0]?.dia_recepcion, r.rollo);
          const nombre = p.nombre || p.sku;
          const nums = r.cajas.map((c) => c.consecutivo);
          const rango = nums.length === 1 ? `Caja ${nums[0]}` : `Cajas ${Math.min(...nums)} a ${Math.max(...nums)}`;
          this.tanda.set({ nombre, numeros: r.cajas.map((c) => c.numero) });
          this.imprimirYAvisar(r.etiquetas, `${r.cajas.length} ${r.cajas.length === 1 ? 'caja registrada' : 'cajas registradas'}`,
            `${rango} de ${nombre}. Si no salieron las etiquetas, usa «Reimprimir la tanda».`);
          this.limpiar();
          this.cargarHoy();
        },
        error: (e) => {
          this.enviando.set(false);
          // Lo de hoy se vuelve a leer: si el envío sí entró, aparece abajo y no se imprime dos veces a ciegas.
          this.cargarHoy();
          this.toast.add({ severity: 'error', summary: 'No se registraron las cajas', detail: motivoHttp(e, 'registrar las cajas'), sticky: true });
        },
      });
  }

  reimprimirTanda(): void {
    const t = this.tanda();
    if (!t || !t.numeros.length || this.enviando()) return;
    this.enviando.set(true);
    from(t.numeros).pipe(
      mergeMap((n) => this.api.reimprimir(n).pipe(map((r) => r.caja && r.etiqueta ? r : null), catchError(() => of(null))), 4),
      toArray(),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((rs) => {
      const ok = rs.filter((r): r is NonNullable<typeof r> => r != null).sort((a, b) => a.caja.consecutivo - b.caja.consecutivo);
      const fallan = t.numeros.length - ok.length;
      if (!ok.length) {
        this.enviando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se reimprimió la tanda', detail: 'Ninguna caja de la tanda se pudo leer. Revisa abajo si las anularon.' });
        return;
      }
      this.imprimirYAvisar(ok.map((r) => r.etiqueta), `${ok.length} ${ok.length === 1 ? 'etiqueta' : 'etiquetas'} otra vez`,
        fallan ? `${t.nombre}. ${fallan} no se imprimieron (anuladas o sin respuesta): revísalas abajo.` : t.nombre);
    });
  }

  abrir(c: CajaRegistrada): void {
    this.abierta.set(c);
    this.modo.set(null);
  }

  cerrar(): void {
    this.abierta.set(null);
    this.modo.set(null);
    this.enfocarEscaneo();
  }

  empezar(m: 'caducidad' | 'anular'): void {
    const c = this.abierta();
    this.motivo = '';
    this.nuevaSinCad = m === 'caducidad' && !c?.caducidad;
    this.nuevaFecha = c?.caducidad ? new Date(`${c.caducidad}T12:00:00`) : null;
    this.modo.set(m);
  }

  /** Corregir a la misma caducidad no cambia nada: no se ofrece ni se imprime. */
  sinCambio(c: CajaRegistrada): boolean {
    const nueva = this.nuevaSinCad ? null : finDeMes(this.nuevaFecha);
    if (!this.nuevaSinCad && !nueva) return false;
    return nueva === (c.caducidad ?? null);
  }

  reimprimir(c: CajaRegistrada, desdeDialogo = false): void {
    if (this.enviando()) return;
    this.enviando.set(true);
    this.api.reimprimir(c.numero).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        // Se cierra el diálogo: el Enter del siguiente escaneo no vuelve a reimprimir la misma caja.
        if (desdeDialogo) this.cerrar();
        this.imprimirYAvisar([r.etiqueta], 'Etiqueta otra vez', `Caja ${r.caja.consecutivo} · ${r.caja.numero}`);
      },
      error: (e) => { this.enviando.set(false); this.toast.add({ severity: 'error', summary: 'No se reimprimió', detail: motivoHttp(e, 'reimprimir la caja') }); },
    });
  }

  corregir(c: CajaRegistrada): void {
    if (this.enviando() || this.sinCambio(c)) return;
    const caducidad = this.nuevaSinCad ? null : finDeMes(this.nuevaFecha);
    this.enviando.set(true);
    this.api.corregirCaducidad(c.numero, { caducidad, motivo: this.motivo.trim() }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.cerrar();
        this.imprimirYAvisar([r.etiqueta], 'Caducidad corregida', `Caja ${r.caja.consecutivo} · ${r.caja.caducidad ? mesCorto(r.caja.caducidad) : 'sin caducidad'}. Cambia la etiqueta de la caja.`);
        this.cargarHoy();
      },
      error: (e) => { this.enviando.set(false); this.toast.add({ severity: 'error', summary: 'No se corrigió la caducidad', detail: motivoHttp(e, 'corregir la caducidad') }); },
    });
  }

  anular(c: CajaRegistrada): void {
    if (this.enviando()) return;
    this.enviando.set(true);
    this.api.anular(c.numero, { motivo: this.motivo.trim() }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.enviando.set(false);
        this.toast.add({ severity: 'success', summary: `Caja ${r.caja.consecutivo} anulada`, detail: 'Quita su etiqueta de la caja.' });
        this.cerrar();
        this.cargarHoy();
      },
      error: (e) => { this.enviando.set(false); this.toast.add({ severity: 'error', summary: 'No se anuló la caja', detail: motivoHttp(e, 'anular la caja') }); },
    });
  }

  private abrirPorNumero(numero: string): void {
    this.buscando.set(true);
    this.api.caja(numero).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.buscando.set(false); this.q.set(''); this.abrir(r.caja); },
      error: (e) => { this.buscando.set(false); this.errorBusqueda.set(motivoHttp(e, 'leer la caja')); },
    });
  }

  /** Lo capturado no se pierde sin preguntar. */
  private siNoSePierde(seguir: () => void, cancelar?: () => void): void {
    if (!this.elegido() || !this.tocado()) {
      seguir();
      return;
    }
    this.confirmar.confirm({
      header: '¿Descartar lo capturado?',
      message: 'Las cajas y caducidades que escribiste de este producto no se han impreso.',
      acceptLabel: 'Descartar',
      rejectLabel: 'Seguir capturando',
      accept: seguir,
      reject: cancelar,
    });
  }

  /**
   * El rollo lo dice el servidor con cada envío (el día de llegada es el suyo, no el de la PC): una pantalla abierta
   * de un mes a otro se corrige sola y avisa que hay que cambiar el rollo.
   */
  private alDiaDelRollo(dia: string | undefined, rollo: { color: string; hex: string }): void {
    const antes = this.rollo();
    if (!dia || (antes?.dia && dia < antes.dia)) return;
    const cambioDeMes = !!antes?.dia && antes.dia.slice(0, 7) !== dia.slice(0, 7);
    this.rollo.set({ dia, mes: mesCorto(dia) ?? '', color: rollo.color, hex: rollo.hex });
    if (cambioDeMes) {
      this.toast.add({ severity: 'warn', summary: `Ya es ${this.mesLargo(dia)}: pon el rollo ${rollo.color}`, detail: 'Las etiquetas de hoy van en el rollo de este mes.', sticky: true });
    }
  }

  private imprimirYAvisar(etiquetas: EtiquetaCajaRecepcion[], resumen: string, detalle: string): void {
    imprimirEtiquetasRecepcion(etiquetas, () => {
      this.enviando.set(false);
      this.toast.add({ severity: 'success', summary: resumen, detail: detalle });
      // El diálogo de impresión se lleva el foco: vuelve al escaneo para la siguiente pieza.
      if (!this.abierta()) this.enfocarEscaneo();
    });
  }

  private enfocarEscaneo(): void {
    setTimeout(() => this.scanRef()?.nativeElement.focus());
  }

  /** La unidad en texto corrido, como la escribe el vocabulario: «40 piezas», «25 kg», «2 paquetes». */
  unidadLarga(rotulo: string | null | undefined, n: number): string {
    const r = String(rotulo ?? '').trim().toUpperCase();
    if (r === 'KG' || r === 'KGS') return 'kg';
    const nombre = UNIDAD_LARGA[r];
    if (!nombre) return r.toLowerCase();
    return n === 1 ? nombre[0] : nombre[1];
  }
  puedeEscribir(sucursal: string): boolean {
    return this.sucursales().some((s) => s.value === sucursal);
  }
  nombreSucursal(code: string): string {
    return warehouseName(code) || code;
  }
  mes(dia: string): string {
    return mesCorto(dia) ?? dia;
  }
  mesLargo(dia: string): string {
    return MESES[Number(String(dia).slice(5, 7)) - 1] ?? '';
  }
  hora(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit' });
  }
}
