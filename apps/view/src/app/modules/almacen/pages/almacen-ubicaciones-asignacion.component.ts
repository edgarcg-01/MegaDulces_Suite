import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Location } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, debounceTime, firstValueFrom, map } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import {
  describeLocationCode,
  esPrefijoDeUbicacion,
  type ClaveDeKepler,
  LOCATION_RACK_RE,
  parseLocationCode,
  type AssignmentRole,
  type ProductAssignment,
  type ProductLocationDetail,
  type ProductLocationFilter,
  type ProductLocationRow,
  type ProductLocationsList,
  type ProductPresentation,
  type WarehouseLocationRow,
} from '@megadulces/contracts';
import { Permission } from '../../../core/constants/permissions';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { UsoService } from '../../../core/services/uso.service';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { UbicacionesAsignacionExcelComponent } from '../components/ubicaciones-asignacion-excel.component';
import { ProductScanFieldComponent } from '../../comercial/components/product-scan-field.component';
import {
  clasificarLectura,
  lugaresEnPalabras,
  papelLabel,
  papelParaUbicacion,
  presentacionDeLectura,
  presentacionParaLugar,
  tipoLabel,
  tipoPorDefecto,
  type LugarEnPalabras,
} from '../components/ubicaciones-censo.logica';
import { codigoDeNivel, leerContenidoDeNivel, pedidoDeNivel, rotuloDeContenido, TOPE_CONTENIDO } from '../components/ubicaciones-contenido.logica';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { elegirAlmacen, guardarAlmacenPreferido } from '../shared/almacen-preferido';

const PAGINA = 50;

/** Un `<input type="number">` con ngModel entrega number, null o '' — nunca se asume string. */
type Cantidad = string | number | null;
interface Edicion { id: string; code: string; min: Cantidad; max: Cantidad }
type Deshacer = { tipo: 'quitar'; id: string } | { tipo: 'volver'; id: string; code: string };
interface Aviso { tono: 'ok' | 'mal' | 'info'; texto: string; deshacer?: Deshacer }
/** Lo asignado escaneando en una ubicación de trabajo («Aquí»), para verlo y quitarlo en el acto. */
interface Hecho { id: string; code: string; sku: string; nombre: string; rotulo: string | null }
/** Una ubicación que no existe: se crea y después se hace lo que se iba a hacer con ella. */
interface PorCrear { code: string; luego: 'aqui' | 'asignar' }
/** `[UB.RF.21]` Lo que se tiene en la mano, para el renglón de arriba de la barra de trabajo. */
interface EnLaMano { etiqueta: string; que: string; esCodigo: boolean; cuantos: number; aqui: boolean }
/** Un renglón de la presentación: un papel y sus asignaciones (vacío = «falta»). */
interface FilaPapel { papel: AssignmentRole; etiqueta: string; asignaciones: ProductAssignment[] }

/**
 * `[UB.RF.11]` Ubicar productos — la Asignación rehecha desde cero (FASE_UB §8.2, maqueta aprobada por
 * Edgar el 2026-11-19: «generémosla desde 0, práctica y lo más accesible para el usuario»).
 *
 * Lo que la motivó, medido en prod ese día: la pantalla decía «0 % ya ubicado» con 8 productos ya
 * puestos en tienda (sólo contaba el lugar de surtido en bodega), el camino a mano no creaba la
 * ubicación que faltaba (Padre Hidalgo no tenía ninguna de bodega) y 6 de 17 asignaciones se
 * rechazaron sin dejar su motivo.
 *
 * UN campo arriba, para lector, cámara-teclado o dedos:
 * - un **producto** abre su ficha; con una ubicación de trabajo («Aquí: BA053») se asigna ahí;
 * - una **ubicación** con un producto abierto le da ese lugar; sin producto, queda como «Aquí» y cada
 *   producto que se escanee después va a ella (el censo de UB.3b, ya sin ser «otra vista»).
 * El papel sale de la ubicación (B de surtido → lugar fijo, B de reserva → reserva, T → tienda) y la
 * presentación del código de barras leído; si no se leyó y hay más de una, se pregunta (`[UB.RF.13]`:
 * un producto va en paquete O en caja, nunca se exige un lugar por presentación). Si la ubicación no existe, se crea
 * en el acto. Cada guardado se confirma con «Deshacer»; cada rechazo deja su motivo (incidente).
 *
 * La lista va por venta de 30 días (lo más vendido primero) y cada tarjeta dice en palabras dónde está
 * el producto: «Tienda TA011 · Bodega falta».
 */
