import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { timeout, type Subscription } from 'rxjs';
import { DIAS_DEL_CONTROL, DIAS_DE_LAS_CERRADAS, warehouseName, type EstadoDeLaOrden, type OcParaRecibir, type OcsParaRecibirResponse } from '@megadulces/contracts';
import { SegmentedComponent, type SegOption } from '../../../../shared/components/segmented/segmented.component';
import { nombreProveedor } from '../../../compras/catalogo-proveedor';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { motivoHttp, type ErrorHttpLike } from '../../shared/http-motivo';
import { TOPE } from '../anden-offline';
import { buscarSinSenal, guardarLista, leerLista } from '../copia-en-equipo';
import type { SinGuardarEnElEquipo } from '../carreta-de-recepcion';
import { ESTILOS_DE_RECIBIR } from '../estilos-de-recibir';
import {
  DIAS_DE_MUCHO, ESTADOS_PENDIENTES, NOMBRE_DEL_ESTADO, comoLlego, cuantos, datoDeLaOrden, horaCorta, pedidaHace, pieDeLaOrden, porDia, porEstado, porProveedor, porQueSalio,
  productosEnPalabras, proveedorCorto, queSigue, suEntrada, textoSinOrdenes, TECLADO, type AlAbrir,
} from '../ordenes-del-control';
import { SenalDelAndenService } from '../senal-del-anden.service';
import { AndenAvisarCamionComponent } from './anden-avisar-camion.component';
import { AndenOrdenDetenidaComponent } from './anden-orden-detenida.component';
import { AndenOrdenHechaComponent } from './anden-orden-hecha.component';
import { AndenTarjetaOrdenComponent } from './anden-tarjeta-orden.component';
import { AndenTituloComponent } from './anden-titulo.component';
import { ScanFieldComponent } from './scan-field.component';

const ESPERA_AL_ESCRIBIR_MS = 300;
/** La PC del andén se queda abierta todo el día: la lista no puede quedarse en la de la mañana. */
const REFRESCO_MS = 60_000;

/** Por dónde iba la persona al abrir una orden: al volver, la lista está igual. `ver`: la orden que se enseña al llegar. */
export interface PorDondeIba {
  sucursal: string;
  estado: EstadoDeLaOrden | null;
  buscar: string;
  folio: string;
  ver?: 'hecha' | 'detenida';
}

/**
 * `[PQ.112.23]` **La entrada de «Recibir compra»** (DR46, Edgar 2026-12-31): qué acabo de hacer, qué está detenido, qué me toca y qué
 * viene. Un solo campo busca en todos los estados, escaneando o escribiendo.
 *
 *  · En el equipo de mano, lo detenido y lo que le toca a la persona; lo demás, a un toque. En la PC cabe todo, en dos columnas.
 *  · ⛔ El Enter de la pistola abre sólo si hay UNA coincidencia: un folio de compra y uno de entrada pueden ser el mismo número.
 *  · Una etiqueta de caja enseña de qué producto y de qué compra es, y no abre nada sola: quien la pasa quiere saber qué es.
 *  · Sin señal se ve lo último que hubo, con su hora, y se puede seguir una orden que ya se abrió en este equipo.
 */