@Component({
  selector: 'app-almacen-ubicaciones-asignacion',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, SelectModule, InputTextModule, SegmentedComponent, ProductScanFieldComponent, UbicacionesAsignacionExcelComponent, LoadStateComponent, MetricStripComponent, FreshnessPillComponent],
  template: `
    <div class="surf-page in">
      <header class="surf-page-head ub-head">
        <div class="ub-head-text">
          <h1>Ubicar productos</h1>
          <!-- fetch y no data: dice cuándo llegó la lista, no promete la edad del ODS. -->
          <app-freshness-pill measures="fetch" [since]="cargadoEn()" />
        </div>
        @if (almacenOpts().length > 1) {
          <label class="ub-f ub-alm" for="ub-alm"><span class="ub-l">Almacén</span>
            <p-select inputId="ub-alm" [options]="almacenOpts()" optionLabel="label" optionValue="value" [ngModel]="warehouseId()" (onChange)="pickAlmacen($event.value)" appendTo="body" />
          </label>
        } @else if (almacen(); as w) {
          <span class="ub-meta">{{ w.name }}</span>
        }
      </header>

      @if (sinAlmacen()) {
        <div class="ub-note ub-note-bad" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i><span>Tu ficha no tiene un almacén asignado. Pide que te lo asignen en <b>Administración › Personas</b>.</span></div>
      } @else if (enExcel() && almacen()) {
        <button pButton type="button" class="p-button-sm p-button-text ub-volver" (click)="verExcel(false)"><span class="p-button-icon pi pi-arrow-left" aria-hidden="true"></span><span class="p-button-label">Ubicar productos</span></button>
        <app-ubicaciones-asignacion-excel [warehouse]="almacen()!" (cambio)="cargarLista()" />
      } @else {
        <!--
          [UB.RF.21] LA BARRA DE TRABAJO, pegada arriba: qué se tiene en la mano, a qué lado va, EL
          campo, la pregunta que bloquea y la confirmación. Las cinco piezas que se usan mientras se
          escanea, juntas y sin scroll.

          Medido en prod el 2026-11-28, celular de 390×844 con el TECLADO ARRIBA (quedan 358 px de
          alto útil): al guardar, la confirmación «… en tienda TA021 · Deshacer» caía 136 px POR
          DEBAJO del pliegue y el lugar nuevo de la ficha 541 px. O sea que la pantalla no cambiaba
          y había que bajar para saber si se había guardado. Peor con el panel que BLOQUEA: «BZ999
          no existe · Crear» caía 116 px abajo, invisible, y el trabajo se detenía sin decir por qué.
        -->
        <div class="ub-trabajo">
          @if (enLaMano(); as mano) {
            <p class="ub-mano">
              <!-- Con espacios de verdad en el texto: un lector de pantalla no lee «En la manoAVILA». -->
              <span class="ub-mano-et">{{ mano.etiqueta + ' ' }}</span>
              <span class="ub-mano-que" [class.mono]="mano.esCodigo">{{ mano.que + ' ' }}</span>
              @if (mano.cuantos) { <span class="ub-sub">{{ mano.cuantos }} ya</span> }
              <button type="button" class="ub-link ub-tap ub-mano-x" (click)="soltarLoDeLaMano()">{{ mano.aqui ? 'Terminar' : 'Soltar' }}</button>
            </p>
          }

          <!--
            [UB.RF.31] Aqui vivia el selector «todo tienda / todo bodega». Lo QUITO: la etiqueta ya lo
            dice. El codigo de una ubicacion empieza por su zona (T tienda, B bodega), asi que
            «papelParaUbicacion» lo sabe sin preguntarle a nadie — y preguntarlo ademas BLOQUEABA:
            con «todo tienda» fijo, escanear un codigo de bodega se rechazaba. *Edgar, 2026-11-30:
            «tampoco debemos preguntar si es todo bodega o todo tienda, ya que la misma etiqueta nos
            dice si es bodega o tienda».* Gana un renglon de los pocos que deja el teclado abierto.
          -->

          <!--
            [UB.RF.23] EL campo es el de escaneo compartido: pistola, CÁMARA y tecleado, el mismo de
            Caducidades, Levantamiento y Revisión de caducidad. Antes era un «input» pelado, así que
            en un teléfono SIN lector había que teclear a mano la clave del producto y el código de
            la ubicación — unos 10 caracteres por producto, en la pantalla cuyo trabajo es recorrer
            miles. Y no toda pistola manda Enter: este campo dispara solo cuando entra una ráfaga o
            un código de barras completo, así que el lector del teléfono funciona sin configurarlo.
          -->
          <div class="ub-campo" role="search">
            <span class="ub-l ub-l-campo" id="ub-l-campo">{{ rotuloCampo() }}@if (ocupado()) {<span class="ub-sub ub-guardando"> · guardando…</span>}</span>
            <!--
              ⛔ A este campo NO se le pasa «ocupado»: el componente de escaneo se niega a disparar
              mientras lo esté, y acá lo leído entra a una FILA («cola») que se procesa en orden. Esa
              fila es lo que hace que una ráfaga de pistola no pierda lecturas mientras se guarda la
              anterior; pasarle «ocupado» las tiraría en silencio, que es justo lo contrario de lo
              que esta pantalla necesita. El estado de guardado se dice arriba, en el rótulo.
            -->
            <app-product-scan-field
              [valor]="entrada()" (valorChange)="onEntrada($event)" (buscar)="leer($event)"
              [etiqueta]="rotuloCampo()" [placeholder]="placeholderCampo()"
              [refocoTick]="foco()" [conPie]="false" describedBy="ub-ayuda" [mono]="true"
              (sinCamara)="avisoCamara($event)"
              (falloCamara)="registrarFalloCamara($event)" />
            <!--
              En celular, con algo en la mano, la ayuda larga se vuelve invisible PERO NO se quita del
              árbol de accesibilidad («.ub-ayuda-off» la esconde con clip, no con display:none): es la
              descripción del campo y un lector de pantalla la sigue leyendo.
            -->
            <p id="ub-ayuda" class="ub-sub" [class.ub-ayuda-off]="!!enLaMano()">{{ ayudaCampo() }}</p>
          </div>

          @if (porCrear(); as c) {
            <div class="ub-accion" role="group" aria-label="Ubicación que no existe">
              <span><b class="mono">{{ c.code }}</b> no existe en {{ almacen()?.name }}.</span>
              <span class="ub-btns">
                <button pButton type="button" class="p-button-sm ub-tap" [loading]="ocupado()" (click)="crear(c)"><span class="p-button-label">{{ c.luego === 'asignar' ? 'Crear ' + c.code + ' y asignar' : 'Crear ' + c.code }}</span></button>
                <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" (click)="cancelarAccion()"><span class="p-button-label">Cancelar</span></button>
              </span>
            </div>
          }
          @if (elegir(); as e) {
            <div class="ub-accion" role="group" [attr.aria-label]="'¿' + e.detalle.product.nombre + ' va en ' + opcionesTexto(e.opciones) + '?'">
              <span><b>{{ e.detalle.product.nombre }}</b> en <b class="mono">{{ e.ubic.code }}</b>: ¿va en {{ opcionesTexto(e.opciones) }}?</span>
              <span class="ub-btns">
                @for (p of e.opciones; track p.peldano) {
                  <button pButton type="button" class="p-button-sm p-button-outlined ub-tap" (click)="elegirPresentacion(e.detalle, p.peldano, e.ubic)"><span class="p-button-label">{{ p.rotulo || 'Presentación ' + p.peldano }}</span></button>
                }
                <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" (click)="cancelarAccion()"><span class="p-button-label">Cancelar</span></button>
              </span>
            </div>
          }
          @if (mover(); as m) {
            <div class="ub-accion" role="group" aria-label="Ya tiene ese lugar en otra ubicación">
              <span><b>{{ m.detalle.product.nombre }}</b> · {{ m.asignacion.presentacion_rotulo || 'presentación ' + m.asignacion.presentacion }} ya tiene {{ papelTexto(m.asignacion.papel) }} en <b class="mono">{{ m.asignacion.code }}</b>.</span>
              <span class="ub-btns">
                <button pButton type="button" class="p-button-sm ub-tap" [loading]="ocupado()" (click)="moverA(m.detalle, m.asignacion, m.ubic)"><span class="p-button-label">Moverlo a {{ m.ubic.code }}</span></button>
                <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" (click)="cancelarAccion()"><span class="p-button-label">Dejarlo en {{ m.asignacion.code }}</span></button>
              </span>
            </div>
          }

          <!-- Una sola región viva, siempre presente: lo que pasó con la última lectura. -->
          <p class="ub-msg" [class.ub-ok]="aviso()?.tono === 'ok'" [class.ub-mal]="aviso()?.tono === 'mal'" aria-live="polite">
            @if (aviso(); as a) {
              @if (a.tono === 'ok') { <i class="pi pi-check" aria-hidden="true"></i> } @else if (a.tono === 'mal') { <i class="pi pi-times-circle" aria-hidden="true"></i> }
              <span>{{ a.texto }}</span>
              @if (a.deshacer && puedeGestionar()) { <button type="button" class="ub-link ub-tap" [disabled]="ocupado()" (click)="deshacer(a.deshacer)">Deshacer</button> }
            }
          </p>
        </div>

        @if (aqui(); as u) {
          <section class="ub-aqui" aria-labelledby="ub-h-aqui">
            <div class="ub-aqui-top">
              <span class="ub-aqui-code mono">{{ u.code }}</span>
              <span class="ub-aqui-txt"><b id="ub-h-aqui">Aquí: {{ descripcionUbic(u) }}</b><br>{{ papelDeAqui() }}</span>
              <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" (click)="soltarAqui()"><span class="p-button-label">Terminar aquí</span></button>
            </div>
            <!--
              [UB.RF.42] LO QUE ACABAS DE PONER VA PRIMERO. Estaba al final de la sección, debajo de
              todo lo que la ubicación ya tenía: en un nivel con una decena de productos, el que se
              acababa de escanear caía fuera de la pantalla del teléfono y se leía como que no se
              había guardado. *Edgar, 2026-12-08: «cuando se agrega un producto a asignación aparece
              hasta abajo y debería aparecer hasta arriba para visualizar que se está agregando».*
            -->
            @if (hechosAqui().length) {
              <h3 class="ub-h3 ub-acabas">Acabas de poner ({{ hechosAqui().length }})</h3>
              <ul class="ub-hechos" aria-label="Asignados aquí">
                @for (h of hechosAqui(); track h.id) {
                  <li><span class="ub-hecho-nom">{{ h.nombre }} <span class="mono ub-sub">{{ h.sku }}{{ h.rotulo ? ' · ' + h.rotulo : '' }}</span></span>
                    <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" [attr.aria-label]="'Quitar ' + h.nombre + ' de ' + h.code" [disabled]="ocupado()" (click)="quitarHecho(h)"><span class="p-button-label">Quitar</span></button></li>
                }
              </ul>
            }
            <!--
              [UB.RF.37] Lo que YA está en esta ubicación. Antes la pantalla te dejaba parado acá sin
              decir qué contenía, y el Mapa sí lo sabía: la misma consulta. Se puede quitar desde aquí.
            -->
            @if (cargandoAqui()) {
              <p class="ub-sub" aria-live="polite">Leyendo lo que hay en {{ u.code }}…</p>
            } @else if (enAqui().length) {
              <details class="ub-yahay" open>
                <!-- [UB.VN.7] El rótulo nombra el NIVEL: «aquí» se leía como el anaquel entero. -->
                <summary>{{ rotuloAqui() }}</summary>
                <ul class="ub-hechos" aria-label="Lo que ya está aquí">
                  @for (r of enAqui(); track r.product_id) {
                    <li><span class="ub-hecho-nom">{{ r.nombre }} <span class="mono ub-sub">{{ r.sku }}</span></span>
                      @if (puedeGestionar() && lugarAqui(r); as l) {
                        <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" [attr.aria-label]="'Quitar ' + r.nombre + ' de ' + l.code" [disabled]="ocupado()" (click)="quitarDeAqui(r, l)"><span class="p-button-label">Quitar</span></button>
                      }</li>
                  }
                </ul>
                @if (topeAqui(); as t) {
                  <!-- [UB.VN.7] Si se topa, se dice con palabras: la cifra publicada se puede recorrer. -->
                  <p class="ub-sub">{{ t }}</p>
                }
              </details>
            } @else if (!hechosAqui().length) {
              <p class="ub-sub">{{ u.code }} todavía no tiene productos.</p>
            }
          </section>
        }

        @if (modo() === 'producto') {
          <section class="ub-prod" aria-labelledby="ub-h-prod">
            <button pButton type="button" class="p-button-sm p-button-text ub-volver ub-tap" (click)="volverALista()"><span class="p-button-icon pi pi-arrow-left" aria-hidden="true"></span><span class="p-button-label">{{ tituloLista() }}</span></button>
            @if (cargandoDet()) {
              <div class="ub-skel" aria-busy="true"><span class="sr-only">Leyendo el producto…</span></div>
            } @else if (det(); as d) {
              <span class="ub-sub mono">{{ d.product.sku }}</span>
              <h2 id="ub-h-prod" class="ub-h2">{{ d.product.nombre }}</h2>
              @if (d.presentaciones.length > 1) { <p class="ub-sub">{{ escalera(d) }}</p> }
              @if (d.aviso) { <p class="ub-aviso" role="note">{{ d.aviso }}</p> }
              @if (!d.presentaciones.length) {
                <p class="ub-note ub-note-bad">Este producto no tiene ficha en Kepler de {{ d.warehouse.name }}: no hay presentaciones que ubicar.</p>
              }
              <!-- [UB.RF.13] Un producto va en paquete O en caja: tienda y bodega son del PRODUCTO, y cada lugar dice en qué presentación está. -->
              @if (d.presentaciones.length) {
                <div class="ub-pres" role="group" [attr.aria-label]="'Dónde está ' + d.product.nombre">
                  @for (f of filasDe(d); track f.papel) {
                    <div class="ub-lugar">
                      <span class="ub-lugar-l">{{ f.etiqueta + ' ' }}</span>
                      @for (a of f.asignaciones; track a.id) {
                        @if (edicion()?.id === a.id) {
                          <form class="ub-edit" (ngSubmit)="guardarEdicion(a)">
                            <label class="ub-f"><span class="ub-l">Ubicación</span><input pInputText class="mono" name="code" autocapitalize="characters" [ngModel]="edicion()!.code" (ngModelChange)="setEdicion('code', $event)" maxlength="8" /></label>
                            <label class="ub-f"><span class="ub-l">Mínimo ({{ rotuloDe(a, d) }})</span><input pInputText type="number" inputmode="numeric" min="0" class="mono" name="min" [ngModel]="edicion()!.min" (ngModelChange)="setEdicion('min', $event)" /></label>
                            <label class="ub-f"><span class="ub-l">Máximo ({{ rotuloDe(a, d) }})</span><input pInputText type="number" inputmode="numeric" min="0" class="mono" name="max" [ngModel]="edicion()!.max" (ngModelChange)="setEdicion('max', $event)" /></label>
                            <span class="ub-btns">
                              <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" (click)="edicion.set(null)"><span class="p-button-label">Cancelar</span></button>
                              <button pButton type="submit" class="p-button-sm ub-tap" [loading]="ocupado()"><span class="p-button-label">Guardar</span></button>
                            </span>
                          </form>
                        } @else {
                          <span class="ub-lugar-v"><b class="mono">{{ a.code + ' ' }}</b>@if (d.presentaciones.length > 1) {<span class="ub-rot">{{ rotuloDe(a, d) }}</span>{{ ' ' }}}
                            <span class="ub-sub">{{ minMax(a, d) }}@if (a.estado !== 'activa') { · <b class="ub-bad">{{ a.estado === 'baja' ? 'dada de baja' : 'bloqueada' }}</b> }</span></span>
                          @if (puedeGestionar()) {
                            <span class="ub-btns">
                              @if (quitar() === a.id) {
                                <span class="ub-sub">¿Quitar {{ a.code }}?</span>
                                <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" (click)="quitar.set(null)"><span class="p-button-label">No</span></button>
                                <button pButton type="button" class="p-button-sm p-button-outlined p-button-danger ub-tap" [attr.aria-label]="'Sí, quitar ' + a.code" [loading]="ocupado()" (click)="confirmarQuitar(a)"><span class="p-button-label">Sí, quitar</span></button>
                              } @else {
                                <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" [attr.aria-label]="'Cambiar ' + a.code" (click)="editar(a)"><span class="p-button-label">Cambiar</span></button>
                                <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" [attr.aria-label]="'Quitar ' + a.code" (click)="quitar.set(a.id)"><span class="p-button-label">Quitar</span></button>
                              }
                            </span>
                          }
                        }
                      }
                    </div>
                  }
                  <!--
                    [UB.RF.36] Si no tiene lugar en NINGUN lado, eso si es un pendiente y se dice. Si ya
                    tiene uno, el boton sigue ahi para agregar otro — nunca como reclamo.
                  -->
                  @if (sinNingunLugar(d)) { <p class="ub-sub"><span class="ub-falta">Sin lugar todavía.</span> Escanea la etiqueta de donde va.</p> }
                  <!-- [UB.RF.34] UNA sola accion, sin lado: la etiqueta decide a donde va. -->
                  @if (puedeGestionar()) {
                    <button pButton type="button" class="p-button-sm p-button-outlined ub-tap ub-poner" [attr.aria-label]="(sinNingunLugar(d) ? 'Poner lugar a ' : 'Poner otro lugar a ') + d.product.nombre" (click)="senalar()"><span class="p-button-label">{{ sinNingunLugar(d) ? 'Poner lugar' : 'Poner otro lugar' }}</span></button>
                  }
                </div>
              }
              @if (huerfanas(d).length) {
                <div class="ub-pres" role="group" aria-labelledby="ub-h-huerf">
                  <h3 class="ub-pres-h" id="ub-h-huerf"><span class="ub-bad">Ya no está en Kepler</span><span class="ub-sub">Asignada a una presentación que Kepler ya no tiene aquí. Quítala y, si hace falta, ubica la vigente.</span></h3>
                  @for (a of huerfanas(d); track a.id) {
                    <div class="ub-lugar">
                      <span class="ub-lugar-l">{{ papelTexto(a.papel) }}</span>
                      <span class="ub-lugar-v"><b class="mono">{{ a.code }}</b><span class="ub-sub">se guardó como {{ a.presentacion_rotulo || 'presentación ' + a.presentacion }}</span></span>
                      @if (puedeGestionar()) {
                        <span class="ub-btns">
                          @if (quitar() === a.id) {
                            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" (click)="quitar.set(null)"><span class="p-button-label">No</span></button>
                            <button pButton type="button" class="p-button-sm p-button-outlined p-button-danger ub-tap" [attr.aria-label]="'Sí, quitar ' + a.code" [loading]="ocupado()" (click)="confirmarQuitar(a)"><span class="p-button-label">Sí, quitar</span></button>
                          } @else {
                            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" [attr.aria-label]="'Quitar ' + a.code" (click)="quitar.set(a.id)"><span class="p-button-label">Quitar</span></button>
                          }
                        </span>
                      }
                    </div>
                  }
                </div>
              }
            } @else if (errDet(); as e) {
              <p class="ub-note ub-note-bad" role="alert">{{ e }}</p>
            }
          </section>
        } @else {
          <app-load-state [loading]="!lista() && !err()" [error]="err()" errorTitle="No se pudo cargar la lista" [isEmpty]="false" (retry)="reintentar()">
            @if (lista(); as l) {
              @if (!l.ficha_kepler) {
                <div class="ub-note" role="note"><i class="pi pi-info-circle" aria-hidden="true"></i><span>{{ l.warehouse?.name }} no tiene fichas de Kepler (es sólo Wincaja o una ruta): no hay productos que ubicar aquí.</span></div>
              } @else {
                @if (l.ubicaciones_bodega === 0 && puedeGestionar()) {
                  <div class="ub-note" role="note"><i class="pi pi-info-circle" aria-hidden="true"></i><span>{{ l.warehouse?.name }} todavía no tiene ubicaciones de bodega. Escanea o escribe una (empiezan con B, como BA053) y se crea al asignarla.</span></div>
                }
                <section class="ub-lista" aria-labelledby="ub-h-lista">
                  <h2 id="ub-h-lista" class="ub-h2">{{ tituloLista() }}</h2>
                  <!-- La respuesta primero, con rótulos que dicen lo que cuentan: tienda Y bodega (antes, «0 % ya ubicado»). -->
                  <app-metric-strip [items]="kpis()" density="compact" ariaLabel="Avance de la ubicación" />
                  <p class="ub-avance">{{ avance(l) }}</p>
                  <!--
                    [UB.RF.31] Llegando del mapa con ?rack=, TODAS las cifras de arriba son del rack y la
                    linea decia «de Padre Hidalgo». Medido el 2026-11-30: sin rack el universo es 9,069 y
                    con rack=TA01 es 37, con la misma frase. El recorte ahora se ve y se suelta de un toque.
                  -->
                  @if (rack(); as rk) {
                    <p class="ub-recorte" role="note">Viendo sólo el rack <b class="mono">{{ rk }}</b>: las cifras de arriba son de ese rack, no de la sucursal.
                      <button pButton type="button" class="p-button-sm p-button-text ub-tap" (click)="quitarRack()"><span class="p-button-label">Ver toda la sucursal</span></button></p>
                  }
                  <!-- [UB.RF.19] Lo que se acaba de ubicar queda A LA VISTA. Al guardar, el producto sale
                       de la lista (el filtro de entrada es «Por ubicar» y ya dejó de estarlo) y la unica
                       senal era un aviso que se va: se leia como que no se habia guardado. -->
                  @if (!aqui() && hechos().length) {
                    <section class="ub-recien" aria-labelledby="ub-h-recien">
                      <h3 id="ub-h-recien" class="ub-h3">Acabas de ubicar ({{ hechos().length }})</h3>
                      <ul class="ub-hechos">
                        @for (h of hechos(); track h.id) {
                          <li>
                            <span class="ub-hecho-nom">{{ h.nombre }} <span class="mono ub-sub">{{ h.sku }}{{ h.rotulo ? ' · ' + h.rotulo : '' }}</span></span>
                            <b class="mono">{{ h.code }}</b>
                            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary ub-tap" [attr.aria-label]="'Quitar ' + h.nombre + ' de ' + h.code" [disabled]="ocupado()" (click)="quitarHecho(h)"><span class="p-button-label">Quitar</span></button>
                          </li>
                        }
                      </ul>
                    </section>
                  }

                  <app-segmented [options]="filtros()" [value]="filtro()" (valueChange)="pickFiltro($any($event))" ariaLabel="Qué productos ver" />
                  <ul class="ub-cards">
                    @for (r of filas(); track r.product_id) {
                      <li>
                        <button type="button" class="ub-card" (click)="abrir(r)">
                          <span class="ub-card-nom">{{ r.nombre + ' ' }}</span>
                          <span class="ub-card-sku mono">{{ r.sku + ' ' }}</span>
                          <span class="ub-card-lugares">
                            <!-- Con espacios y « · » de verdad en el texto: un lector de pantalla no lee «TA011Bodega». -->
                            @for (x of lugaresDe(r); track x.etiqueta; let ultimo = $last) {
                              <span class="ub-card-lugar">{{ x.etiqueta + ' ' }}<b class="mono">{{ x.valor }}</b>{{ ultimo ? '' : ' · ' }}</span>
                            }
                            @if (!lugaresDe(r).length) { <span class="ub-falta">sin lugar</span> }
                          </span>
                        </button>
                      </li>
                    } @empty {
                      <li class="ub-empty"><span>{{ vacioTexto(l) }}</span>@if (q() || filtro() !== 'sin_ubicacion') { <button type="button" class="ub-link ub-tap" (click)="limpiar()">Ver los que faltan por ubicar</button> }</li>
                    }
                  </ul>
                  @if (filas().length && filas().length < l.total) {
                    <button pButton type="button" class="p-button-sm p-button-outlined ub-mas ub-tap" [loading]="cargandoMas()" (click)="verMas()"><span class="p-button-label">Ver más · van {{ fmt(filas().length) }} de {{ fmt(l.total) }}</span></button>
                  } @else if (filas().length) {
                    <p class="ub-sub ub-fin">Son todos: {{ fmt(l.total) }}.</p>
                  }
                </section>
              }
            }
          </app-load-state>
        }

        @if (puedeGestionar() && almacen()) {
          <nav class="ub-mas-nav" aria-label="Más formas de ubicar">
            <span class="ub-sub">Más:</span>
            <button type="button" class="ub-link ub-tap" (click)="verExcel(true)">Ubicar muchos desde Excel</button>
            <button type="button" class="ub-link ub-tap" (click)="irAlMapa()">Mapa de ubicaciones</button>
          </nav>
        }
      }
    </div>
  `,
  styles: [`
    :host { display:block; container-type:inline-size; }
    /*
      Angosta (celular, o el panel con el menú abierto): los botones de un lugar bajan a su renglón.
      [UB.RF.43] El umbral era 26rem = 416 px y dejaba fuera a los teléfonos grandes: un iPhone Plus
      o Pro Max mide 430 px de ancho y los Android grandes 412–428, así que en ellos NADA de este
      bloque se encendía — los botones de cada lugar se quedaban con «margin-left:auto», pegados al
      borde derecho y despegados del dato que mandan, y la ayuda larga seguía comiendo el alto que
      deja el teclado. 30rem = 480 px cubre todo teléfono en vertical y no alcanza a una tableta.
    */
    @container (max-width: 30rem) {
      .ub-lugar .ub-btns, .ub-poner { margin-left:0; flex-basis:100%; }
      /*
        [UB.RF.21] Con el teclado arriba quedan ~358 px de alto útil (medido en prod el 2026-11-28,
        celular de 390×844). La barra de trabajo tiene que caber en menos de la mitad para que debajo
        se vea trabajo, así que acá se aprieta: el rótulo y la confirmación a UN renglón, y la ayuda
        larga invisible mientras hay algo en la mano.
      */
      .ub-trabajo .ub-l-campo { font-size:var(--fs-sm); font-weight:700; text-transform:uppercase; letter-spacing:.04em;
        color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      /* Invisible, NO quitada: sigue siendo la descripción del campo («aria-describedby»). */
      .ub-trabajo .ub-ayuda-off { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); border:0; }
      .ub-trabajo .ub-msg { font-size:var(--fs-sm); flex-wrap:nowrap; }
      .ub-trabajo .ub-msg > span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .ub-trabajo .ub-msg .ub-link { flex:none; margin-left:auto; }
      .ub-head { margin-bottom:.4rem; }
      .ub-head-text h1 { font-size:var(--fs-h3); }
    }
    /*
      [UB.RF.21] LA BARRA DE TRABAJO. Va pegada arriba del panel que scrollea en todos los anchos:
      lo que se tiene en la mano, a qué lado va, el campo, la pregunta que bloquea y la confirmación.
      Los márgenes negativos la hacen llegar de borde a borde («.surf-page» mete 1rem de cada lado).
    */
    .ub-trabajo { position:sticky; top:0; z-index:20; background:var(--layout-bg);
      margin:0 -1.5rem .5rem; padding:.35rem 1.5rem .5rem; box-shadow:0 6px 10px -10px rgb(0 0 0 / .45); }
    /* [UB.RF.43] Los márgenes espejan el padding de «.surf-page», que cambia en 48rem: con -1rem
       fijo, en escritorio la barra se quedaba .5rem corta de cada lado y el contenido pasaba por
       fuera de ella al desplazarse. */
    @media (max-width: 48rem) { .ub-trabajo { margin:0 -1rem .5rem; padding:.35rem 1rem .5rem; } }
    .ub-trabajo .ub-campo { margin-bottom:0; }
    .ub-trabajo .ub-msg { margin:.3rem 0 0; }
    .ub-trabajo .ub-accion { margin:.4rem 0 0; }
    /* Lo que se tiene en la mano, en UN renglón: el producto abierto o la ubicación de trabajo. */
    .ub-mano { display:flex; align-items:center; gap:.4rem; margin:0 0 .3rem; font-size:var(--fs-sm); min-width:0; }
    .ub-mano-et { flex:none; font-size:.6875rem; font-weight:700; letter-spacing:.04em; text-transform:uppercase;
      padding:.1rem .4rem; border:1px solid var(--border-color); border-radius:var(--r-sm); color:var(--text-muted); }
    .ub-mano-que { flex:1 1 auto; min-width:0; font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .ub-mano-x { flex:none; margin-left:auto; }
    .ub-head { display:flex; justify-content:space-between; align-items:flex-end; gap:.5rem 1rem; flex-wrap:wrap; margin-bottom:.75rem; }
    .ub-head-text { display:flex; flex-wrap:wrap; align-items:baseline; gap:.35rem .75rem; min-width:0; }
    .ub-head-text h1 { margin:0; font-size:var(--fs-h2); font-weight:700; letter-spacing:-.01em; }
    .ub-meta { font-size:var(--fs-sm); color:var(--text-muted); }
    .ub-f { display:flex; flex-direction:column; gap:.2rem; }
    .ub-l { font-size:var(--fs-sm); font-weight:600; color:var(--text-main); }
    :host ::ng-deep .ub-alm .p-select { min-width:12rem; }
    /* El campo: lo primero y lo más grande de la pantalla. */
    .ub-campo { display:flex; flex-direction:column; gap:.3rem; margin-bottom:.5rem; }
    .ub-l-campo { font-size:var(--fs-body); }
    /* [UB.RF.23] El renglón del campo lo dibuja «app-product-scan-field»: input + limpiar + cámara +
       buscar. El monoespaciado se le PIDE con [mono], no se le impone con ::ng-deep: sobre un
       componente nuestro eso es un token mal hecho (DESIGN §S), y el estilo de ese campo lo
       decide ese campo. */
    .ub-campo app-product-scan-field { display:block; }
    .ub-guardando { font-weight:600; }
    .ub-sub { font-size:var(--fs-sm); color:var(--text-muted); margin:0; }
    .ub-tap { min-height:2.75rem; }
    @media (pointer: fine) { .ub-tap { min-height:2.25rem; } }
    .ub-aqui { border:2px solid var(--text-main); border-radius:var(--r-md); background:var(--card-bg); padding:.6rem .75rem; margin-bottom:.5rem; }
    .ub-aqui-top { display:flex; align-items:center; gap:.5rem .9rem; flex-wrap:wrap; }
    /* [UB.RF.37] Lo que ya está en la ubicación: se agrupa con espacio y un filete, sin caja nueva. */
    .ub-yahay { margin:.45rem 0 0; padding:.4rem 0 0; border-top:1px solid var(--border-color); }
    .ub-yahay > summary { font-size:var(--fs-sm); font-weight:700; cursor:pointer; min-height:2.25rem; display:flex; align-items:center; }
    .ub-aqui-code { font-size:2rem; font-weight:800; line-height:1; }
    .ub-aqui-txt { flex:1 1 12rem; font-size:var(--fs-sm); color:var(--text-muted); line-height:1.4; }
    .ub-aqui-txt b { color:var(--text-main); }
    /* [UB.RF.42] El rótulo de lo recién puesto, arriba de todo lo que la ubicación ya tenía. */
    .ub-acabas { margin:.5rem 0 0; }
    .ub-acabas + .ub-hechos li:first-child { border-top:0; }
    .ub-hechos { list-style:none; margin:.5rem 0 0; padding:0; }
    .ub-hechos li { display:flex; justify-content:space-between; align-items:center; gap:.5rem; padding:.3rem 0; border-top:1px solid var(--border-color); }
    .ub-hecho-nom { font-size:var(--fs-sm); font-weight:600; min-width:0; overflow-wrap:anywhere; }
    .ub-accion { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem 1rem; padding:.6rem .75rem; margin-bottom:.5rem; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); font-size:var(--fs-body); }
    .ub-btns { display:inline-flex; flex-wrap:wrap; align-items:center; gap:.35rem; }
    /* La región viva tiene su alto reservado: un aviso no empuja la lista (CLS). */
    .ub-msg { min-height:1.75rem; margin:0 0 .5rem; display:flex; flex-wrap:wrap; align-items:center; gap:.4rem; font-size:var(--fs-body); font-weight:600; color:var(--text-main); }
    .ub-ok { color:var(--ok-soft-fg); }
    .ub-mal { color:var(--bad-fg); }
    .ub-link { background:none; border:0; padding:0 .25rem; color:var(--action); cursor:pointer; font:inherit; font-weight:600; text-decoration:underline; }
    .ub-link:focus-visible, .ub-card:focus-visible { outline:2px solid var(--action); outline-offset:2px; }
    .ub-note { display:flex; gap:.5rem; align-items:flex-start; padding:.6rem .8rem; margin:0 0 .6rem; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); font-size:var(--fs-sm); }
    .ub-note-bad { border-left:3px solid var(--bad-fg); }
    .ub-h2 { margin:0; font-size:var(--fs-h3); font-weight:700; }
    /* [UB.RF.19] La bandeja de lo recien ubicado: se agrupa con espacio y un borde de 1px, sin caja nueva. */
    .ub-recien { margin:.6rem 0; padding:.5rem .7rem; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); }
    .ub-h3 { margin:0; font-size:var(--fs-sm); font-weight:700; }
    .ub-recien .ub-hechos li:first-child { border-top:0; }
    /* [UB.RF.31] El recorte por rack se VE: es lo que explica por que las cifras de arriba son chicas. */
    .ub-recorte { margin:.1rem 0 .4rem; font-size:var(--fs-xs); color:var(--warn-soft-fg); background:var(--warn-soft-bg);
      border:1px solid var(--warn-border); border-radius:var(--r-sm); padding:.35rem .5rem; display:flex; flex-wrap:wrap; align-items:center; gap:.25rem .5rem; }
    .ub-avance { margin:.15rem 0 .5rem; font-size:var(--fs-sm); color:var(--text-main); }
    .ub-cards { list-style:none; margin:.6rem 0 0; padding:0; display:grid; grid-template-columns:repeat(auto-fill, minmax(min(100%, 20rem), 1fr)); gap:.5rem; }
    .ub-card { width:100%; min-height:3.5rem; display:flex; flex-direction:column; align-items:flex-start; gap:.15rem; text-align:left; padding:.6rem .75rem; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); color:var(--text-main); font:inherit; cursor:pointer; }
    .ub-card:hover { background:var(--hover-bg); }
    .ub-card-nom { font-size:var(--fs-body); font-weight:600; overflow-wrap:anywhere; }
    .ub-card-sku { font-size:var(--fs-sm); color:var(--text-muted); }
    .ub-card-lugares { display:flex; flex-wrap:wrap; gap:.15rem .9rem; font-size:var(--fs-sm); color:var(--text-muted); }
    .ub-card-lugar b { color:var(--text-main); }
    .ub-falta { font-weight:600; color:var(--warn-soft-fg); }
    .ub-empty { display:flex; flex-direction:column; align-items:flex-start; gap:.4rem; padding:1rem; color:var(--text-muted); font-size:var(--fs-sm); }
    .ub-mas { margin-top:.6rem; }
    .ub-fin { margin-top:.6rem; }
    .ub-volver { margin-bottom:.4rem; }
    .ub-prod { display:flex; flex-direction:column; gap:.4rem; }
    .ub-skel { height:16rem; border-radius:var(--r-md); background:var(--hover-bg); }
    .ub-aviso { margin:0; font-size:var(--fs-sm); padding:.45rem .6rem; border:1px solid var(--warn-border); border-radius:var(--r-sm); background:var(--warn-soft-bg); color:var(--warn-soft-fg); }
    .ub-pres { border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); padding:.6rem .75rem; display:flex; flex-direction:column; gap:.4rem; }
    .ub-pres-h { margin:0; display:flex; flex-wrap:wrap; align-items:baseline; gap:.25rem .6rem; font-size:var(--fs-body); }
    .ub-rot { font-weight:700; font-size:var(--fs-sm); padding:0 .4rem; border:1px solid var(--text-main); border-radius:var(--r-sm); }
    .ub-lugar { display:flex; flex-wrap:wrap; align-items:center; gap:.35rem .75rem; padding:.35rem 0; border-top:1px solid var(--border-color); }
    .ub-lugar-l { min-width:4.5rem; font-size:var(--fs-sm); font-weight:600; color:var(--text-muted); }
    .ub-lugar-v { display:flex; flex-direction:column; min-width:0; font-size:var(--fs-lg); }
    .ub-lugar .ub-btns { margin-left:auto; }
    .ub-poner { margin-left:auto; }
    .ub-edit { display:flex; flex-wrap:wrap; align-items:flex-end; gap:.5rem .6rem; flex:1 1 100%; }
    .ub-edit input { width:7rem; min-height:2.75rem; }
    .ub-bad { color:var(--bad-fg); }
    .ub-mas-nav { display:flex; flex-wrap:wrap; align-items:center; gap:.25rem .75rem; margin-top:1rem; padding-top:.6rem; border-top:1px solid var(--border-color); }
    .mono { font-family:var(--font-mono); font-variant-numeric:tabular-nums; }
    .sr-only { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); border:0; }
    @media (forced-colors: active) { .ub-falta { text-decoration:underline; } .ub-aqui { border-color:CanvasText; } }
  `],
})
export class AlmacenUbicacionesAsignacionComponent implements OnInit {
  private readonly api = inject(AlmacenUbicacionesCatalogoService);
  private readonly auth = inject(AuthService);
  private readonly perms = inject(PermissionsService);
  private readonly uso = inject(UsoService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);
  /**
   * [UB.RF.23] El foco ya no se toma a mano: el campo vive dentro del componente de escaneo, que
   * reenfoca cuando este contador cambia. Es lo que permite la ráfaga — tras cada guardado el foco
   * vuelve solo y el siguiente disparo de la pistola entra sin tocar la pantalla.
   */
  readonly foco = signal(0);
  private readonly q$ = new Subject<string>();
  /** `[UB.RF.24]` Pide la lista de nuevo cuando se para de escanear, no una vez por producto. */
  private readonly refresco$ = new Subject<void>();

  readonly almacenes = signal<Array<{ id: string; code: string; name: string }>>([]);
  readonly warehouseId = signal<string | null>(null);
  readonly sinAlmacen = signal(false);
  readonly entrada = signal('');
  readonly q = signal('');
  /**
   * `[UB.RF.17]` `?rack=TA01` — el rack con el que llegó desde el mapa. Mientras está puesto, la lista
   * muestra sólo lo que ya tiene un lugar vivo en ese rack (el filtro que el backend ya acepta por
   * `[UB.RF.15]`). Es lo que hace que el número del mapa lleve a su lugar de arreglo y no sólo denuncie.
   */
  readonly rack = signal<string | null>(null);
  readonly filtro = signal<ProductLocationFilter>('sin_ubicacion');
  readonly lista = signal<ProductLocationsList | null>(null);
  readonly filas = signal<ProductLocationRow[]>([]);
  readonly cargandoMas = signal(false);
  readonly err = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly modo = signal<'lista' | 'producto'>('lista');
  readonly det = signal<ProductLocationDetail | null>(null);
  readonly cargandoDet = signal(false);
  readonly errDet = signal<string | null>(null);
  /** La presentación leída por su código de barras, o el lugar (tienda/bodega) que la persona señaló con «Poner lugar». */
  /** `[UB.RF.34]` Solo la PRESENTACION: el lado lo decide la etiqueta, no la pantalla. */
  readonly senalada = signal<{ peldano: 1 | 2 | 3 | null } | null>(null);
  readonly aqui = signal<WarehouseLocationRow | null>(null);
  readonly hechos = signal<Hecho[]>([]);
  readonly aviso = signal<Aviso | null>(null);
  readonly porCrear = signal<PorCrear | null>(null);
  readonly elegir = signal<{ detalle: ProductLocationDetail; opciones: ProductPresentation[]; ubic: WarehouseLocationRow } | null>(null);
  readonly mover = signal<{ detalle: ProductLocationDetail; asignacion: ProductAssignment; ubic: WarehouseLocationRow } | null>(null);
  readonly edicion = signal<Edicion | null>(null);
  readonly quitar = signal<string | null>(null);
  readonly ocupado = signal(false);