@Component({
  selector: 'app-anden-ordenes',
  standalone: true,
  imports: [
    ButtonModule, NgTemplateOutlet, SegmentedComponent, ScanFieldComponent, AndenTituloComponent, AndenTarjetaOrdenComponent, AndenAvisarCamionComponent,
    AndenOrdenDetenidaComponent, AndenOrdenHechaComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (viendo(); as v) {
      @if (v.como === 'detenida') {
        <app-anden-orden-detenida [folio]="v.folio" [sucursal]="sucursal()" [volverA]="deDonde()" [sinGuardar]="sinGuardar().has(v.folio)" [cerreYo]="ultima()?.folio === v.folio"
          (volver)="ver(null)" (abrir)="recibir($event)" (verOtra)="ver({ folio: $event, como: 'detenida' })" (otra)="inicio()" (resuelta)="alDia()" (yaEntro)="ver({ folio: v.folio, como: 'hecha' })" />
      } @else {
        <app-anden-orden-hecha [folio]="v.folio" [sucursal]="sucursal()" [volverA]="deDonde()" [sinGuardar]="sinGuardar().has(v.folio)" [cerreYo]="ultima()?.folio === v.folio"
          (volver)="ver(null)" (otra)="inicio()" (abrir)="recibir($event)" (verOtra)="ver($event)" />
      }
    }

    <ng-template #porLlegar let-os>
      @for (g of porProveedor(os); track $index) {
        <section class="ao-prov" [attr.aria-label]="g.titulo">
          <ul class="rc-lista">
            @if (g.titulo) { <li class="rc-fila ao-prov-t"><b class="rc-fila-t">{{ g.titulo }}</b><span class="rc-fila-n">{{ g.ordenes.length }} órdenes</span></li> }
            @for (o of g.ordenes; track o.folio) {
              <li>
                <button type="button" class="rc-fila ao-row" [class.ao-hija]="g.titulo" [attr.data-folio]="o.folio" (click)="tocar(o)">
                  <span class="rc-fila-t">{{ g.titulo ? 'OC ' + o.folio : proveedorCorto(o.proveedor_nombre) }}</span>
                  <span class="rc-fila-n">{{ datoDeLaOrden(o) }}</span>
                  <span class="rc-fila-s">
                    @if (!g.titulo) { OC {{ o.folio }} · }
                    @if (pieDeLaOrden(o); as p) {
                      @if (p.vieja) { <b><i class="pi pi-clock" aria-hidden="true"></i>&ngsp;<span class="ao-ped">{{ p.pedida }}</span></b> } @else { <span class="ao-ped">{{ p.pedida }}</span> }
                      @if (p.pista) { <span> · {{ p.pista }}</span> }
                    }
                    @if (porQueSalio(o); as s) { <span class="ao-salio"><i class="pi pi-search" aria-hidden="true"></i> {{ s.antes }}<b>{{ s.documento }}</b>{{ s.despues }}</span> }
                  </span>
                  <i class="pi pi-chevron-right rc-ir" aria-hidden="true"></i>
                </button>
              </li>
            }
          </ul>
        </section>
      }
    </ng-template>

    <ng-template #cerradas let-os>
      <ul class="rc-lista">
        @for (o of os; track o.folio) {
          <li>
            <button type="button" class="rc-fila ao-row" [attr.data-folio]="o.folio" (click)="tocar(o)">
              <span class="rc-fila-t">{{ proveedorCorto(o.proveedor_nombre) }}</span>
              <span class="rc-fila-n">{{ datoDeLaOrden(o) }}</span>
              <span class="rc-fila-s">
                @if (o.estado === 'completada') {
                  @if (comoLlego(o.contra_lo_pedido); as c) { @if (c.distinta) { <b>{{ c.texto }}</b> } @else { <span>{{ c.texto }}</span> } }
                  <span class="ao-docs">OC {{ o.folio }}@if (suEntrada(o, !!buscando()); as e) { · {{ e }} }</span>
                } @else { OC {{ o.folio }} · {{ pedidaHace(o) }} }
                @if (sinGuardar().has(o.folio)) { <b class="ao-salio">Tiene productos sin guardar en este equipo.</b> }
                @if (porQueSalio(o); as s) { <span class="ao-salio"><i class="pi pi-search" aria-hidden="true"></i> {{ s.antes }}<b>{{ s.documento }}</b>{{ s.despues }}</span> }
              </span>
              <i class="pi pi-chevron-right rc-ir" aria-hidden="true"></i>
            </button>
          </li>
        }
      </ul>
    </ng-template>

    <ng-template #tarjetas let-os>
      @for (o of os; track o.folio) {
        <app-anden-tarjeta-orden [o]="o" [ancha]="!mano()" [sinGuardar]="sinGuardar().has(o.folio)" (abrir)="abrirComo(o.folio, $event)" />
      }
    </ng-template>

    <!-- La lista no se va al ver una orden: al volver está donde se dejó. -->
    <div class="ao rc-pila" [class.ao-mano]="mano()" [hidden]="!!viendo()">
      <div class="ao-cab">
        <app-anden-titulo [a]="esPortada() ? 'Entradas' : 'Recibir compra'" [titulo]="titulo()" [sub]="sub()" (volver)="atras()" />
        @if (esPortada() && ultima(); as u) {
          <p class="ao-ult"><i class="pi pi-check-circle" aria-hidden="true"></i><span>Cerraste <b>{{ nombreProveedor(u.proveedor_nombre) }}</b>, {{ hora(u.at) }}</span>
            <button type="button" class="rc-lk" (click)="abrirComo(u.folio, 'hecha')">Ver</button></p>
        }
      </div>
      @if (senal.sinDesde(); as t) {
        <div class="ao-sin" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i><p><b>Sin conexión desde las {{ horaCorta(t) }}</b><br>Sigue escaneando: se queda en este equipo.</p></div>
      }
      @if (esPortada()) { <ng-content select="[arriba]" /> }

      <div class="ao-busca">
        <app-scan-field class="ao-campo"
          [valor]="buscar()" (valorChange)="alEscribir($event)" (keydown.enter)="enterAqui = true" (enter)="alSoltarEnter()"
          etiqueta="Buscar una orden por folio, proveedor, producto o etiqueta" [placeholder]="mano() ? 'Escanea o busca una orden' : 'Escanea producto o folio, o escribe el proveedor'"
          [compacto]="mano()" [conCamara]="false" [rotulos]="rotulos" />
        @if (!mano() && esPortada()) { <ng-container [ngTemplateOutlet]="hechas" /> }
      </div>
      <p class="rc-vivo" aria-live="polite">{{ anuncio() }}</p>

      @if (mano() && !buscar().trim() && !cerrado() && cuenta(); as c) {
        @if (senal.sinDesde() && esPortada() && guardadas().length) { <ng-container [ngTemplateOutlet]="enEquipo" /> }
        @if (deLas(); as h) { <div class="rc-h"><h3>Órdenes de {{ nombreSucursal() }} <small>como estaban a las {{ h }}</small></h3></div> }
        <div class="ao-estados" role="group" aria-label="Órdenes por estado">
          @for (e of pendientes; track e) {
            <button type="button" class="ao-e" [class.ao-e-sel]="estado() === e" [class.ao-e-mal]="e === 'detenida' && c[e] > 0" [attr.aria-pressed]="estado() === e" (click)="elegir(e)">
              <b>{{ c[e] }}</b> {{ nombreDe(e) }}
            </button>
          }
        </div>
        @if (esPortada() && !senal.sinDesde()) { <ng-container [ngTemplateOutlet]="hechas" /> }
      } @else if (deLas(); as h) {
        <p class="rc-nota" role="status"><i class="pi pi-info-circle" aria-hidden="true"></i> Es la lista como estaba a las {{ h }}.</p>
      }

      @if (error(); as e) {
        <div class="rc-error" role="alert">
          <p>No se pudieron cargar las órdenes</p>
          <p>{{ e }}</p>
          <button pButton type="button" class="rc-bt" severity="secondary" [outlined]="true" (click)="cargar()">Reintentar</button>
        </div>
      }

      <!-- ── La portada ── -->
      @if (esPortada()) {
        @if (portada(); as r) {
          @if ((!senal.sinDesde() || !mano()) && guardadas().length) { <ng-container [ngTemplateOutlet]="enEquipo" /> }
          @if (nada()) {
            <div class="rc-caja ao-nada"><p class="rc-gde">No hay nada por recibir</p><p class="rc-s">Las órdenes nuevas aparecen aquí solas.</p></div>
          }
          @if (sinEstado().length) { <ng-container [ngTemplateOutlet]="porLlegar" [ngTemplateOutletContext]="{ $implicit: sinEstado() }" /> }
          @if (mano()) {
            @if (!senal.sinDesde()) {
              @if (de('detenida').length) {
                <div class="rc-h"><h3>Detenidas <small>{{ cuenta()?.detenida }}</small></h3></div>
                <ng-container [ngTemplateOutlet]="tarjetas" [ngTemplateOutletContext]="{ $implicit: de('detenida') }" />
              }
              @if (de('recibiendo').length) {
                <div class="rc-h"><h3>Recibiendo <small>{{ teTocan() }}</small></h3>
                  @if (mias().length < de('recibiendo').length) { <button type="button" class="rc-lk" (click)="elegir('recibiendo')">Ver las {{ cuenta()?.recibiendo }}</button> }</div>
                <ng-container [ngTemplateOutlet]="tarjetas" [ngTemplateOutletContext]="{ $implicit: mias() }" />
              }
              @if (cuenta()?.por_llegar; as n) {
                <div class="rc-h"><h3>Por llegar <small>{{ n }}</small></h3><button type="button" class="rc-lk" (click)="elegir('por_llegar')">{{ n === 1 ? 'Ver la orden' : 'Ver las ' + n }}</button></div>
              }
              @if (cuenta()) { <app-anden-avisar-camion [sucursal]="sucursal()" /> }
            } @else {
              <p class="rc-nota">Sin señal no se puede cerrar una recepción ni ver las completadas.</p>
            }
          } @else if (cuenta(); as c) {
            <div class="ao-cols">
              <div class="rc-pila">
                @if (c.detenida) { <div class="rc-h"><h3>Detenidas <small>{{ c.detenida }}</small></h3></div> }
                <ng-container [ngTemplateOutlet]="tarjetas" [ngTemplateOutletContext]="{ $implicit: de('detenida') }" />
                @if (c.recibiendo) { <div class="rc-h"><h3>Recibiendo <small>{{ c.recibiendo }} · {{ teTocan() }}</small></h3></div> }
                <ng-container [ngTemplateOutlet]="tarjetas" [ngTemplateOutletContext]="{ $implicit: ordenadas() }" />
                <app-anden-avisar-camion [sucursal]="sucursal()" />
              </div>
              <div class="rc-pila ao-compacta">
                @if (c.por_llegar) {
                  <div class="rc-h"><h3>Por llegar <small>{{ c.por_llegar }}</small></h3>
                    @if (de('por_llegar').length < c.por_llegar) { <button type="button" class="rc-lk" (click)="elegir('por_llegar')">Ver las {{ c.por_llegar }}</button> }</div>
                  <ng-container [ngTemplateOutlet]="porLlegar" [ngTemplateOutletContext]="{ $implicit: de('por_llegar') }" />
                }
              </div>
            </div>
          }
          <ng-content select="[abajo]" />
        } @else if (!error()) { <p class="rc-nota" role="status">Cargando las órdenes…</p> }
      }

      <!-- ── Lo buscado, o las de un estado ── -->
      @if (!esPortada()) {
        @if (cerrado() && senal.sinDesde()) {
          <p class="rc-nota">Sin señal no se pueden ver las {{ nombreDe(estado()!).toLowerCase() }}.</p>
        } @else if (lista(); as os) {
          <div class="rc-pila" [class.ao-espera]="buscar().trim() !== buscando()" [class.ao-compacta]="!mano()">
            @if (buscando(); as q) {
              @if (os.length) { <p class="rc-nota"><b>{{ cuantasSon(os.length) }} con {{ q }}.</b> {{ os.length > 1 ? 'Toca la que buscas.' : '' }}</p> }
              @else { <p class="rc-nota"><b>Ninguna orden con «{{ q }}».</b> {{ senal.sinDesde() ? 'Sin señal sólo se busca por folio o proveedor, en lo que hay en este equipo.' : 'Se buscó en las compras de los últimos ' + diasDelControl + ' días.' }}</p> }
              @for (g of porEstado(os); track g.titulo) {
                @if (g.titulo) { <div class="rc-h"><h3>{{ g.titulo }}</h3></div> }
                @switch (g.ordenes[0].estado) {
                  @case ('detenida') { <ng-container [ngTemplateOutlet]="tarjetas" [ngTemplateOutletContext]="{ $implicit: g.ordenes }" /> }
                  @case ('recibiendo') { <ng-container [ngTemplateOutlet]="tarjetas" [ngTemplateOutletContext]="{ $implicit: g.ordenes }" /> }
                  @case ('completada') { <ng-container [ngTemplateOutlet]="cerradas" [ngTemplateOutletContext]="{ $implicit: g.ordenes }" /> }
                  @case ('cancelada') { <ng-container [ngTemplateOutlet]="cerradas" [ngTemplateOutletContext]="{ $implicit: g.ordenes }" /> }
                  @default { <ng-container [ngTemplateOutlet]="porLlegar" [ngTemplateOutletContext]="{ $implicit: g.ordenes }" /> }
                }
              }
              @if (!os.length && !senal.sinDesde()) { <app-anden-avisar-camion [sucursal]="sucursal()" /> }
            } @else {
              @if (estado() === 'completada') { <app-segmented [options]="comoLlegaron" [value]="distintas() ? 'distintas' : 'todas'" (valueChange)="verDistintas($event === 'distintas')" ariaLabel="Qué completadas ver" /> }
              @if (!os.length) { <p class="rc-nota">{{ textoSinOrdenes(estado()!, distintas()) }}</p> }
              @switch (estado()) {
                @case ('recibiendo') {
                  @if (mias().length) { <div class="rc-h"><h3>Te tocan a ti <small>{{ mias().length }}</small></h3></div> }
                  <ng-container [ngTemplateOutlet]="tarjetas" [ngTemplateOutletContext]="{ $implicit: mias() }" />
                  @if (deOtros().length) { <div class="rc-h"><h3>Les tocan a otros <small>{{ deOtros().length }} · también puedes seguirlas tú</small></h3></div> }
                  <ng-container [ngTemplateOutlet]="tarjetas" [ngTemplateOutletContext]="{ $implicit: deOtros() }" />
                }
                @case ('detenida') { <ng-container [ngTemplateOutlet]="tarjetas" [ngTemplateOutletContext]="{ $implicit: os }" /> }
                @case ('por_llegar') {
                  @if (os.length) {
                    <p class="rc-nota">Escanea un producto, busca al proveedor o toca la orden.@if (viejas(); as n) { <br><b>{{ n }} {{ n === 1 ? 'lleva' : 'llevan' }} más de un mes:</b> Compras confirma si {{ n === 1 ? 'viene' : 'vienen' }}. }</p>
                  }
                  <ng-container [ngTemplateOutlet]="porLlegar" [ngTemplateOutletContext]="{ $implicit: os }" />
                  @if (!senal.sinDesde()) { <app-anden-avisar-camion [sucursal]="sucursal()" /> }
                }
                @case ('completada') {
                  @for (g of porDia(os); track g.titulo) {
                    @if (g.titulo) { <div class="rc-h"><h3>{{ g.titulo }}</h3></div> }
                    <ng-container [ngTemplateOutlet]="cerradas" [ngTemplateOutletContext]="{ $implicit: g.ordenes }" />
                  }
                }
                @case ('cancelada') { @if (os.length) { <ng-container [ngTemplateOutlet]="cerradas" [ngTemplateOutletContext]="{ $implicit: os }" /> } }
              }
            }
            @if (errorMas(); as e) { <p class="rc-nota" role="alert"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> {{ e }}</p> }
            @if (hayMas()) {
              <button pButton type="button" class="rc-pr" severity="secondary" [outlined]="true" [loading]="cargandoMas()" [disabled]="cargandoMas()" (click)="verMas()">{{ textoVerMas() }}</button>
            }
          </div>
        } @else if (!error()) { <p class="rc-nota" role="status">{{ buscar().trim() ? 'Buscando…' : 'Cargando las órdenes…' }}</p> }
      }
    </div>

    <ng-template #hechas>
      @if (cuenta(); as c) {
        <div class="ao-hechas"><span>Últimos {{ diasCerradas }} días</span>
          <span><button type="button" class="rc-lk" (click)="elegir('completada')">Completadas {{ c.completada }}</button> <button type="button" class="rc-lk" (click)="elegir('cancelada')">Canceladas {{ c.cancelada }}</button></span></div>
      }
    </ng-template>

    <ng-template #enEquipo>
      <div class="rc-h"><h3>Guardado sólo en este equipo</h3></div>
      @for (g of guardadas(); track g.folio) {
        <article class="rc-caja ao-eq" [attr.aria-label]="g.nombre + ', OC ' + g.folio">
          <p class="ao-eq-a"><span><b>{{ g.nombre }}</b>&ngsp;<span class="rc-s">OC {{ g.folio }}</span></span><b>{{ g.dato }}</b></p>
          <p class="rc-s ao-eq-m">{{ g.que }}</p>
          <div class="ao-eq-p"><span class="rc-s">{{ g.cuando }}<br><b>Te toca a ti</b></span>
            <button pButton type="button" class="rc-bt" severity="secondary" [outlined]="true" (click)="recibir(g.folio)">Seguir recibiendo</button></div>
        </article>
      }
    </ng-template>
  `,
  styles: [ESTILOS_DE_RECIBIR, `
    :host { display: block; container-type: inline-size; }
    .ao[hidden] { display: none; }
    .ao { gap: var(--sp-3); }
    .ao-mano { gap: var(--sp-2); }
    .ao-cab { display: flex; flex-direction: column; gap: var(--sp-1); }
    .ao-ult { display: flex; align-items: center; gap: var(--sp-2); margin: 0; font-size: var(--fs-sm); border-bottom: 1px solid var(--border-color); }
    .ao-ult > .pi { color: var(--text-muted); }
    .ao-ult > span { flex: 1; min-width: 0; }
    .ao-sin { display: flex; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); font-size: var(--fs-sm); color: var(--card-bg); background: var(--text-main); border: 1px solid transparent; border-radius: var(--r-md); }
    .ao-sin p { margin: 0; }
    .ao-sin .pi { margin-top: 2px; }
    .ao-busca { display: flex; flex-direction: column; gap: var(--sp-1); }
    .ao-estados { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--sp-2); }
    .ao-e {
      min-width: 0; min-height: 52px; padding: var(--sp-1); cursor: pointer; font: inherit; font-size: var(--fs-xs); line-height: 1.2; color: var(--text-muted); text-align: center;
      background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md);
    }
    .ao-e b { display: block; font-size: var(--fs-h2); line-height: 1.15; font-weight: var(--fw-bold); color: var(--text-main); font-variant-numeric: tabular-nums; }
    .ao-e:hover { background: var(--overlay-hover); }
    .ao-e-mal b { color: var(--bad-fg); }
    .ao-e-sel { background: var(--overlay-selected); border-color: var(--text-main); box-shadow: inset 0 0 0 1px var(--text-main); color: var(--text-main); font-weight: var(--fw-bold); }
    .ao-e:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ao-hechas { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--text-muted); }
    .ao-hechas .rc-lk + .rc-lk { margin-left: var(--sp-2); }
    .ao-mano .ao-hechas, .ao-mano .rc-h { margin-block: calc(-1 * var(--sp-1)); }
    .ao-nada { padding: var(--sp-8) var(--sp-4); text-align: center; }
    .ao-prov-t { background: var(--overlay-hover); min-height: 0; }
    .ao-hija { padding-left: var(--sp-5); }
    .ao-hija .rc-fila-t { font-weight: var(--fw-medium); }
    .ao-hija .ao-ped { display: inline-block; }
    .ao-hija .ao-ped::first-letter { text-transform: uppercase; }
    .ao-docs, .ao-salio { display: block; }
    /* Lo de la búsqueda anterior, mientras llega lo que se está escribiendo. */
    .ao-espera { opacity: .55; }
    .ao-eq-a, .ao-eq-p { display: flex; justify-content: space-between; align-items: center; gap: var(--sp-3); }
    .ao-eq .ao-eq-m { color: var(--text-main); }
    .ao-cols { display: flex; flex-direction: column; gap: var(--sp-3); }
    @container (min-width: 56rem) {
      .ao-cab { flex-direction: row; align-items: center; justify-content: space-between; gap: var(--sp-6); }
      .ao-ult { border: 0; }
      .ao-ult > span { flex: none; }
      .ao-busca { flex-direction: row; align-items: flex-start; gap: var(--sp-6); }
      .ao-campo { flex: 0 1 40rem; }
      .ao-busca .ao-hechas { flex: 1; justify-content: flex-end; min-height: 52px; }
      .ao-cols { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-5); align-items: start; }
      /* En la PC, cada orden por llegar en un renglón: las veinte se ven sin desplazarse. */
      .ao-compacta .rc-fila { grid-template-columns: auto 1fr auto; min-height: 34px; padding-block: var(--sp-1); }
      .ao-compacta .rc-fila-s { grid-column: 2; grid-row: 1; }
      .ao-compacta .rc-fila-n { grid-column: 3; grid-row: 1; }
      .ao-compacta .ao-docs { display: inline; }
      .ao-compacta .ao-docs::before { content: ' · '; }
    }
  `],
})
export class AndenOrdenesComponent {
  private readonly api = inject(RecepcionOcService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly cdr = inject(ChangeDetectorRef);
  readonly senal = inject(SenalDelAndenService);

  readonly sucursal = input.required<string>();
  /** De quién es la copia que queda en el equipo; sin usuario no se guarda. */
  readonly usuario = input<string | null>(null);
  /** El equipo de mano: lo que toca ahora, y lo demás a un toque. */
  readonly mano = input(false);
  /** Las órdenes con algo escaneado en este equipo que todavía no se guarda. */
  readonly sinGuardar = input<ReadonlyMap<string, SinGuardarEnElEquipo>>(new Map());
  readonly porDondeIba = model<PorDondeIba | null>(null);
  /** Una orden que se va a recibir. */
  readonly abrir = output<string>();
  readonly volver = output<void>();

  readonly diasDelControl = DIAS_DEL_CONTROL;
  readonly diasCerradas = DIAS_DE_LAS_CERRADAS;
  readonly pendientes = ESTADOS_PENDIENTES;
  readonly rotulos = TECLADO;
  readonly comoLlegaron: SegOption[] = [{ label: 'Todas', value: 'todas' }, { label: 'Distintas a lo pedido', value: 'distintas' }];
  readonly datoDeLaOrden = datoDeLaOrden;
  readonly pieDeLaOrden = pieDeLaOrden;
  readonly pedidaHace = pedidaHace;
  readonly porQueSalio = porQueSalio;
  readonly porProveedor = porProveedor;
  readonly porEstado = porEstado;
  readonly porDia = porDia;
  readonly comoLlego = comoLlego;
  readonly suEntrada = suEntrada;
  readonly proveedorCorto = proveedorCorto;
  readonly nombreProveedor = nombreProveedor;
  readonly textoSinOrdenes = textoSinOrdenes;
  readonly horaCorta = horaCorta;

  /** `null`: la portada. */
  readonly estado = signal<EstadoDeLaOrden | null>(null);
  readonly distintas = signal(false);
  readonly buscar = signal('');
  /** Lo buscado que está a la vista: el texto del campo va por delante mientras se escribe. */
  readonly buscando = signal('');
  /** Las que están por hacer, de la sucursal: de aquí salen la portada y sus tres estados. */
  readonly portada = signal<OcsParaRecibirResponse | null>(null);
  /** Lo que se pidió aparte: una búsqueda, las cerradas, o un estado que no cupo en la portada. */
  private readonly aparte = signal<{ ocs: OcParaRecibir[]; mas: boolean } | null>(null);
  readonly cargandoMas = signal(false);
  readonly error = signal<string | null>(null);
  /** Falló «Ver más»: lo que ya estaba a la vista se queda. */
  readonly errorMas = signal<string | null>(null);
  /** La hora de la lista a la vista, si no se pudo poner al día. */
  readonly deLas = computed(() => { const [vieja, sin, at] = [this.noContesto(), this.senal.sinDesde(), this.alDiaDesde()]; return at && (vieja || sin != null) ? horaCorta(at) : null; });
  /** El Enter que se suelta en el campo también se oprimió ahí: el que tocó «Recibir compra» con el teclado no busca. */
  enterAqui = false;
  readonly viendo = signal<{ folio: string; como: 'hecha' | 'detenida' } | null>(null);
  readonly anuncio = signal('');

  readonly cuenta = computed(() => this.portada()?.cuenta ?? null);
  readonly ultima = computed(() => this.portada()?.ultima_cerrada ?? null);
  readonly esPortada = computed(() => !this.estado() && !this.buscar().trim());
  readonly cerrado = computed(() => this.estado() === 'completada' || this.estado() === 'cancelada');
  /** Los pendientes ya vienen en la portada; si no cupieron todos, se piden. */
  private readonly alcanza = computed(() => !this.cerrado() && !this.portada()?.has_more);
  readonly nombreSucursal = computed(() => warehouseName(this.sucursal()) || 'la sucursal');
  readonly titulo = computed(() => { const e = this.estado(); return this.buscar().trim() ? 'Búsqueda' : e ? NOMBRE_DEL_ESTADO[e] : 'Recibir compra'; });
  readonly sub = computed(() => {
    if (this.buscar().trim()) return this.nombreSucursal();
    const c = this.cuenta();
    switch (this.estado()) {
      case 'detenida': return 'No avanzan hasta que se resuelva';
      case 'recibiendo': return 'Empezadas y sin cerrar';
      case 'por_llegar': return 'Pedidas y sin recibir';
      case 'completada': return c ? `${c.completada} en los últimos ${DIAS_DE_LAS_CERRADAS} días` : null;
      case 'cancelada': return c ? `${c.cancelada} en los últimos ${DIAS_DE_LAS_CERRADAS} días` : null;
      default: return this.nombreSucursal();
    }
  });
  /** A dónde se vuelve desde una orden: de donde se abrió. */
  readonly deDonde = computed(() => { const e = this.estado(); return this.buscar().trim() ? 'Búsqueda' : e ? NOMBRE_DEL_ESTADO[e] : 'Recibir compra'; });

  private readonly porEstadoDeLaPortada = computed(() => {
    const m = new Map<EstadoDeLaOrden | undefined, OcParaRecibir[]>();
    for (const o of this.portada()?.ocs ?? []) m.set(o.estado, [...(m.get(o.estado) ?? []), o]);
    return m;
  });
  readonly sinEstado = computed(() => this.porEstadoDeLaPortada().get(undefined) ?? []);
  readonly lista = computed<OcParaRecibir[] | null>(() => {
    const e = this.estado();
    if (e && this.alcanza()) return this.portada() ? this.de(e) : null;
    return this.aparte()?.ocs ?? null;
  });
  private readonly recibiendo = computed(() => (this.estado() === 'recibiendo' ? this.lista() ?? [] : this.de('recibiendo')));
  readonly mias = computed(() => this.recibiendo().filter((o) => o.le_toca?.a === 'tu'));
  readonly deOtros = computed(() => this.recibiendo().filter((o) => o.le_toca?.a !== 'tu'));
  readonly ordenadas = computed(() => [...this.mias(), ...this.deOtros()]);
  readonly teTocan = computed(() => {
    const [n, de] = [this.mias().length, this.cuenta()?.recibiendo ?? this.recibiendo().length];
    if (!n) return this.mano() ? `${de} · ninguna te toca a ti` : 'ninguna te toca a ti';
    return `${n === 1 ? 'te toca' : 'te tocan'} ${n}${this.mano() ? ` de ${de}` : ''}`;
  });
  readonly viejas = computed(() => (this.lista() ?? []).filter((o) => (o.dias ?? 0) > DIAS_DE_MUCHO).length);
  readonly hayMas = computed(() => !!this.aparte()?.mas && !(this.estado() && this.alcanza()));
  readonly textoVerMas = computed(() => {
    const e = this.estado();
    const quedan = e && !this.distintas() && !this.buscando() ? (this.cuenta()?.[e] ?? 0) - (this.lista()?.length ?? 0) : 0;
    return quedan > 0 ? `Ver más (quedan ${quedan})` : 'Ver más';
  });
  readonly nada = computed(() => {
    const c = this.cuenta();
    return !this.guardadas().length && (c ? !(c.detenida + c.recibiendo + c.por_llegar) : !this.portada()?.ocs.length);
  });

  /** Lo de este equipo que no se ha guardado. Lo que ya se ve en su tarjeta no se repite. */
  readonly guardadas = computed(() => {
    const sinSenal = this.senal.sinDesde() != null;
    const ya = new Set(sinSenal ? [] : [...this.de('detenida'), ...(this.mano() ? this.mias() : this.de('recibiendo'))].map((o) => o.folio));
    const ocs = new Map((this.portada()?.ocs ?? []).map((o) => [o.folio, o]));
    return [...this.sinGuardar()].filter(([f]) => !ya.has(f)).map(([folio, x]) => {
      const o = ocs.get(folio);
      const faltan = x.productos - x.listos;
      return {
        folio, nombre: o ? proveedorCorto(o.proveedor_nombre) : 'Orden de compra',
        dato: o?.productos ? `${x.productos} de ${productosEnPalabras(o.productos)}` : productosEnPalabras(x.productos),
        que: !sinSenal ? 'Falta guardarlos: ábrela para terminar.'
          : !faltan ? 'Se envían solos al volver la señal. No sigas esta orden en otro equipo.'
            : `${x.listos ? `${cuantos(x.listos, 'se envía solo', 'se envían solos')} al volver la señal y falta` : 'Falta'} terminar ${faltan}. No sigas esta orden en otro equipo.`,
        cuando: `Escaneados ${horaCorta(x.at)}`,
      };
    });
  });

  private espera: ReturnType<typeof setTimeout> | null = null;
  private enCurso: Subscription | null = null;
  private dePortada: Subscription | null = null;
  private readonly alDiaDesde = signal(0);
  private readonly noContesto = signal(false);

  constructor() {
    effect(() => {
      const s = this.sucursal();
      untracked(() => {
        const iba = this.porDondeIba();
        const vuelve = iba?.sucursal === s ? iba : null;
        this.porDondeIba.set(null);
        this.estado.set(vuelve?.estado ?? null);
        this.buscar.set(vuelve?.buscar ?? '');
        this.viendo.set(vuelve?.ver ? { folio: vuelve.folio, como: vuelve.ver } : null);
        this.portada.set(null);
        this.aparte.set(null);
        this.cargar(vuelve ? () => this.hasta(vuelve.folio) : undefined);
      });
    });
    // Sin señal se vuelve a pedir sola; al volver, la lista ya es la de ahora.
    effect(() => { if (this.senal.intento()) untracked(() => this.alDia()); });
    document.addEventListener('keydown', this.alTeclearFuera);
    const reloj = setInterval(() => this.alDia(), REFRESCO_MS);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('keydown', this.alTeclearFuera);
      clearInterval(reloj);
      this.olvidarEspera();
      this.enCurso?.unsubscribe();
      this.dePortada?.unsubscribe();
    });
  }

  de(e: EstadoDeLaOrden): OcParaRecibir[] { return this.porEstadoDeLaPortada().get(e) ?? []; }
  nombreDe(e: EstadoDeLaOrden): string { return NOMBRE_DEL_ESTADO[e]; }
  hora(iso: string): string { return horaCorta(Date.parse(iso)); }
  cuantasSon(n: number): string { return this.hayMas() ? `${n} órdenes o más` : cuantos(n, 'orden', 'órdenes'); }

  /**
   * Lo que dispare la pistola con el foco en un botón, o viendo una orden, cae en el buscador: el foco se toma ANTES de que la
   * tecla escriba, así que ni la primera letra del código se pierde.
   */
  private readonly alTeclearFuera = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || e.key === ' ') return;
    if (document.activeElement?.closest('input:not([type=radio]), textarea, select, [contenteditable], [role="dialog"]')) return;
    if (this.viendo()) { this.viendo.set(null); this.cdr.detectChanges(); }
    this.tomarElCampo();
  };

  /** Queda seleccionado: el siguiente disparo pisa lo anterior. ⛔ Sin mover la pantalla, que puede estar más abajo en la lista. */
  private tomarElCampo(): void {
    const campo = this.host.nativeElement.querySelector('app-scan-field input') as HTMLInputElement | null;
    campo?.focus({ preventScroll: true });
    campo?.select();
  }

  /**
   * Pide lo que se ve. `alTerminar` recibe las órdenes de esta consulta; si otra la alcanza antes, no se llama. ⛔ La respuesta no
   * toca el foco: la letra que sigue a una pausa borraría lo escrito.
   */
  cargar(alTerminar?: (ordenes: OcParaRecibir[]) => void): void {
    this.olvidarEspera();
    this.enCurso?.unsubscribe();
    this.cargandoMas.set(false);
    this.error.set(null);
    this.errorMas.set(null);
    const q = this.buscar().trim();
    if (!q && (!this.estado() || this.alcanza())) { this.buscando.set(''); this.pedirPortada(alTerminar); return; }
    // La cuenta de los estados viene con la portada: se pide aunque se haya vuelto directo a una búsqueda.
    if (!this.portada()) this.pedirPortada();
    this.enCurso = this.api.ocs(this.sucursal(), this.que(q)).pipe(timeout(TOPE.lectura)).subscribe({
      next: (r) => {
        this.senal.contesto();
        this.buscando.set(q);
        this.aparte.set({ ocs: r.ocs, mas: r.has_more });
        this.anuncio.set(r.ocs.length ? `${this.cuantasSon(r.ocs.length)}.` : 'Ninguna orden.');
        alTerminar?.(r.ocs);
      },
      error: (e: unknown) => {
        const p = this.portada();
        if (!this.senal.fallo(e)) { this.error.set(motivoHttp(e as ErrorHttpLike, 'cargar las órdenes')); return; }
        if (!q || !p) return;
        const ocs = buscarSinSenal(p.ocs, q);
        this.buscando.set(q);
        this.aparte.set({ ocs, mas: false });
        alTerminar?.(ocs);
      },
    });
  }

  private pedirPortada(alTerminar?: (ordenes: OcParaRecibir[]) => void): void {
    this.dePortada?.unsubscribe();
    this.dePortada = this.api.ocs(this.sucursal()).pipe(timeout(TOPE.lectura)).subscribe({
      next: (r) => {
        this.senal.contesto();
        this.alDiaDesde.set(Date.now());
        this.noContesto.set(false);
        this.error.set(null);
        this.portada.set(r);
        const u = this.usuario();
        if (u) guardarLista(localStorage, u, this.sucursal(), r);
        alTerminar?.(this.lista() ?? r.ocs);
      },
      error: (e: unknown) => this.sinPortada(e, alTerminar),
    });
  }

  /** No contestó: se queda lo que había, o lo último que hubo en este equipo, y se dice de qué hora es. */
  private sinPortada(e: unknown, alTerminar?: (ordenes: OcParaRecibir[]) => void): void {
    const sinSenal = this.senal.fallo(e);
    if (!this.portada()) {
      const u = this.usuario();
      const copia = sinSenal && u ? leerLista(localStorage, u, this.sucursal()) : null;
      if (!copia) { this.error.set(motivoHttp(e as ErrorHttpLike, 'cargar las órdenes')); return; }
      this.alDiaDesde.set(copia.at);
      this.portada.set({ ...copia.dato, ultima_cerrada: null });
    }
    this.noContesto.set(true);
    alTerminar?.(this.lista() ?? []);
  }

  verMas(): void {
    const ya = this.aparte()?.ocs;
    if (!ya || this.cargandoMas()) return;
    this.cargandoMas.set(true);
    this.errorMas.set(null);
    this.enCurso?.unsubscribe();
    this.enCurso = this.api.ocs(this.sucursal(), { ...this.que(this.buscando()), desde: ya.length }).subscribe({
      next: (r) => {
        const vistas = new Set(ya.map((o) => o.folio));
        this.aparte.set({ ocs: [...ya, ...r.ocs.filter((o) => !vistas.has(o.folio))], mas: r.has_more });
        this.cargandoMas.set(false);
      },
      error: (e: unknown) => { this.errorMas.set(motivoHttp(e as ErrorHttpLike, 'cargar más órdenes')); this.cargandoMas.set(false); },
    });
  }

  /** Tocar el estado elegido lo quita: se vuelve a la portada. */
  elegir(e: EstadoDeLaOrden): void {
    this.irA(this.estado() === e ? null : e);
  }

  verDistintas(si: boolean): void {
    if (si === this.distintas()) return;
    this.distintas.set(si);
    this.aparte.set(null);
    this.cargar();
  }

  /** A la portada, listo para el siguiente camión. */
  inicio(): void {
    this.viendo.set(null);
    this.irA(null);
  }

  atras(): void {
    if (this.esPortada()) this.volver.emit();
    else this.irA(null);
  }

  private irA(e: EstadoDeLaOrden | null): void {
    this.estado.set(e);
    this.distintas.set(false);
    this.buscar.set('');
    this.buscando.set('');
    // Bajo un estado nunca se ven las órdenes de otro.
    this.aparte.set(null);
    this.cargar();
    this.host.nativeElement.scrollIntoView?.({ block: 'start' });
    setTimeout(() => this.tomarElCampo(), 0);
  }

  alEscribir(t: string): void {
    this.buscar.set(t);
    // Se busca en todos los estados: un estado marcado diría que sólo se buscó en él.
    if (t.trim()) { this.estado.set(null); this.distintas.set(false); } else { this.buscando.set(''); this.aparte.set(null); }
    this.olvidarEspera();
    // Lo que venía en camino es de lo que ya no se busca.
    this.enCurso?.unsubscribe();
    this.cargandoMas.set(false);
    this.espera = setTimeout(() => this.cargar(), ESPERA_AL_ESCRIBIR_MS);
  }

  alSoltarEnter(): void {
    const propio = this.enterAqui;
    this.enterAqui = false;
    if (propio) this.alEnter();
  }

  /**
   * La pistola termina en Enter: una sola coincidencia se abre. ⛔ Entre varias no se escoge ninguna, ni por folio exacto: el 1163
   * puede ser la compra de un proveedor y la entrada de otro. Lo escrito queda seleccionado: el siguiente disparo lo pisa.
   */
  alEnter(): void {
    if (!this.buscar().trim()) return;
    this.cargar((os) => {
      if (os.length === 1 && os[0].coincide?.con !== 'caja') this.tocar(os[0]);
    });
    setTimeout(() => this.tomarElCampo(), 0);
  }

  tocar(o: OcParaRecibir): void { this.abrirComo(o.folio, queSigue(o, this.sinGuardar().has(o.folio)).va); }

  abrirComo(folio: string, va: AlAbrir): void {
    if (va === 'recibir') this.recibir(folio);
    else this.ver({ folio, como: va });
  }

  recibir(folio: string): void {
    // Una sola coincidencia ya cumplió: al volver se ve la portada. Entre varias, se vuelve a lo buscado.
    const buscar = (this.lista()?.length ?? 0) > 1 ? this.buscando() : '';
    this.porDondeIba.set({ sucursal: this.sucursal(), estado: this.estado(), buscar, folio });
    this.abrir.emit(folio);
  }

  ver(v: { folio: string; como: 'hecha' | 'detenida' } | null): void {
    const veia = this.viendo();
    this.viendo.set(v);
    if (v) { this.host.nativeElement.scrollIntoView?.({ block: 'start' }); return; }
    if (!veia) return;
    setTimeout(() => this.tomarElCampo(), 0);
    this.hasta(veia.folio);
  }

  /** La lista, a la altura de esa orden. */
  private hasta(folio: string): void {
    setTimeout(() => {
      const filas = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('[data-folio]'));
      filas.find((f) => f.dataset['folio'] === folio)?.scrollIntoView?.({ block: 'center' });
    }, 0);
  }

  /** Lo pendiente se pone al día solo. Si falla, se queda lo que había, se dice de qué hora es y se intenta en la siguiente vuelta. */
  alDia(): void {
    if (this.error() || this.cargandoMas() || this.espera || (typeof document !== 'undefined' && document.hidden)) return;
    if (this.portada()) this.pedirPortada();
    else this.cargar();
  }

  private que(q: string): { q?: string; estado?: EstadoDeLaOrden; distintas?: boolean } {
    const estado = this.estado();
    return q ? { q } : estado ? { estado, ...(this.distintas() ? { distintas: true } : {}) } : {};
  }

  private olvidarEspera(): void {
    if (this.espera) clearTimeout(this.espera);
    this.espera = null;
  }
}