  private ubicaciones = new Map<string, WarehouseLocationRow>();
  private cola: string[] = [];
  private folioLista = 0;
  private folioDet = 0;
  private folioAlmacen = 0;
  /** El producto se abrió empujando una entrada al historial: «atrás» del celular regresa a la lista. */
  private productoEnHistorial = false;
  /**
   * `[UB.RF.30]` La ubicación que pidió la URL (`?aqui=TA011`) y todavía no se pudo fijar, porque el
   * catálogo del almacén llega después. Se guarda y se aplica cuando llega; si no, el mapa mandaría
   * a «no existe» una ubicación que sí existe, sólo porque el mapa local estaba vacío.
   */
  private aquiPedido: string | null = null;

  private readonly vista = toSignal(this.route.queryParamMap.pipe(map((m) => m.get('vista'))), { initialValue: null });
  readonly puedeGestionar = computed(() => this.perms.isAdmin() || !!this.auth.user()?.permissions?.[Permission.ALMACEN_UBICACIONES_GESTIONAR]);
  readonly enExcel = computed(() => this.vista() === 'excel' && this.puedeGestionar());
  readonly almacen = computed(() => this.almacenes().find((w) => w.id === this.warehouseId()) ?? null);
  readonly almacenOpts = computed(() => this.almacenes().map((w) => ({ label: w.name, value: w.id })));
  readonly hechosAqui = computed(() => this.hechos().filter((h) => h.code === this.aqui()?.code));

  /**
   * `[UB.RF.21]` Lo que se tiene en la mano, en UN renglón arriba del campo: la ubicación de trabajo
   * («Aquí TA021 · 3 ya») o el producto abierto. Con el teclado arriba, ese renglón y la
   * confirmación son lo único que dice en qué se está y qué acaba de pasar.
   */
  readonly enLaMano = computed<EnLaMano | null>(() => {
    const u = this.aqui();
    if (u) return { etiqueta: 'Aquí', que: u.code, esCodigo: true, cuantos: this.hechosAqui().length, aqui: true };
    const d = this.modo() === 'producto' ? this.det() : null;
    if (!d) return null;
    const p = this.senalada()?.peldano ? d.presentaciones.find((x) => x.peldano === this.senalada()!.peldano) : null;
    return { etiqueta: 'En la mano', que: p?.rotulo ? `${d.product.nombre} · ${p.rotulo}` : d.product.nombre, esCodigo: false, cuantos: 0, aqui: false };
  });


  readonly filtros = computed<SegOption[]>(() => {
    const l = this.lista();
    const n = (v: number) => (l?.ficha_kepler ? ` (${fmt(v)})` : '');
    return [
      { label: `Por ubicar${n(l?.sin_ubicacion ?? 0)}`, value: 'sin_ubicacion' },
      // [UB.CR.6] «Ya ubicados», no «Con lugar para surtir»: el filtro del servidor es
      // `(con_surtido OR con_tienda)`, o sea CUALQUIER lugar, y el conteo es su complemento exacto
      // (universo - los que no tienen ninguno). El rotulo viejo decia «para surtir», que es solo bodega,
      // y la MISMA pantalla publica arriba la cifra de bodega con ese mismo rotulo. Medido en prod el
      // 2026-12-10: la pestana pintaba 40 / 2,204 / 1,644 donde el lugar de surtido real era 0 / 447 / 250
      // (01 Padre Hidalgo, 02 La Piedad Abastos, 04 Yurecuaro). En Padre Hidalgo, 40 de 40 estaban en tienda.
      { label: `Ya ubicados${n(Math.max(0, (l?.universo ?? 0) - (l?.sin_ubicacion ?? 0)))}`, value: 'con_ubicacion' },
      { label: 'Todos', value: 'todos' },
    ];
  });

  readonly tituloLista = computed(() => {
    const porVenta = this.lista()?.con_venta != null;
    const base = this.filtro() === 'sin_ubicacion' ? 'Por ubicar' : this.filtro() === 'con_ubicacion' ? 'Ya ubicados' : 'Todos los productos';
    return porVenta ? `${base} · lo más vendido primero` : base;
  });

  /**
   * El rótulo del campo dice lo que va a pasar con lo que se lea. `[UB.RF.21]` Cuando hay algo en la
   * mano el rótulo es CORTO: el renglón de arriba ya dice el producto o la ubicación, y en celular
   * repetirlo costaba dos renglones de los pocos que deja el teclado. El nombre completo no se
   * pierde: vive en la ayuda, que es la descripción del campo y se anuncia igual.
   */
  readonly rotuloCampo = computed(() => {
    const d = this.modo() === 'producto' ? this.det() : null;
    if (this.aqui()) return 'Producto que está aquí';
    if (d && this.puedeGestionar()) {
      const s = this.senalada();
      const p = s?.peldano ? d.presentaciones.find((x) => x.peldano === s.peldano) : null;
      return p ? 'Ubicación · ' + (p.rotulo || 'presentación ' + p.peldano) : 'Ubicación';
    }
    return this.puedeGestionar() ? 'Producto o ubicación' : 'Buscar producto';
  });
  readonly ayudaCampo = computed(() => {
    if (!this.puedeGestionar()) return 'Clave, nombre o código de barras. Para ubicar productos se necesita el permiso de gestionar ubicaciones.';
    const u = this.aqui();
    if (u) return `Escanea cada producto que está en ${u.code}. Otra ubicación cambia el lugar.`;
    const d = this.modo() === 'producto' ? this.det() : null;
    if (d) return `Escanea el cartel de la ubicación de ${d.product.nombre} o escribe su código (BA053 bodega, TA011 tienda) y pulsa Listo.`;
    return 'Escanea o escribe una clave, un nombre o un código de barras para abrir el producto; o una ubicación (BA053) para ubicar ahí varios.';
  });
  /** `[UB.RF.23]` Lo que se espera AHORA, corto: va dentro del campo y se lee de reojo. */
  readonly placeholderCampo = computed(() => {
    if (this.aqui()) return 'Escanea el producto';
    return this.modo() === 'producto' ? 'Escanea la ubicación (BA053, TA011)' : 'Escanea o escribe';
  });
  readonly papelDeAqui = computed(() => {
    const u = this.aqui();
    if (!u) return '';
    const p = papelParaUbicacion(u);
    return 'papel' in p ? `Lo que escanees queda como ${papelLabel(p.papel).toLowerCase()}.` : p.motivo;
  });

  readonly fmt = fmt;

  ngOnInit(): void {
    // Teclear filtra la lista (con pausa); Enter procesa la lectura. Una ubicación no filtra.
    this.q$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((v) => {
      const t = v.trim();
      // [UB.RF.31] Ni con un codigo COMPLETO ni con uno a medias: `TA011` pasa por `ta0`, que si filtra.
      if (clasificarLectura(t).tipo === 'ubicacion' || esPrefijoDeUbicacion(t)) return;
      if (this.modo() === 'producto' || this.aqui()) return;
      if (t === this.q()) return;
      this.q.set(t);
      this.cargarLista();
    });
    // [UB.RF.24] Un solo refresco por ráfaga: 1.5 s sin guardar nada y recién ahí se pide la lista.
    this.refresco$.pipe(debounceTime(1500), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.cargarLista());
    // «Atrás» del celular con un producto abierto: la URL deja de nombrarlo y se vuelve a la lista.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((m) => {
      if (!m.get('producto') && this.modo() === 'producto' && this.productoEnHistorial) {
        this.productoEnHistorial = false;
        this.cerrarProducto();
      }
      // [UB.RF.17] El rack con el que se llegó del mapa. Con rack puesto se mira lo que YA tiene lugar ahí.
      const rack = m.get('rack');
      if (rack !== this.rack()) {
        this.rack.set(rack);
        if (rack) this.filtro.set('con_ubicacion');
        if (this.warehouseId()) this.cargarLista();
      }
      // [UB.RF.30] `?aqui=TA011`: se llega del mapa YA PARADO en esa ubicación, y todo lo que se
      // escanee va ahí. Es el mismo camino que escanear su cartel, así que hereda sus avisos: si no
      // existe ofrece crearla, y si no recibe productos (recepción, merma) lo dice en vez de callar.
      const aqui = m.get('aqui');
      if (aqui && aqui.toUpperCase() !== this.aqui()?.code) {
        this.aquiPedido = aqui.toUpperCase();
        this.aplicarAquiPedido();
      }
    });
    this.cargarAlmacenes();
  }

  // ── Almacén, lista y ubicaciones ────────────────────────────────────────────────────────────

  reintentar(): void {
    if (this.warehouseId()) this.cargarLista();
    else this.cargarAlmacenes();
  }

  private cargarAlmacenes(): void {
    this.err.set(null);
    this.api.list(null).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.almacenes.set(d.alcance.almacenes);
        if (!d.warehouse) { this.sinAlmacen.set(true); return; }
        // [UB.RF.7] el almacén que eligió en Mapa o Contenido, si está en su alcance.
        const id = elegirAlmacen(d.alcance.almacenes, d.warehouse.id) ?? d.warehouse.id;
        this.warehouseId.set(id);
        if (id === d.warehouse.id) { this.ubicaciones = new Map(d.ubicaciones.map((u) => [u.code, u])); this.aplicarAquiPedido(); }
        else this.cargarUbicaciones(id);
        this.cargarLista();
        this.enfocar();
      },
      error: (e: HttpErrorResponse) => this.err.set(mensaje(e, 'No se pudo cargar el almacén.')),
    });
  }

  private cargarUbicaciones(id: string): void {
    const folio = this.folioAlmacen;
    this.api.list(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        if (folio !== this.folioAlmacen) return;
        this.ubicaciones = new Map(r.ubicaciones.map((u) => [u.code, u]));
        this.aplicarAquiPedido();
      },
      error: () => undefined, // sin el mapa, «no existe» lo dice el servidor al asignar
    });
  }

  /**
   * `[UB.RF.30]` Fija la ubicación que pidió la URL, en cuanto hay catálogo con el que resolverla.
   * Se consume una sola vez: si después la persona toca «Terminar aquí», no se le vuelve a imponer.
   */
  private aplicarAquiPedido(): void {
    const code = this.aquiPedido;
    if (!code || !this.warehouseId() || !this.ubicaciones.size) return;
    this.aquiPedido = null;
    void this.leerUbicacion(code);
  }

  pickAlmacen(id: string): void {
    this.warehouseId.set(id);
    guardarAlmacenPreferido(id); // [UB.RF.7]
    this.folioAlmacen++;
    this.folioDet++;
    this.ubicaciones = new Map();
    this.cargarUbicaciones(id);
    this.soltarAqui();
    this.cancelarAccion();
    this.aviso.set(null);
    this.cerrarProducto();
    this.cargarLista();
  }

  cargarLista(): void {
    const w = this.warehouseId();
    if (!w) return;
    const folio = ++this.folioLista;
    this.err.set(null);
    this.api.products(w, { q: this.q(), filtro: this.filtro(), orden: 'venta', limit: PAGINA, offset: 0, rack: this.rack() ?? undefined }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (l) => {
        if (folio !== this.folioLista) return;
        this.lista.set(l);
        this.filas.set(l.filas);
        this.cargadoEn.set(new Date());
      },
      error: (e: HttpErrorResponse) => { if (folio === this.folioLista) this.err.set(mensaje(e, 'No se pudieron cargar los productos.')); },
    });
  }

  /** La página siguiente se AGREGA: el total que se publica se puede recorrer completo (Cruce 1). */
  verMas(): void {
    const w = this.warehouseId();
    if (!w || this.cargandoMas()) return;
    const folio = this.folioLista;
    this.cargandoMas.set(true);
    this.api.products(w, { q: this.q(), filtro: this.filtro(), orden: 'venta', limit: PAGINA, offset: this.filas().length, rack: this.rack() ?? undefined }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (l) => {
        this.cargandoMas.set(false);
        if (folio !== this.folioLista) return;
        const ya = new Set(this.filas().map((f) => f.product_id));
        this.filas.update((f) => [...f, ...l.filas.filter((x) => !ya.has(x.product_id))]);
      },
      error: (e: HttpErrorResponse) => { this.cargandoMas.set(false); this.aviso.set({ tono: 'mal', texto: mensaje(e, 'No se pudieron leer más productos.') }); },
    });
  }

  /** `[UB.RF.17]` Quita el recorte por rack: la URL manda, así que «atrás» también lo deshace. */
  quitarRack(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { rack: null }, queryParamsHandling: 'merge' });
  }

  pickFiltro(f: ProductLocationFilter): void { this.filtro.set(f); this.cargarLista(); }
  /**
   * `[UB.RF.17]` «Ver los que faltan por ubicar» también suelta el rack: con rack puesto y filtro
   * «por ubicar» la lista sale SIEMPRE vacía (un producto sin lugar no puede tener lugar en ese rack),
   * y se leería como «ya está todo ubicado».
   */
  limpiar(): void {
    this.q.set('');
    this.entrada.set('');
    this.filtro.set('sin_ubicacion');
    if (this.rack()) this.quitarRack(); // el subscribe de la URL recarga
    else this.cargarLista();
  }

  /** Las cifras de arriba: cuentan sobre el universo (lo que coincide con la búsqueda), no sobre la página. */
  readonly kpis = computed<MetricStripItem[]>(() => {
    const l = this.lista();
    if (!l?.ficha_kepler) return [];
    // [UB.RF.32] El lugar de bodega lo DICE el servidor. Deducirlo restando dejo de ser cierto cuando
    // «Por ubicar» paso a significar «sin NINGUN lugar»: la resta habria empezado a mentir en silencio.
    const con = l.con_bodega;
    return [
      { label: 'Con lugar para surtir', value: con, sub: 'en bodega' },
      { label: 'Con lugar en tienda', value: l.con_tienda, sub: 'exhibición' },
      l.con_venta == null
        ? { label: 'Se venden aquí', value: 'sin dato', format: 'text' as const, sub: 'sin venta registrada', state: 'no_medido' as const, stateNote:'La sucursal no tiene venta registrada en 30 días: la lista va por nombre.' }
        : { label: 'Se vendieron en 30 días', value: l.con_venta, sub: 'van primero' },
    ];
  });

  /** La línea dice el universo de las cifras: de cuántos productos y por qué orden. */
  avance(l: ProductLocationsList): string {
    const donde = this.rack() ? 'del rack ' + this.rack() : 'de ' + (l.warehouse?.name ?? 'la sucursal');
    const de = this.q() ? 'De ' + fmt(l.universo) + ' productos que coinciden' : 'De ' + fmt(l.universo) + ' productos ' + donde;
    const orden = l.con_venta == null ? 'sin venta registrada aquí: van por nombre' : 'van primero los que más se vendieron en los últimos 30 días';
    return `${de}; ${orden}.`;
  }
  vacioTexto(l: ProductLocationsList): string {
    if (this.q()) return `Ningún producto coincide con «${this.q()}» en ${l.warehouse?.name ?? 'este almacén'}.`;
    return this.filtro() === 'sin_ubicacion' ? 'Todos tienen lugar.' : 'Ninguno todavía.';
  }
  lugaresDe(r: ProductLocationRow): LugarEnPalabras[] { return lugaresEnPalabras(r.lugares ?? []); }

  // ── El campo ────────────────────────────────────────────────────────────────────────────────

  /** [UB.RF.23] Si la cámara no abre (sin HTTPS, sin permiso), el motivo se ve en la barra. */
  avisoCamara(texto: string): void {
    this.aviso.set({ tono: 'mal', texto });
  }

  /**
   * `[UB.VN.12]` Deja constancia de que la cámara no abrió, con el nombre del fallo.
   *
   * ⛔ Lo que esto cierra: el 2026-12-07 el PM reportó que «en algunos equipos no deja acceder a la
   * cámara y no se puede asignar», y **no había forma de saber en cuáles ni por qué**: el `catch`
   * del lector tiraba el error y pintaba el mismo texto para permiso negado, teléfono sin cámara
   * y cámara ocupada por otra app. Sin este renglón, la próxima vez volvemos a empezar de cero.
   */
  registrarFalloCamara(f: { motivo: string; seguro: boolean | null }): void {
    this.uso.reportarIncidente('camara_no_abrio', {
      motivo: f.motivo, contexto_seguro: f.seguro, pantalla: 'ubicaciones_asignacion',
      warehouse_id: this.warehouseId(),
    });
  }

  onEntrada(v: string): void {
    this.entrada.set(v);
    this.q$.next(v);
  }

  enfocar(): void {
    this.foco.update((n) => n + 1);
  }

  /**
   * Enter (lector o teclado): una ubicación o un producto. Lo leído entra a una FILA y el campo se vacía
   * al instante: un lector rápido no pierde lecturas ni las pega a la anterior mientras se guarda.
   */
  leer(leido?: string): void {
    const raw = (leido ?? this.entrada()).trim();
    this.entrada.set('');
    this.enfocar();
    if (!raw) return;
    this.cola.push(raw);
    void this.procesarCola();
  }

  private async procesarCola(): Promise<void> {
    if (this.ocupado()) return;
    const raw = this.cola.shift();
    if (raw === undefined) return;
    this.cancelarAccion();
    const l = clasificarLectura(raw);
    this.ocupado.set(true);
    try {
      if (l.tipo === 'ubicacion') { this.soltarFiltroFantasma(l.code); await this.leerUbicacion(l.code); }
      else if (l.tipo === 'producto') await this.leerProducto(l.texto);
    } finally {
      this.ocupado.set(false);
      this.enfocar();
    }
    void this.procesarCola();
  }

  /**
   * `[UB.RF.31]` Si el filtro de la lista es el principio del codigo que se acaba de leer, era basura
   * de la tecleada y se suelta. Sin esto quedaba puesto para siempre: la lista vacia y las cifras del
   * encabezado calculadas sobre un filtro que nadie escribio a proposito.
   */
  private soltarFiltroFantasma(code: string): void {
    const q = this.q().trim().toUpperCase();
    if (!q || !code.toUpperCase().startsWith(q)) return;
    this.q.set('');
    this.entrada.set('');
    this.cargarLista();
  }

  private async leerUbicacion(code: string): Promise<void> {
    if (!this.puedeGestionar()) { this.aviso.set({ tono: 'info', texto: `${code} es una ubicación. Para ubicar productos se necesita el permiso de gestionar ubicaciones.` }); return; }
    const u = this.ubicaciones.get(code);
    const conProducto = this.modo() === 'producto' && !!this.det() && !this.aqui();
    if (!u) {
      this.porCrear.set({ code, luego: conProducto ? 'asignar' : 'aqui' });
      this.aviso.set(null);
      return;
    }
    if (conProducto) await this.asignarAlAbierto(u);
    else this.fijarAqui(u);
  }

  /**
   * `[UB.RF.33]` **Un callejón sin salida tiene que decir por qué lo es.** Antes, una clave que no
   * aparecía daba «No encontré «00413»», y a partir de ahí la única salida era que alguien midiera la
   * base a mano — pasó tres veces en un día. Ahora, cuando la búsqueda no devuelve nada, se le pregunta
   * a Kepler si la clave existe aquí, y la respuesta dice cuál de los tres casos es.
   *
   * Medido en prod el 2026-11-30: de las ~9,687 claves que Kepler tiene por sucursal, **617 no se
   * pueden ubicar** — 70 están en el catálogo de la Suite pero **borradas** y 547 **no están**. Las 70
   * son promociones con la clave **reciclada**: Kepler reusó `00413` para «2 PROD MOLINA = GRATIS 1
   * SALA DE SOYA» y nuestro catálogo guarda la anterior, dada de baja.
   *
   * ⛔ Esto NO tapa el hueco: el catálogo propio sigue sin seguir las claves de Kepler, y eso se arregla
   * en la fase del catálogo, no aquí. Lo que hace es que deje de parecer un error de quien escanea.
   */
  private async noEncontre(texto: string): Promise<void> {
    const w = this.warehouseId();
    const donde = this.almacen()?.name ?? 'este almacén';
    const noEsta = `No encontré «${texto}» en ${donde}.`;
    // [UB.RF.35] La cola de trabajo VUELVE. Medido en la pantalla viva el 2026-11-30: al teclear una
    // clave que no está, la pausa del buscador ya la había puesto como filtro, y tras el aviso la
    // pantalla quedaba en «De 0 productos que coinciden · Por ubicar (0)» con la lista vacía — se lee
    // como que el almacén no tiene nada. El aviso dice lo que pasó; la lista no tiene por qué irse.
    this.soltarFiltroFantasma(texto);
    if (!w) { this.aviso.set({ tono: 'mal', texto: noEsta }); return; }
    let k: ClaveDeKepler;
    try {
      k = await firstValueFrom(this.api.claveDeKepler(w, texto));
    } catch {
      // Si la consulta de respaldo falla, se dice lo de siempre: nunca se inventa un motivo.
      this.aviso.set({ tono: 'mal', texto: noEsta });
      return;
    }
    if (!k.en_kepler || !k.motivo) { this.aviso.set({ tono: 'mal', texto: noEsta }); return; }
    const quees = k.nombre ? ` («${k.nombre}»)` : '';
    this.aviso.set({
      tono: 'mal',
      texto: `${texto}${quees} SÍ está en Kepler, pero todavía no está en el catálogo de la Suite: no se puede ubicar. Repórtalo a Compras con esta clave.`,
    });
  }

  private async leerProducto(texto: string): Promise<void> {
    // [UB.RF.31] `TA01` es el RACK y `TA011` el nivel: quien escanea el de 4 llegaba a «no encontre»,
    // que manda a buscar el defecto en el producto cuando el problema es la etiqueta.
    if (LOCATION_RACK_RE.test(texto.trim().toUpperCase())) {
      this.aviso.set({ tono: 'info', texto: `${texto.toUpperCase()} es un rack, no una ubicación: escanea la etiqueta del nivel (${texto.toUpperCase()}1, ${texto.toUpperCase()}2…).` });
      return;
    }
    const w = this.warehouseId();
    if (!w) return;
    let lista: ProductLocationsList;
    try {
      lista = await firstValueFrom(this.api.products(w, { q: texto, filtro: 'todos', orden: 'venta', limit: 5, offset: 0 }));
    } catch (e) {
      this.aviso.set({ tono: 'mal', texto: mensaje(e as HttpErrorResponse, 'No se pudo buscar el producto.') });
      return;
    }
    const exacto = lista.filas.filter((f) => f.sku.toUpperCase() === texto.toUpperCase());
    const filas = exacto.length === 1 ? exacto : lista.filas;
    if (!filas.length) { await this.noEncontre(texto); return; }
    if (filas.length > 1) {
      // Varios: la lista los muestra y la persona toca el suyo.
      this.aviso.set({ tono: 'info', texto: `«${texto}» coincide con ${fmt(lista.total)} productos: toca el tuyo o escanea su código de barras.` });
      this.q.set(texto);
      this.filtro.set('todos');
      if (this.modo() === 'producto') this.volverALista();
      this.cargarLista();
      return;
    }
    const detalle = await this.leerDetalle(filas[0].product_id);
    if (!detalle) return;
    if (this.aqui()) { await this.asignarEnAqui(detalle, texto); return; }
    this.abrirDetalle(detalle, texto);
  }

  // ── Producto abierto ────────────────────────────────────────────────────────────────────────

  abrir(r: ProductLocationRow): void {
    void this.leerDetalle(r.product_id).then((d) => { if (d) this.abrirDetalle(d, null); });
  }

  private async leerDetalle(productId: string): Promise<ProductLocationDetail | null> {
    const w = this.warehouseId();
    if (!w) return null;
    const folio = ++this.folioDet;
    this.cargandoDet.set(true);
    this.errDet.set(null);
    try {
      const d = await firstValueFrom(this.api.productDetail(w, productId));
      if (folio !== this.folioDet) return null;
      return d;
    } catch (e) {
      if (folio === this.folioDet) this.aviso.set({ tono: 'mal', texto: mensaje(e as HttpErrorResponse, 'No se pudo leer el producto.') });
      return null;
    } finally {
      if (folio === this.folioDet) this.cargandoDet.set(false);
    }
  }

  /** Abre el producto. Si se leyó su código de barras, esa presentación queda señalada. */
  private abrirDetalle(d: ProductLocationDetail, lectura: string | null): void {
    this.det.set(d);
    this.edicion.set(null);
    this.quitar.set(null);
    const p = lectura ? presentacionDeLectura(d, lectura) : null;
    const porCodigo = p && 'peldano' in p && d.presentaciones.length > 1 && d.presentaciones.some((x) => x.codigos.some((c) => c.toUpperCase() === lectura!.trim().toUpperCase()));
    this.senalada.set(porCodigo ? { peldano: p.peldano } : null);
    if (this.modo() !== 'producto') {
      this.modo.set('producto');
      if (this.route.snapshot.queryParamMap.get('producto') !== d.product.id) {
        this.productoEnHistorial = true;
        void this.router.navigate([], { relativeTo: this.route, queryParams: { producto: d.product.id }, queryParamsHandling: 'merge' });
      }
    }
    // [UB.RF.21] Al abrir un producto la línea de la confirmación queda LIBRE: el renglón «en la
    // mano» ya dice cuál es y el rótulo del campo qué hacer. Repetirlo ahí gastaba el único renglón
    // que, con el teclado arriba, sirve para decir si lo último se guardó.
    this.aviso.set(this.puedeGestionar() ? null : { tono: 'info', texto: `${d.product.nombre}: esto es lo que tiene.` });
    // Lo tecleado para encontrarlo ya cumplió: al volver, la lista es otra vez la de «por ubicar».
    if (this.q()) { this.q.set(''); this.filtro.set('sin_ubicacion'); this.cargarLista(); }
    this.enfocar();
  }

  volverALista(): void {
    if (this.productoEnHistorial) {
      this.productoEnHistorial = false;
      this.location.back();
    } else if (this.route.snapshot.queryParamMap.get('producto')) {
      void this.router.navigate([], { relativeTo: this.route, queryParams: { producto: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
    this.cerrarProducto();
  }

  private cerrarProducto(): void {
    this.folioDet++;
    this.modo.set('lista');
    this.det.set(null);
    this.cargandoDet.set(false);
    this.senalada.set(null);
    this.edicion.set(null);
    this.quitar.set(null);
    this.cancelarAccion();
    this.enfocar();
  }

  soltarLoDeLaMano(): void {
    if (this.aqui()) { this.soltarAqui(); return; }
    this.volverALista();
  }


  /**
   * `[UB.RF.34]` **Un solo «Poner lugar», sin lado.** Antes había uno por renglón —uno de tienda y uno
   * de bodega— y el que se tocaba **no cambiaba nada**: a dónde va el producto lo decide la etiqueta que
   * se escanea (`papelParaUbicacion`), no el botón. Peor que un paso de más: tocar el de tienda y
   * escanear `BA053` mandaba el producto a BODEGA después de haber anunciado «Escanea la ubicación de
   * tienda». *Edgar, 2026-11-30: «ya no debemos preguntarlo, ya que se ubica mediante la etiqueta
   * automáticamente».* Los renglones siguen diciendo cuál falta; la acción es una sola y dice la verdad.
   */
  senalar(): void {
    this.aviso.set({ tono: 'info', texto: 'Escanea la etiqueta del lugar: la T o la B del código decide si es tienda o bodega.' });
    this.enfocar();
  }

  /**
   * `[UB.RF.13]` Los renglones del PRODUCTO: tienda y bodega siempre (si falta, se dice), reserva si tiene.
   * Un producto va en paquete O en caja: el lugar de cualquiera de sus presentaciones cuenta, y el lugar
   * dice en cuál está. Antes cada presentación pedía los suyos y un producto con su PAQ en tienda decía
   * «falta» en la tienda de la CJA.
   */
  filasDe(d: ProductLocationDetail): FilaPapel[] {
    const vivos = new Set(d.presentaciones.map((p) => p.peldano));
    const de = (papel: AssignmentRole) => d.asignaciones.filter((a) => vivos.has(a.presentacion) && a.papel === papel);
    // [UB.RF.36] SÓLO los lugares que tiene. Antes se pintaban Tienda y Bodega siempre, y al que no
    // tenía se le ponía «falta», como si fuera un pendiente: en Yurécuaro eso marcaba 1,553 productos
    // que están donde van. Un producto puede vivir en tienda, en bodega o en los dos.
    const filas: FilaPapel[] = [];
    for (const [papel, etiqueta] of [['exhibicion_tienda', 'Tienda'], ['surtido_fijo', 'Bodega'], ['reserva_preferida', 'Reserva']] as const) {
      const asignaciones = de(papel);
      if (asignaciones.length) filas.push({ papel, etiqueta, asignaciones });
    }
    return filas;
  }

  /** `[UB.RF.36]` No tiene lugar en NINGÚN lado: eso sí es un pendiente, y es lo que cuenta «Por ubicar». */
  sinNingunLugar(d: ProductLocationDetail): boolean {
    return !this.filasDe(d).length;
  }

  /** Asignaciones cuya presentación ya no está en la escalera de Kepler: se ven y se pueden quitar. */
  huerfanas(d: ProductLocationDetail): ProductAssignment[] {
    const vivos = new Set(d.presentaciones.map((p) => p.peldano));
    return d.asignaciones.filter((a) => !vivos.has(a.presentacion));
  }

  // ── Asignar ─────────────────────────────────────────────────────────────────────────────────

  private async asignarAlAbierto(u: WarehouseLocationRow): Promise<void> {
    const d = this.det();
    if (!d) return;
    const papel = papelParaUbicacion(u);
    if (!('papel' in papel)) { this.aviso.set({ tono: 'mal', texto: papel.motivo }); return; }
    if (!d.presentaciones.length) { this.aviso.set({ tono: 'mal', texto: `${d.product.nombre} no tiene ficha en Kepler aquí: no hay presentación que ubicar.` }); return; }
    // [UB.RF.31] Sin guardia de lado: el codigo DICE su lado y papelParaUbicacion ya lo dedujo.
    const pres = presentacionParaLugar(d, this.senalada()?.peldano ?? null);
    if ('opciones' in pres) { this.elegir.set({ detalle: d, opciones: pres.opciones, ubic: u }); return; }
    await this.asignar(d, pres.peldano, papel.papel, u);
  }

  private async asignarEnAqui(d: ProductLocationDetail, lectura: string): Promise<void> {
    const u = this.aqui()!;
    const papel = papelParaUbicacion(u);
    if (!('papel' in papel)) { this.aviso.set({ tono: 'mal', texto: papel.motivo }); return; }
    if (!d.presentaciones.length) { this.aviso.set({ tono: 'mal', texto: `${d.product.nombre} no tiene ficha en Kepler aquí: no hay presentación que ubicar.` }); return; }
    const pres = presentacionDeLectura(d, lectura);
    if ('opciones' in pres) { this.elegir.set({ detalle: d, opciones: pres.opciones, ubic: u }); return; }
    await this.asignar(d, pres.peldano, papel.papel, u);
  }

  elegirPresentacion(d: ProductLocationDetail, peldano: 1 | 2 | 3, u: WarehouseLocationRow): void {
    const papel = papelParaUbicacion(u);
    this.elegir.set(null);
    if (!('papel' in papel)) return;
    this.ocupado.set(true);
    void this.asignar(d, peldano, papel.papel, u).finally(() => { this.ocupado.set(false); this.enfocar(); });
  }

  private async asignar(d: ProductLocationDetail, peldano: 1 | 2 | 3, papel: AssignmentRole, u: WarehouseLocationRow): Promise<void> {
    const rotulo = d.presentaciones.find((p) => p.peldano === peldano)?.rotulo ?? null;
    const que = `${d.product.nombre} · ${rotulo ?? 'presentación ' + peldano}`;
    if (d.asignaciones.some((a) => a.presentacion === peldano && a.papel === papel && a.code === u.code)) {
      // [UB.RF.21] El hecho NUEVO va primero y el producto al final: en celular el renglón se recorta
      // por la derecha, y lo que no puede perderse es el lugar, no el nombre (que está en «en la mano»).
      this.aviso.set({ tono: 'ok', texto: `Ya estaba en ${u.code} · ${que}` });
      return;
    }
    // Lugar fijo y reserva son uno por presentación: si ya tiene otro, se ofrece moverlo (no se duplica).
    const otra = papel !== 'exhibicion_tienda' ? d.asignaciones.find((a) => a.presentacion === peldano && a.papel === papel) : undefined;
    if (otra) { this.mover.set({ detalle: d, asignacion: otra, ubic: u }); return; }
    try {
      const a = await firstValueFrom(this.api.createAssignment({ warehouse_id: d.warehouse.id, product_id: d.product.id, presentacion: peldano, papel, bin_code: u.code }));
      this.senalada.set(null);
      // [UB.RF.19] TODO lo que se ubica entra a la bandeja, no sólo lo que se ubicó estando parado en
      // esa ubicación. Si no, al guardar el producto desaparecía de la lista (el filtro de entrada es
      // «Por ubicar» y ya dejó de estarlo) y la única señal era un aviso que se va: se leía como que no
      // se había guardado. Medido el 2026-11-25: dos productos guardados a las 13:54 y 13:55, y a las
      // 13:56 un intento de dar de alta la ubicación donde acababan de quedar.
      this.hechos.update((l) => [{ id: a.id, code: u.code, sku: d.product.sku, nombre: d.product.nombre, rotulo }, ...l.filter((x) => x.id !== a.id)]);
      this.aviso.set({ tono: 'ok', texto: `Guardado en ${lugarTexto(papel)} ${u.code} · ${que}`, deshacer: { tipo: 'quitar', id: a.id } });
      this.trasGuardar(d.product.id);
    } catch (e) {
      this.rechazo('asignar', e, { code: u.code, papel, presentacion: peldano });
    }
  }

  async moverA(d: ProductLocationDetail, a: ProductAssignment, u: WarehouseLocationRow): Promise<void> {
    this.ocupado.set(true);
    try {
      const r = await firstValueFrom(this.api.updateAssignment(a.id, { bin_code: u.code }));
      this.mover.set(null);
      this.hechos.update((l) => [{ id: r.id, code: u.code, sku: d.product.sku, nombre: d.product.nombre, rotulo: a.presentacion_rotulo }, ...l.filter((x) => x.id !== r.id)]); // [UB.RF.19]
      this.aviso.set({ tono: 'ok', texto: `Movido a ${u.code} · ${d.product.nombre} (estaba en ${a.code})`, deshacer: { tipo: 'volver', id: r.id, code: a.code } });
      this.trasGuardar(d.product.id);
    } catch (e) {
      this.rechazo('mover', e, { code: u.code, papel: a.papel, presentacion: a.presentacion });
    } finally {
      this.ocupado.set(false);
      this.enfocar();
    }
  }

  /** Crea la ubicación que no existía y sigue con lo que se iba a hacer (asignar o fijar «Aquí»). */
  async crear(c: PorCrear): Promise<void> {
    const w = this.warehouseId();
    const p = parseLocationCode(c.code);
    if (!w || !p.ok) return;
    this.ocupado.set(true);
    try {
      const u = await firstValueFrom(this.api.create({ warehouse_id: w, code: c.code, tipo: tipoPorDefecto(p.parts.zona) }));
      this.ubicaciones.set(u.code, u);
      this.porCrear.set(null);
      if (c.luego === 'asignar' && this.det()) {
        this.aviso.set({ tono: 'ok', texto: `${u.code} quedó creada.` });
        await this.asignarAlAbierto(u);
      } else {
        this.fijarAqui(u);
        this.aviso.set({ tono: 'ok', texto: `${u.code} quedó creada. Escanea los productos que están ahí.` });
      }
      this.cargarLista();
    } catch (e) {
      this.rechazo('crear_ubicacion', e, { code: c.code });
    } finally {
      this.ocupado.set(false);
      this.enfocar();
    }
  }

  /**
   * `[UB.RF.37]` **Lo que YA está en la ubicación abierta.** Escanear `TA011` te dejaba parado ahí listo
   * para escanear productos, pero sin decir qué contenía — y el Mapa sí lo sabía, con la misma consulta.
   * *Edgar, 2026-11-30: «cuando busco en asignación algún rack (TA011) no aparecen los productos que
   * están en el mismo».* Quien abre una ubicación casi siempre quiere ver su contenido antes de tocarlo:
   * para comprobar, para corregir, o para quitar algo que ya no está.
   *
   * `[UB.VN.7]` Se pide **por nivel**, filtrado en el servidor. Antes se pedía el rack entero cortado
   * en 50 y se afinaba al nivel en el navegador: cortar primero y filtrar después pierde justo lo que
   * se busca. Medido en prod el 2026-12-07: 22 de 115 racks pasan de 50 productos (el mayor, 97) y
   * 121 niveles cuelgan de ellos, así que un nivel podía verse vacío siendo falso.
   */
  readonly enAqui = signal<ProductLocationRow[]>([]);
  readonly cargandoAqui = signal(false);
  /** De cuántos es la lista del nivel abierto, según el servidor. */
  readonly totalAqui = signal(0);
  /** `null` = no se topó; si no, «Se muestran 50 de 97». */
  readonly topeAqui = signal<string | null>(null);
  private folioAqui = 0;

  /** `[UB.VN.7]` «Los 28 de BA051»: «Aquí» era ambiguo entre el nivel y el anaquel; ahora lo nombra. */
  readonly rotuloAqui = computed(() => rotuloDeContenido(this.aqui()?.code ?? '', this.totalAqui()));

  private cargarLoQueHayAqui(code: string): void {
    const w = this.warehouseId();
    const bin = codigoDeNivel(code);
    const folio = ++this.folioAqui;
    this.enAqui.set([]);
    this.totalAqui.set(0);
    this.topeAqui.set(null);
    if (!w || !bin) return;
    this.cargandoAqui.set(true);
    this.api.products(w, { ...pedidoDeNivel(bin), limit: TOPE_CONTENIDO })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (l) => {
          if (folio !== this.folioAqui) return;
          this.cargandoAqui.set(false);
          const c = leerContenidoDeNivel(bin, l);
          this.enAqui.set(c.filas);
          this.totalAqui.set(c.total);
          this.topeAqui.set(c.tope);
        },
        // Sin esto la pantalla sigue sirviendo para escanear: el contenido es ayuda, no el trabajo.
        error: () => { if (folio === this.folioAqui) this.cargandoAqui.set(false); },
      });
  }

  /** `[UB.RF.37]` El lugar de ESTE producto en la ubicación abierta, para poder quitarlo desde acá. */
  lugarAqui(r: ProductLocationRow): { id: string; code: string } | null {
    const code = this.aqui()?.code?.toUpperCase();
    const l = code ? (r.lugares ?? []).find((x) => x.code.toUpperCase() === code) : null;
    return l ? { id: l.id, code: l.code } : null;
  }

  private fijarAqui(u: WarehouseLocationRow): void {
    const p = papelParaUbicacion(u);
    if (!('papel' in p)) { this.aviso.set({ tono: 'mal', texto: p.motivo }); return; }
    if (this.modo() === 'producto') this.volverALista();
    this.aqui.set(u);
    this.cargarLoQueHayAqui(u.code); // [UB.RF.37] lo que YA está ahí
    // [UB.RF.31] Leer otra etiqueta ya cambia de lugar solo (este mismo metodo), pero nadie lo sabia
    // y se buscaba el boton. Ahora se dice. *Edgar, 2026-11-30: «el boton de terminar puede ser opcional,
    // al leer otra etiqueta de rack se cambia automaticamente».*
    this.aviso.set({ tono: 'info', texto: `Aquí: ${u.code}. Escanea los productos que están ahí; otra etiqueta te cambia de lugar sola.` });
  }

  /**
   * `[UB.RF.37]` Quitar, desde la ubicación abierta, algo que ya no está ahí. Es el mismo endpoint que
   * usa la ficha del producto (`removeAssignment`), no un camino de escritura nuevo: lo que cambia es
   * que se puede hacer **donde se ve el error**, parado frente al anaquel, sin abrir otra pantalla.
   */
  async quitarDeAqui(r: ProductLocationRow, l: { id: string; code: string }): Promise<void> {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    try {
      await firstValueFrom(this.api.removeAssignment(l.id));
      this.enAqui.update((xs) => xs.filter((x) => x.product_id !== r.product_id));
      this.totalAqui.update((n) => Math.max(0, n - 1));
      this.aviso.set({ tono: 'ok', texto: `${r.nombre} se quitó de ${l.code}.` });
      this.refresco$.next();
    } catch (e) {
      this.rechazo('quitar', e, { code: l.code });
    } finally {
      this.ocupado.set(false);
      this.enfocar();
    }
  }

  soltarAqui(): void {
    this.enAqui.set([]);
    this.totalAqui.set(0);
    this.topeAqui.set(null);
    this.aqui.set(null);
    this.hechos.set([]);
    this.enfocar();
  }

  cancelarAccion(): void {
    this.porCrear.set(null);
    this.elegir.set(null);
    this.mover.set(null);
  }

  async deshacer(x: Deshacer): Promise<void> {
    const productId = this.det()?.product.id ?? null;
    this.ocupado.set(true);
    try {
      if (x.tipo === 'quitar') {
        await firstValueFrom(this.api.removeAssignment(x.id));
        this.hechos.update((l) => l.filter((h) => h.id !== x.id));
        this.aviso.set({ tono: 'info', texto: 'Listo: se deshizo.' });
      } else {
        await firstValueFrom(this.api.updateAssignment(x.id, { bin_code: x.code }));
        this.hechos.update((l) => l.filter((h) => h.id !== x.id));
        this.aviso.set({ tono: 'info', texto: `Listo: regresó a ${x.code}.` });
      }
      this.trasGuardar(productId);
    } catch (e) {
      this.rechazo('deshacer', e, {});
    } finally {
      this.ocupado.set(false);
      this.enfocar();
    }
  }

  async quitarHecho(h: Hecho): Promise<void> {
    await this.deshacer({ tipo: 'quitar', id: h.id });
  }

  // ── Cambiar y quitar desde el producto ──────────────────────────────────────────────────────

  editar(a: ProductAssignment): void {
    this.quitar.set(null);
    this.edicion.set({ id: a.id, code: a.code, min: a.min_qty == null ? '' : String(a.min_qty), max: a.max_qty == null ? '' : String(a.max_qty) });
  }
  setEdicion<K extends keyof Edicion>(k: K, v: Edicion[K]): void { this.edicion.update((e) => (e ? { ...e, [k]: v } : e)); }

  async guardarEdicion(a: ProductAssignment): Promise<void> {
    const e = this.edicion();
    const d = this.det();
    if (!e || !d || this.ocupado()) return;
    this.ocupado.set(true);
    try {
      const cuerpo = { ...(e.code.trim().toUpperCase() !== a.code ? { bin_code: e.code.trim() } : {}), min_qty: vacio(e.min), max_qty: vacio(e.max) };
      await firstValueFrom(this.api.updateAssignment(a.id, cuerpo));
      this.edicion.set(null);
      this.aviso.set({ tono: 'ok', texto: 'Cambio guardado.' });
      this.trasGuardar(d.product.id);
    } catch (err) {
      this.rechazo('cambiar', err, { code: e.code, papel: a.papel, presentacion: a.presentacion });
    } finally {
      this.ocupado.set(false);
    }
  }

  async confirmarQuitar(a: ProductAssignment): Promise<void> {
    const d = this.det();
    if (!d || this.ocupado()) return;
    this.ocupado.set(true);
    try {
      await firstValueFrom(this.api.removeAssignment(a.id));
      this.quitar.set(null);
      this.aviso.set({ tono: 'ok', texto: `Se quitó de ${a.code}.` });
      this.trasGuardar(d.product.id);
    } catch (e) {
      this.quitar.set(null);
      this.rechazo('quitar', e, { code: a.code, papel: a.papel, presentacion: a.presentacion });
    } finally {
      this.ocupado.set(false);
    }
  }

  /** Tras guardar: el producto abierto se relee y la lista también (sus cifras y la tarjeta cambiaron). */
  /**
   * `[UB.RF.24]` Tras guardar, la tarjeta sale de la lista EN EL ACTO y la lista se vuelve a pedir
   * recién cuando se deja de escanear.
   *
   * Antes cada guardado pedía los 50 productos de nuevo —**173 a 546 ms medidos en prod el
   * 2026-11-28**— y su único efecto visible era que esa tarjeta desapareciera, porque el filtro de
   * entrada es «Por ubicar» y el producto acababa de dejar de estarlo. En una ráfaga sobre un mismo
   * rack eso es un viaje al servidor por producto, compitiendo con el guardado siguiente.
   *
   * Las cifras de arriba (KPIs, cuentas del filtro) quedan atrasadas **hasta que se para**, no más:
   * es el único precio, y se paga una vez por ráfaga en vez de una vez por producto.
   */
  private trasGuardar(productId: string | null): void {
    if (productId && this.modo() === 'producto' && this.det()?.product.id === productId) {
      void this.leerDetalle(productId).then((d) => { if (d) this.det.set(d); });
    }
    if (productId) { this.filas.update((l) => l.filter((f) => f.product_id !== productId)); }
    this.refresco$.next();
  }

  /**
   * Un rechazo se dice en palabras Y deja su motivo en el canal de incidentes. Medido el 2026-11-19: 6 de
   * 17 asignaciones de ese día se rechazaron y el motivo no quedó en ningún lado.
   */
  private rechazo(accion: string, e: unknown, extra: Record<string, unknown>): void {
    const err = e as HttpErrorResponse;
    const texto = mensaje(err, 'No se pudo guardar.');
    this.aviso.set({ tono: 'mal', texto });
    this.uso.reportarIncidente('ubicar_rechazado', { accion, status: Number(err?.status ?? 0) || 0, motivo: texto.slice(0, 300), warehouse_id: this.warehouseId(), ...extra });
  }

  // ── Textos ──────────────────────────────────────────────────────────────────────────────────

  verExcel(si: boolean): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { vista: si ? 'excel' : null }, queryParamsHandling: 'merge' });
  }
  irAlMapa(): void { void this.router.navigate(['/almacen/ubicaciones']); }

  papelTexto(p: AssignmentRole): string { return papelLabel(p).toLowerCase(); }
  descripcionUbic(u: WarehouseLocationRow): string {
    const p = parseLocationCode(u.code);
    return `${p.ok ? describeLocationCode(p.parts) : u.code} · ${tipoLabel(u.tipo).toLowerCase()}`;
  }
  /** «Va en PAQ o CJA · 1 CJA = 32 PAQ». */
  escalera(d: ProductLocationDetail): string {
    const base = d.presentaciones.find((x) => x.peldano === 1)?.rotulo ?? 'base';
    const factores = d.presentaciones
      .filter((p) => p.peldano !== 1)
      .map((p) => (p.factor == null ? `${p.rotulo ?? '?'}: Kepler no dice cuántas trae` : `1 ${p.rotulo ?? '?'} = ${fmt(p.factor)} ${base}${p.fuente === 'derivado_del_costo' ? ' (calculado del costo)' : ''}`));
    return [`Va en ${this.opcionesTexto(d.presentaciones)}`, ...factores].join(' · ');
  }
  /** «PAQ o CJA». */
  opcionesTexto(ps: ReadonlyArray<ProductPresentation>): string {
    const r = ps.map((p) => p.rotulo || 'presentación ' + p.peldano);
    return r.length > 1 ? `${r.slice(0, -1).join(', ')} o ${r[r.length - 1]}` : (r[0] ?? '');
  }
  /** El rótulo vigente de Kepler; si ya no está, el que se guardó con el lugar. */
  rotuloDe(a: ProductAssignment, d: ProductLocationDetail): string {
    return d.presentaciones.find((p) => p.peldano === a.presentacion)?.rotulo || a.presentacion_rotulo || 'presentación ' + a.presentacion;
  }
  minMax(a: ProductAssignment, d: ProductLocationDetail): string {
    if (a.min_qty == null && a.max_qty == null) return 'sin mínimo ni máximo';
    return `mínimo ${a.min_qty == null ? '—' : fmt(a.min_qty)} · máximo ${a.max_qty == null ? '—' : fmt(a.max_qty)} ${this.rotuloDe(a, d)}`;
  }
}

const fmt = (n: number) => n.toLocaleString('es-MX', { maximumFractionDigits: 3 });
const lugarTexto = (p: AssignmentRole): string => (p === 'exhibicion_tienda' ? 'tienda' : p === 'surtido_fijo' ? 'bodega' : 'reserva');
const vacio = (v: Cantidad): number | null => (v == null || v === '' ? null : Number(v));
function mensaje(e: HttpErrorResponse, fallback: string): string {
  const m = e?.error?.message;
  return typeof m === 'string' ? m : Array.isArray(m) ? m.join(' · ') : fallback;
}
