import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { ComercialService, type BuscadorProducto } from '../comercial.service';
import { TreceMasTreceApi, type FolioDondeRecuento, type HacerRecuento13, type Siguiente13, type TareaCiega13 } from '../components/trece-mas-trece.api';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { CantidadContadaComponent } from '../components/cantidad-contada.component';
import { ProductScanFieldComponent } from '../components/product-scan-field.component';
import { SenalDeConteoService } from '../components/senal-de-conteo.service';
import { bloquearRecargaAutomatica } from '../../../core/services/recarga-segura';
import { PantallaEncendida } from '../../../shared/util/pantalla-encendida';
import { camaraDisponible } from '@megadulces/ui-web';
import { AuthService } from '../../../core/services/auth.service';
import { CountFocusService } from '../../../core/services/count-focus.service';
import type { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { esCeroTecleado, unidadParaEnviar } from '../components/cantidad-contada.logic';
import {
  agregarVisto, avisoDeUnidad, cantidadEnPalabras, instruccion, noEsRepetido, paradas, leerCantidad, pregunta, preguntaDelVisto, quitarVisto, rotuloDeTarea, tareaRetirada, textoDeError,
  avisoSinEquivalencia, esperaLugar, otrasUnidadesDeLaTarea, recuentaConDecimales, sinTareasEnPalabras, textoDeHecho, unidadNativa, unidadesDeLaTarea, vistosParaEnviar,
  borrarRespuesta, guardarRespuesta, leerRespuesta, seGuardaYSeReintenta, textoDeLaGuardada,
  correccionEnPalabras, preguntaDelOtro, puedeSerOtro, unidadesDelElegido,
  type OtroEnPantalla, type RespuestaGuardada, type VistoEnPantalla,
} from './recuento-13.logic';
import { cantidadQueSePregunta, nombreDeUnidad } from './conteo-niveles';
import { agregarParte, cuentaDeLaMixta, siguienteUnidad, textoDePartes, type ParteDeLaMixta } from './conteo-mixta';
import { teclaSinCampo } from './conteo-foco';
import { agregarTecla, codigoEnLaCantidad, etiquetaDeLaTarea, revisionDeEtiqueta, revisionDelProducto, type Revision, type Tecla } from './recontar-escaneo';
import { decimalesDeUnidad } from '@megadulces/contracts';

/** «92,174 piezas»: con miles se ve de golpe que la cifra no puede ser. */
const conMiles = (n: number, unidad: string | null | undefined): string => cantidadEnPalabras(n, unidad).replace(String(n), n.toLocaleString('es-MX'));

/**
 * ⭐⭐ `[ICR.13+13.O6.C3]` **«Recontar»: el teléfono del recontador de fuera** (y del supervisor del folio, para el
 * tercer conteo). Diseño escrito antes de construir: `FASE_ICR_ESPECIFICACION_INVENTARIO_13-13.md` §10, C3, superficie 1.
 *
 * Propósito: cerrar UN recuento ciego. La pantalla muestra la tarea que la persona trae —qué, dónde, qué se pide y en
 * qué unidad— y un solo botón. La respuesta del servidor trae la siguiente tarea ya tomada: cero clics entre una y otra.
 *
 * ⭐ `[ICR.13+13.E12]` El DÓNDE va primero y grande («Ve a: TE04 · nivel 8», y en una búsqueda todas las ubicaciones del
 * producto en el orden del recorrido, bodega incluida): es lo que la persona necesita para caminar. En la prueba de La
 * Piedad Abastos la búsqueda decía «búscalo en toda la sucursal» con el producto en el mapa.
 * ⭐ `[ICR.13+13.E9]` También la usa el CONTADOR del folio cuando ya terminó sus anaqueles: recuenta lo que no contó.
 *
 * ⛔ Ciega: el contrato no trae el teórico ni el primer conteo, y la pantalla no dice si el recuento coincidió. Todas
 * las reglas (quién puede tomar qué, la regla 5 y la 6) las decide el modelo en el servidor antes de escribir.
 * ⛔ En línea: sin red no se envía, y lo escrito se queda en el campo (lo dice el aviso). Plan B: la lista (§6).
 */
@Component({
  selector: 'app-comercial-inventory-recuento',
  standalone: true,
  imports: [FormsModule, NgTemplateOutlet, ButtonModule, LoadStateComponent, FreshnessPillComponent, CantidadContadaComponent, ProductScanFieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rc-page" (focusin)="acomodar()">
      <header class="rc-head">
        <div class="rc-head-text">
          <!-- [ICR.RD.M3] El título y el folio en una línea (con dos de la misma sucursal, el folio los distingue); si no cabe, se recorta. -->
          <div class="rc-titulo">
            <h1>Recontar</h1>
            @if (folio(); as f) {
              <span class="rc-folio">· {{ f.folio }}@if (f.sucursal) { · {{ f.sucursal }} }@if (f.es_prueba) { · prueba }</span>
            }
          </div>
          <!-- La edad de lo que se ve se queda: el supervisor puede soltar una tarea que está en pantalla. -->
          @if (leidoEn(); as l) { <app-freshness-pill class="rc-leido" measures="fetch" [since]="l" label="Leído" /> }
        </div>
        <button pButton type="button" [text]="true" severity="secondary" size="small" (click)="salir()" aria-label="Salir de Recontar">
          <span class="p-button-icon p-button-icon-left pi pi-arrow-left" aria-hidden="true"></span><span class="p-button-label">Salir</span>
        </button>
      </header>

      <app-load-state class="rc-cuerpo" [loading]="folios() === null" [error]="errorFolios()" [isEmpty]="!!folios() && !folios()!.length"
                      [skeletonRows]="3" errorTitle="No se pudieron leer tus folios" emptyTitle="No tienes folios 13+13 para recontar."
                      emptyHint="Si cuentas, aparece al terminar tus anaqueles; si no, pide que te agreguen al equipo." (retry)="cargarFolios()">
      @if (!folioId()) {
        <p class="rc-pregunta">¿En qué folio recuentas?</p>
        <div class="rc-folios">
          @for (f of folios()!; track f.id) {
            <button pButton type="button" severity="secondary" class="rc-folio-btn" (click)="elegir(f.id)">
              <span class="p-button-label">{{ f.folio }}@if (f.sucursal) { · {{ f.sucursal }} }</span>
            </button>
          }
        </div>
      } @else {
        @if (hecho(); as h) {
          <div class="rc-hecho-fila">
            <p class="rc-hecho" role="status"><i class="pi pi-check" aria-hidden="true"></i> Listo: {{ h }}.</p>
            @if (hechos().length > 1) {
              <button type="button" class="rc-ver" [attr.aria-expanded]="verHechos()" aria-controls="rc-hechos" (click)="verHechos.set(!verHechos())">{{ verHechos() ? 'Ocultar' : 'Ver los ' + hechos().length }}</button>
            }
          </div>
          @if (verHechos() && hechos().length > 1) {
            <!-- [ICR.8E.22] Lo que esta persona mandó desde que abrió la pantalla. ⛔ Sin decir si coincidió. -->
            <section class="rc-hechos" id="rc-hechos" aria-label="Lo que recontaste desde que abriste esta pantalla">
              <p class="rc-hechos-et">Lo que recontaste desde que abriste esta pantalla</p>
              <ol>@for (x of hechos(); track $index) { <li><b>{{ x.producto }}</b> · {{ x.texto }}</li> }</ol>
            </section>
          }
        }
        @if (retirada(); as a) {
          <p class="rc-aviso rc-aviso--atencion" role="status">{{ a }}</p>
        }
        @if (motorNoMedido()) {
          <p class="rc-aviso rc-aviso--atencion" role="status">Tu recuento quedó guardado, pero el sistema no alcanzó a repartir lo que sigue. Avísale a tu supervisor.</p>
        }

        @if (tarea(); as t) {
          <section class="rc-tarea" [attr.aria-label]="rotulo(t.tipo)">
            <p class="rc-tipo">{{ rotulo(t.tipo) }}</p>
            <!-- [ICR.13+13.E12] A dónde ir: lo primero que necesita para caminar, grande y arriba; su cambio se anuncia. -->
            @let ps = lugares(t);
            <div class="rc-ir" aria-live="polite">
              @if (ps.length) {
                <p class="rc-ir-et" id="rc-ir-et"><i class="pi pi-map-marker" aria-hidden="true"></i> Ve a</p>
                <ol class="rc-paradas" aria-labelledby="rc-ir-et">
                  @for (p of ps; track $index) { <li class="rc-parada" [class.rc-parada--primera]="$first">{{ p }}</li> }
                </ol>
              } @else {
                <p class="rc-sin-lugar"><i class="pi pi-map-marker" aria-hidden="true"></i> Sin ubicación registrada</p>
              }
            </div>
            @if (t.producto; as p) {
              <div class="rc-prod-fila">
                <div class="rc-prod-texto">
                  <h2 class="rc-producto">{{ p.nombre || 'Producto sin nombre' }}</h2>
                  @if (p.sku) { <p class="rc-sku">{{ p.sku }}</p> }
                </div>
                @if (hayCamara && !guardada() && !corrigiendo()) {
                  <button type="button" class="rc-camara" aria-label="Revisar el producto con la cámara" (click)="abrirCamara()"><i class="pi pi-camera" aria-hidden="true"></i></button>
                }
              </div>
            } @else if (t.tipo !== 'barrido') {
              <h2 class="rc-producto">Nivel declarado vacío</h2>
            }
            <p class="rc-instruccion">{{ texto(t) }}</p>
            @if (noEsRepetido(t); as n) { <p class="rc-no-repetido">{{ n }}</p> }
            @if (aviso(t); as a) { <p class="rc-aviso rc-aviso--atencion" role="note">{{ a }}</p> }
          </section>

          @if (revision(); as v) {
            <!-- [ICR.8E.22] Lo que dijo el código leído: si es el producto (o el lugar) de esta tarea. Nunca se toma como cantidad. -->
            <div class="rc-revision" [class.rc-revision--bien]="v.estado === 'bien'" [class.rc-revision--mal]="v.estado === 'mal'" role="status">
              <p><i class="pi" [class.pi-check-circle]="v.estado === 'bien'" [class.pi-times-circle]="v.estado === 'mal'" [class.pi-question-circle]="v.estado === 'duda'" aria-hidden="true"></i> {{ v.texto }}</p>
              @if (v.otro; as o) {
                <button type="button" class="rc-es-otro" [disabled]="enviando()" (click)="corregirCon(o)">Aquí está ese producto</button>
              }
            </div>
          }

          @if (guardada(); as g) {
            <!-- [ICR.R4c] (D39) Sin respuesta del servidor: la respuesta quedó guardada y se envía sola al volver la señal. -->
            <p class="rc-aviso rc-aviso--atencion rc-guardada" role="status">
              <i class="pi pi-cloud-upload" aria-hidden="true"></i>
              @if (guardadaEnTelefono()) {
                Sin señal: tu respuesta ({{ textoGuardada(g) }}) quedó guardada en este teléfono y se envía sola cuando vuelva.
              } @else {
                Sin señal: tu respuesta ({{ textoGuardada(g) }}) se envía sola cuando vuelva. No cierres esta pantalla.
              }
            </p>
          } @else {
          @if (corrigiendo()) {
            <!-- [ICR.8E.19] Lo anotado aquí era de otro producto: cuál es y cuántas hay. Las dos cosas se mandan juntas. -->
            <div class="rc-corregir" role="group" aria-labelledby="rc-corregir-et">
              <div class="rc-elegido">
                <p class="rc-campo-et" id="rc-corregir-et">¿Qué producto es el que sí está aquí?</p>
                <button pButton type="button" [text]="true" size="small" severity="secondary" [disabled]="enviando()" (click)="cancelarOtro()"><span class="p-button-label">Cancelar</span></button>
              </div>
              @if (!elegido()) {
                <ng-container [ngTemplateOutlet]="busca" />
              } @else {
                <ng-container [ngTemplateOutlet]="esteEs" />
                @if (!unidadElegida()) { <p class="rc-aviso rc-aviso--atencion" role="note">No se pudo leer la unidad de este producto: pregúntale a tu supervisor antes de contar.</p> }
                <app-cantidad-contada class="rc-cantidad" [etiqueta]="preguntaDelOtro(unidad() ?? unidadElegida())" [unidades]="unidades()" claseDelCampo="rc-num" [maximoDeBotones]="6" [nombreCompleto]="true"
                                      [cantidad]="cantidad()" (cantidadChange)="cantidad.set($event); error.set(null); confirmarCorreccion.set(null)"
                                      [unidad]="unidad()" (unidadChange)="unidad.set($event); error.set(null); confirmarCorreccion.set(null)" (tecla)="alTeclear($event)" (listo)="listo()" [invalido]="!!errorCantidad()" describedBy="rc-error"
                                      [admiteDecimales]="conDecimales()">
                  @if (sinEquivalencia(); as a) { <p class="rc-aviso rc-aviso--atencion" role="note">{{ a }}</p> }
                </app-cantidad-contada>
              }
            </div>
          } @else if (t.pide !== 'vistos') {
            <!-- [ICR.R2a] La cantidad contada: la misma pieza que Contar, con la unidad en botones y su equivalente. -->
            <!-- [ICR.RD13] Todas las unidades (Edgar, 2026-12-21); la que no tiene equivalencia lo dice bajo el campo. -->
            <app-cantidad-contada class="rc-cantidad" [etiqueta]="preguntaDe(t, unidad())" [unidades]="unidades()" claseDelCampo="rc-num" [maximoDeBotones]="6" [nombreCompleto]="true"
                                  [cantidad]="cantidad()" (cantidadChange)="cantidad.set($event); error.set(null); confirmarNoHay.set(false); confirmarGrande.set(null)"
                                  [unidad]="unidad()" (unidadChange)="unidad.set($event); error.set(null); confirmarGrande.set(null)" (tecla)="alTeclear($event)" (listo)="listo()" [cuentaAparte]="cuentaDeLaSuma()" [invalido]="!!errorCantidad()" describedBy="rc-error"
                                  [admiteDecimales]="conDecimales()" [conOtra]="otras().length > 0" (unidadTocada)="otrasAbiertas.set(false)"
                                  [conNoHay]="!otrasAbiertas() && !partes().length" [noHayDeshabilitado]="enviando()" (noHay)="noHay()">
              <!-- [ICR.UM.2] Kilo, bulto y cubeta: a un toque, para no llenar de botones la fila de las que casi siempre se usan. -->
              @if (otras().length) {
                <button ccOtra type="button" class="rc-otra" [class.rc-otra--sel]="otrasAbiertas()" [attr.aria-expanded]="otrasAbiertas()" aria-label="Otra unidad"
                        (click)="otrasAbiertas.set(!otrasAbiertas())"><i class="pi pi-ellipsis-h" aria-hidden="true"></i> Otra</button>
              }
              @if (otrasAbiertas()) {
                <div class="rc-otras" role="group" aria-label="¿En qué otra unidad contaste?">
                  @for (o of otras(); track o.unidad) {
                    <button type="button" class="rc-otra" (click)="elegirOtra(o.unidad)">{{ nombreDeLaUnidad(o.unidad) }}</button>
                  }
                </div>
              }
              @if (sinEquivalencia(); as a) { <p class="rc-aviso rc-aviso--atencion" role="note">{{ a }}</p> }
            </app-cantidad-contada>
            @if (puedeSumar() || partes().length) {
              <!-- [ICR.8E.22] «3 cajas + 5 piezas»: se suma aquí y viaja el total en la unidad del producto. -->
              <div class="rc-suma">
                @if (puedeSumar()) {
                  <button type="button" class="rc-ver" (click)="agregarOtraUnidad()"><i class="pi pi-plus" aria-hidden="true"></i> Agregar otra unidad</button>
                }
                @if (partes().length) {
                  <button type="button" class="rc-ver" (click)="quitarUltimaParte()">Quitar {{ textoDePartes(partes().slice(-1)) }}</button>
                }
              </div>
            }
            @if (puedeSerOtro(t)) {
              <button type="button" class="rc-es-otro" [disabled]="enviando()" (click)="abrirOtro()"><i class="pi pi-sync" aria-hidden="true"></i> Es otro producto</button>
            }
          } @else {
            <!-- Barrido: el nivel, el producto (el lector teclea su código aquí) y cuántas hay. -->
            <div class="rc-niveles" role="group" aria-label="Nivel del anaquel">
              @for (n of t.niveles; track n.id) {
                <button type="button" class="rc-nivel" [class.rc-nivel--sel]="n.id === nivelId()" [attr.aria-pressed]="n.id === nivelId()"
                        (click)="nivelId.set(n.id)">{{ n.codigo || 'Nivel' }}</button>
              }
            </div>
            @if (!elegido()) {
              <ng-container [ngTemplateOutlet]="busca" />
            } @else {
              <ng-container [ngTemplateOutlet]="esteEs" />
              <label class="rc-campo">
                <span class="rc-campo-et">{{ preguntaVisto() }}</span>
                <input #campoVisto type="text" inputmode="numeric" pattern="[0-9]*" enterkeyhint="done" autocomplete="off" class="rc-num"
                       [ngModel]="cantidadVisto()" (ngModelChange)="cantidadVisto.set($event); error.set(null)" (keydown)="alTeclear($event)" (keydown.enter)="anotar()" />
              </label>
              @if (!unidadElegida()) { <p class="rc-aviso rc-aviso--atencion" role="note">No se pudo leer la unidad de este producto: pregúntale a tu supervisor antes de contar.</p> }
              <button pButton type="button" severity="secondary" (click)="anotar()"><span class="p-button-label">Anotar</span></button>
            }
            @if (vistos().length) {
              <ul class="rc-vistos" aria-label="Lo que anotaste">
                @for (v of vistos(); track v.bin_id + v.product_id) {
                  <li>
                    <span class="rc-vistos-n">{{ v.nivel }}</span>
                    <span class="rc-vistos-p">{{ v.nombre }}</span>
                    <span class="rc-vistos-q">{{ cantidadEnPalabras(v.cantidad, v.unidad) }}</span>
                    <button pButton type="button" [text]="true" size="small" severity="danger" [attr.aria-label]="'Quitar ' + v.nombre" (click)="quitar(v)">
                      <span class="p-button-icon pi pi-times" aria-hidden="true"></span>
                    </button>
                  </li>
                }
              </ul>
            }
          }
          }

          @if (error() || errorCantidad(); as e) { <p id="rc-error" class="rc-error" role="alert">{{ e }}</p> }

          @if (guardada()) {
            <div class="rc-barra">
              <button pButton type="button" class="rc-listo" [disabled]="enviando()" [loading]="enviando()" (click)="enviarGuardadaAhora()">
                <span class="p-button-label">Enviar ahora</span>
              </button>
            </div>
          } @else if (confirmarNoHay()) {
            <!-- [ICR.FL.RD1] Un recuento enviado ya no se cambia: el «No hay» tocado por error se deshace aquí, antes de salir. -->
            <div class="rc-barra">
              <div class="rc-confirmar" role="alert">
                <p>Vas a anotar que <b>no hay</b>{{ dondeNoHay(t) }}.</p>
                <button pButton type="button" [disabled]="enviando()" [loading]="enviando()" (click)="mandarNoHay()"><span class="p-button-label">Sí, no hay</span></button>
                <button pButton type="button" severity="secondary" [outlined]="true" [disabled]="enviando()" (click)="deshacerNoHay()"><span class="p-button-label">Deshacer</span></button>
              </div>
            </div>
          } @else if (confirmarCorreccion(); as c) {
            <!-- [ICR.8E.19] Cambia dos productos a la vez y enviado ya no se cambia: se lee completo antes de mandarlo. -->
            <div class="rc-barra">
              <div class="rc-confirmar" role="alert">
                <p>En {{ c.texto.lugar }} no hay {{ c.texto.antes }}: hay <b>{{ c.texto.cuanto }}</b> de <b>{{ c.texto.ahora }}</b>.@if (c.grande) { Revisa que la cantidad no sea una clave o un código. }</p>
                <button pButton type="button" [disabled]="enviando()" [loading]="enviando()" (click)="mandarCorreccion()"><span class="p-button-label">Sí, corregir</span></button>
                <button pButton type="button" severity="secondary" [outlined]="true" [disabled]="enviando()" (click)="confirmarCorreccion.set(null)"><span class="p-button-label">Volver</span></button>
              </div>
            </div>
          } @else if (confirmarGrande(); as g) {
            <!-- [ICR.8E.14] Una clave tecleada como cantidad: se pregunta antes de mandar. -->
            <div class="rc-barra">
              <div class="rc-confirmar" role="alert">
                <p>¿Seguro que son <b>{{ g.texto }}</b>? Revisa que no sea una clave o un código.</p>
                <button pButton type="button" severity="secondary" [outlined]="true" [disabled]="enviando()" (click)="corregirGrande()"><span class="p-button-label">Corregir</span></button>
                <button pButton type="button" severity="secondary" [outlined]="true" [disabled]="enviando()" [loading]="enviando()" (click)="mandarGrande()"><span class="p-button-label">Sí, son {{ g.texto }}</span></button>
              </div>
            </div>
          } @else {
          <div class="rc-barra">
            <button pButton type="button" class="rc-listo" [disabled]="enviando()" [loading]="enviando()" (click)="listo()">
              <span class="p-button-label">{{ textoDelBoton(t) }}</span>
            </button>
            @if (confirmarSoltar()) {
              <div class="rc-confirmar" role="alert">
                <p>Si la sueltas se borra lo que escribiste en esta tarea. ¿La sueltas?</p>
                <button pButton type="button" severity="danger" [disabled]="enviando()" (click)="soltar(t)"><span class="p-button-label">Sí, soltarla</span></button>
                <button pButton type="button" [text]="true" severity="secondary" (click)="confirmarSoltar.set(false)"><span class="p-button-label">No, seguir</span></button>
              </div>
            } @else {
              <button pButton type="button" [text]="true" severity="secondary" class="rc-soltar" [disabled]="enviando()" (click)="soltar(t)">
                <span class="p-button-label">Soltar</span>
              </button>
            }
          </div>
          }
        } @else {
          <div class="rc-vacio" role="status">
            @if (pidiendo()) {
              <p><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Buscando un recuento…</p>
            } @else {
              @if (soltada()) { <p>Soltaste la tarea: volvió a la fila. Si pides otra en seguida, puede tocarte la misma.</p> }
              @else if (sig(); as s) {
                <!-- [ICR.RD.M4] En palabras, sin códigos, y con lo que sigue. -->
                @let st = sinTareasEnPalabras(s);
                <p class="rc-vacio-titulo">{{ st.titulo }}</p>
                @if (st.detalle) { <p>{{ st.detalle }}</p> }
                @if (st.sigue) { <p class="rc-vacio-sigue">{{ st.sigue }}</p> }
              }
              @if (error(); as e) { <p class="rc-error" role="alert">{{ e }}</p> }
            }
          </div>
          <div class="rc-barra">
            @if (esperando() && !pidiendo()) {
              <!-- [ICR.RP.1] Está esperando lugar, no terminó: lo principal es seguir aquí, no salir. -->
              <button pButton type="button" class="rc-listo" (click)="pedir()"><span class="p-button-label">Buscar otra vez</span></button>
              <button pButton type="button" severity="secondary" [outlined]="true" class="rc-otra-vez" (click)="salir()">
                <span class="p-button-label">Salir de Recontar</span>
              </button>
            } @else if (sig() && !pidiendo()) {
              <!-- [ICR.RD.M4] Sin tareas, lo que sigue es salir; buscar otra vez queda por si se libera un recuento. -->
              <button pButton type="button" class="rc-listo" (click)="salir()"><span class="p-button-label">Salir de Recontar</span></button>
              <button pButton type="button" severity="secondary" [outlined]="true" class="rc-otra-vez" (click)="pedir()">
                <span class="p-button-label">Buscar otra vez</span>
              </button>
            } @else {
              <button pButton type="button" class="rc-listo" [disabled]="pidiendo()" [loading]="pidiendo()" (click)="pedir()">
                <span class="p-button-label">{{ sig() ? 'Buscar otra vez' : 'Pedir un recuento' }}</span>
              </button>
            }
          </div>
        }
      }
      </app-load-state>
    </div>

    <!-- [ICR.8E.22] El escáner a pantalla completa que ya usa el levantamiento: aquí, sin su campo. -->
    @if (hayCamara) {
      <app-product-scan-field [soloCamara]="true" [autoEnfoque]="false" [conPie]="false" valor="" (buscar)="alLeerConCamara($event)" (sinCamara)="error.set($event)" (pidioTeclear)="volverAlCampo()" />
    }

    <!-- Buscar un producto y decir cuál se eligió: la misma pieza en el barrido y en «Es otro producto». -->
    <ng-template #busca>
      <label class="rc-campo">
        <span class="rc-campo-et">Código o nombre del producto</span>
        <input #buscador type="text" inputmode="search" enterkeyhint="search" autocomplete="off" class="rc-texto"
               [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event); error.set(null)" (keydown.enter)="buscar()" />
      </label>
      <div class="rc-buscar">
        <button pButton type="button" severity="secondary" size="small" [loading]="buscando()" (click)="buscar()">
          <span class="p-button-icon p-button-icon-left pi pi-search" aria-hidden="true"></span><span class="p-button-label">Buscar</span>
        </button>
        @if (hayCamara) {
          <button type="button" class="rc-camara" aria-label="Leer el código con la cámara" (click)="abrirCamara()"><i class="pi pi-camera" aria-hidden="true"></i></button>
        }
      </div>
      @if (candidatos().length) {
        <ul class="rc-candidatos" aria-label="Productos encontrados">
          @for (c of candidatos(); track c.product_id) {
            <li><button type="button" class="rc-candidato" (click)="elegir1(c)">{{ c.nombre }}@if (c.sku) { <span class="rc-sku"> · {{ c.sku }}</span> }</button></li>
          }
        </ul>
      }
    </ng-template>
    <ng-template #esteEs>
      <div class="rc-elegido">
        <span><b>{{ elegido()!.nombre }}</b>@if (elegido()!.sku) { <span class="rc-sku"> · {{ elegido()!.sku }}</span> }</span>
        <button pButton type="button" [text]="true" size="small" severity="secondary" (click)="cambiarElegido()"><span class="p-button-label">Cambiar</span></button>
      </div>
    </ng-template>
  `,
  styles: [`
    :host { display: block; }
    .rc-page { max-width: 35rem; margin: 0 auto; padding: var(--sp-3) var(--sp-4) 0; min-height: 100dvh; display: flex; flex-direction: column; gap: var(--sp-3);
      container-type: inline-size; }
    /* El cuerpo va dentro de la pieza de estados: sigue siendo la columna que empuja la barra de «Listo» al fondo. */
    .rc-cuerpo { flex: 1; display: flex; flex-direction: column; gap: var(--sp-3); }
    .rc-leido { display: block; margin-top: var(--sp-1); }
    /* En un teléfono angosto (360 px o menos) el nombre del producto baja un paso: uno largo ya no ocupa media pantalla
       y el campo de la cantidad queda a la vista sin desplazar. */
    @container (max-width: 22rem) {
      .rc-producto { font-size: var(--fs-h3); }
      .rc-tarea { padding: var(--sp-3); }
    }
    .rc-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .rc-head h1 { margin: 0; font-size: var(--fs-h3); font-weight: 700; color: var(--text-main); }
    .rc-head-text { min-width: 0; }
    .rc-titulo { display: flex; align-items: baseline; gap: var(--sp-1); min-width: 0; }
    .rc-folio { font-size: var(--fs-sm); color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
    .rc-pregunta { margin: 0; color: var(--text-muted); font-size: var(--fs-body); }
    .rc-vacio { padding: var(--sp-6) var(--sp-2); text-align: center; color: var(--text-muted); }
    .rc-vacio p { margin: 0 0 var(--sp-2); }
    .rc-vacio .rc-vacio-titulo { font-size: var(--fs-lg); font-weight: 700; color: var(--text-main); }
    .rc-vacio .rc-vacio-sigue { font-size: var(--fs-sm); }
    .rc-folios { display: flex; flex-direction: column; gap: var(--sp-2); }
    .rc-folio-btn { justify-content: flex-start; min-height: 2.75rem; }
    .rc-hecho { margin: 0; font-size: var(--fs-sm); color: var(--ok-soft-fg); }
    .rc-hecho-fila { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .rc-hecho-fila .rc-hecho { min-width: 0; }
    /* Acción secundaria en texto, del alto de un dedo. */
    .rc-ver { display: inline-flex; align-items: center; gap: var(--sp-1); flex: none; min-height: 2.75rem; padding: 0 var(--sp-2); border: 0; border-radius: var(--r-md); background: transparent; color: var(--text-main);
      font-size: var(--fs-sm); font-weight: 600; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
    .rc-ver:focus-visible, .rc-camara:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .rc-hechos { padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm); color: var(--text-main); }
    .rc-hechos-et { margin: 0 0 var(--sp-1); color: var(--text-muted); }
    .rc-hechos ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .rc-prod-fila { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-2); }
    .rc-prod-texto { min-width: 0; }
    .rc-camara { flex: none; width: 2.75rem; height: 2.75rem; border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg);
      color: var(--text-main); font-size: var(--fs-lg); cursor: pointer; }
    .rc-buscar { display: flex; align-items: center; gap: var(--sp-2); }
    .rc-buscar > :first-child { flex: 1; min-height: 2.75rem; }
    .rc-suma { display: flex; flex-wrap: wrap; gap: 0 var(--sp-3); }
    .rc-revision { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); border: 1px solid var(--warn-border); border-radius: var(--r-md);
      background: var(--warn-soft-bg); color: var(--warn-soft-fg); font-size: var(--fs-body); font-weight: 600; }
    .rc-revision p { margin: 0; }
    .rc-revision .rc-es-otro { background: var(--card-bg); }
    .rc-revision--bien { border-color: var(--ok-border); background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .rc-revision--mal { border-color: var(--bad-border); background: var(--bad-soft-bg); color: var(--bad-soft-fg); }
    .rc-tarea { border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); padding: var(--sp-4); }
    .rc-tipo { margin: 0 0 var(--sp-1); font-size: var(--fs-xs); font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--text-muted); }
    .rc-producto { margin: 0; font-size: var(--fs-h2); font-weight: 700; line-height: 1.2; color: var(--text-main); }
    .rc-sku { margin: var(--sp-1) 0 0; font-family: var(--font-mono); font-size: var(--fs-sm); color: var(--text-muted); }
    /* [ICR.13+13.E12] A dónde ir: arriba de todo y lo más grande de la tarjeta (regla 11, tipo piso). La primera parada,
       la del siguiente paso, al tamaño del producto; las demás, un paso abajo. Sin color: el peso y el tamaño mandan. */
    .rc-ir { margin: 0 0 var(--sp-3); }
    .rc-ir-et { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); }
    .rc-paradas { list-style: none; margin: var(--sp-1) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .rc-parada { font-size: var(--fs-lg); font-weight: 600; line-height: 1.25; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .rc-parada--primera { font-size: var(--fs-h2); font-weight: 700; }
    .rc-sin-lugar { margin: 0; font-size: var(--fs-body); color: var(--text-muted); }
    .rc-instruccion { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .rc-no-repetido { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
    .rc-aviso { margin: var(--sp-2) 0 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); font-size: var(--fs-sm); }
    .rc-aviso--atencion { background: var(--warn-soft-bg); color: var(--warn-soft-fg); border: 1px solid var(--warn-border); }
    .rc-campo { display: flex; flex-direction: column; gap: var(--sp-1); }
    .rc-campo-et { font-size: var(--fs-body); font-weight: 600; color: var(--text-main); }
    .rc-num, .rc-texto { width: 100%; min-height: 3rem; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); font-size: var(--fs-lg); }
    .rc-num { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: var(--fs-h2); }
    .rc-num:focus-visible, .rc-texto:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    /* [ICR.UM.2] «Otra» y las unidades que abre: del alto y el borde de los botones de unidad de la pieza. */
    .rc-otra { flex: 0 0 auto; min-height: 48px; padding: 0 var(--sp-3); border: 1px solid var(--fg-2); border-radius: var(--r-md); background: var(--card-bg);
      color: var(--text-main); font-size: var(--fs-sm); font-weight: var(--fw-bold, 700); white-space: nowrap; cursor: pointer; }
    .rc-otra--sel { background: var(--overlay-selected); }
    .rc-otra:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .rc-otras { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-2); }
    .rc-otras .rc-otra { flex: 1 1 5.5rem; font-size: var(--fs-body); }
    /* [ICR.8E.19] La otra respuesta posible: del alto de «No hay», con menos peso, para no competir con la cantidad. */
    .rc-es-otro { display: flex; width: 100%; min-height: 2.75rem; align-items: center; justify-content: center; gap: var(--sp-2); border: 1px solid var(--border-color);
      border-radius: var(--r-md); background: transparent; color: var(--text-main); font-size: var(--fs-body); font-weight: 600; cursor: pointer; }
    .rc-es-otro:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .rc-es-otro:disabled { opacity: .5; cursor: not-allowed; }
    .rc-corregir { display: flex; flex-direction: column; gap: var(--sp-3); }
    .rc-corregir .rc-campo-et { margin: 0; }
    .rc-error { margin: 0; color: var(--bad-fg); font-size: var(--fs-sm); }
    .rc-niveles { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .rc-nivel { min-height: 2.75rem; min-width: 3.5rem; padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); font-family: var(--font-mono); font-size: var(--fs-body); cursor: pointer; }
    .rc-nivel--sel { border-color: var(--action); box-shadow: inset 0 0 0 1px var(--action); font-weight: 700; }
    .rc-nivel:focus-visible, .rc-candidato:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .rc-candidatos, .rc-vistos { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .rc-candidato { width: 100%; min-height: 2.75rem; text-align: left; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color);
      border-radius: var(--r-md); background: var(--card-bg); color: var(--text-main); font-size: var(--fs-body); cursor: pointer; }
    .rc-elegido { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .rc-vistos li { display: grid; grid-template-columns: auto 1fr auto auto; align-items: center; gap: var(--sp-2); padding: var(--sp-1) 0;
      border-bottom: 1px solid var(--border-color); font-size: var(--fs-sm); }
    .rc-vistos-n { font-family: var(--font-mono); color: var(--text-muted); }
    .rc-vistos-q { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-weight: 700; }
    /* La acción principal pegada abajo, al alcance del pulgar y sobre el indicador del iPhone (M.3, M.7). */
    /* [ICR.R4d] Una sola fila: «Listo» ocupa el ancho y «Soltar» va a su derecha. En columna, la barra fija tapaba media
       «No hay» a 390x844 cuando la tarea tiene dos unidades. La confirmación de soltar baja a su propia fila. */
    .rc-barra { position: sticky; bottom: 0; margin-top: auto; display: flex; flex-wrap: wrap; align-items: stretch; gap: var(--sp-2);
      padding: var(--sp-3) 0 calc(var(--sp-3) + env(safe-area-inset-bottom)); background: var(--surface-ground); }
    /* [ICR.FL.E3] Con el teclado abierto quedan unos 400 px: la barra deja de flotar y va debajo de la cantidad, sin taparla. */
    @media (max-height: 30rem) { .rc-barra { position: static; margin-top: 0; padding-top: 0; } }
    .rc-listo { flex: 1 1 0; min-width: 0; min-height: 3rem; justify-content: center; font-size: var(--fs-lg); }
    .rc-soltar { flex: none; min-height: 3rem; }
    .rc-otra-vez { flex: 1 1 100%; min-height: 2.75rem; justify-content: center; }
    /* [EA.1.5] Soltar con algo escrito: la pregunta y sus dos respuestas, del alto de un dedo. */
    .rc-confirmar { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: var(--sp-2); padding: var(--sp-2); border: 1px solid var(--warn-border);
      border-radius: var(--radius-md); background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .rc-confirmar p { flex-basis: 100%; margin: 0; }
    .rc-confirmar button { min-height: 2.75rem; }
  `],
})
export class ComercialInventoryRecuentoComponent implements HasUnsavedChanges {
  private readonly api = inject(TreceMasTreceApi);
  private readonly auth = inject(AuthService);
  private readonly comercial = inject(ComercialService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly foco = inject(CountFocusService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly senales = inject(SenalDeConteoService);
  private readonly pantalla = new PantallaEncendida();
  /** `[ICR.8E.22]` Sin cámara (http de la red local, o un equipo sin ella) no se ofrece un botón que no abre. */
  readonly hayCamara = camaraDisponible();

  @ViewChild(ProductScanFieldComponent) private camara?: ProductScanFieldComponent;
  @ViewChild(CantidadContadaComponent) private campo?: CantidadContadaComponent;
  @ViewChild('buscador') private buscador?: ElementRef<HTMLInputElement>;
  @ViewChild('campoVisto') private campoVisto?: ElementRef<HTMLInputElement>;

  /** `null` = todavía no se sabe (cargando); nunca se pinta «no tienes» antes de saberlo. */
  readonly folios = signal<FolioDondeRecuento[] | null>(null);
  readonly errorFolios = signal<string | null>(null);
  readonly folioId = signal<string | null>(null);
  readonly folio = computed(() => this.folios()?.find((f) => f.id === this.folioId()) ?? null);

  readonly leidoEn = signal<Date | null>(null);
  readonly sig = signal<Siguiente13 | null>(null);
  readonly tarea = computed(() => this.sig()?.tarea ?? null);
  readonly pidiendo = signal(false);
  /** Cuándo contestó el servidor por última vez qué tarea toca (o que no hay): la edad de lo que se ve. */
  readonly enviando = signal(false);
  readonly error = signal<string | null>(null);
  readonly hecho = signal<string | null>(null);
  readonly motorNoMedido = signal(false);
  readonly soltada = signal(false);
  /** `[ICR.13+13.O4]` La tarea que estaba en pantalla dejó de ser mía (el motor la canceló o volvió a la fila): el aviso. */
  readonly retirada = signal<string | null>(null);

  readonly cantidad = signal('');
  /** `[ICR.R2a]` La unidad elegida para recontar; `null` = la nativa. */
  readonly unidad = signal<string | null>(null);
  /** `[ICR.UM.2]` Las de siempre y, si se eligió una de «Otra», ésa también: su botón queda marcado en la fila. */
  readonly unidades = computed(() => {
    if (this.corrigiendo()) return unidadesDelElegido(this.elegido());
    const deOtra = otrasUnidadesDeLaTarea(this.tarea()).filter((o) => o.unidad === this.unidad());
    return [...unidadesDeLaTarea(this.tarea()), ...deOtra];
  });
  /** Lo que ofrece «Otra» (kilo, bulto, cubeta…): las que todavía no tienen botón. */
  readonly otras = computed(() => otrasUnidadesDeLaTarea(this.tarea()).filter((o) => o.unidad !== this.unidad()));
  readonly otrasAbiertas = signal(false);
  /** `[ICR.UM.1]` Los kilos llevan decimales; las demás unidades, no: la tabla del contrato, la misma del servidor. */
  readonly conDecimales = computed(() =>
    this.corrigiendo() ? decimalesDeUnidad(this.unidad() ?? this.unidadElegida()) > 0 : recuentaConDecimales(this.tarea(), this.unidad()),
  );
  /** `[ICR.RD13]` La unidad elegida no tiene equivalencia: se dice antes de mandar, no después. */
  readonly sinEquivalencia = computed(() => avisoSinEquivalencia(this.unidades(), this.unidad(), this.corrigiendo() ? this.unidadElegida() : this.tarea()?.producto?.unidad));
  /** El error de la cantidad se dice al teclear, no al enviar (poka-yoke). */
  readonly errorCantidad = computed(() => leerCantidad(this.cantidad(), this.conDecimales()).error);

  // ── `[ICR.8E.22]` Lo que Contar ya hacía y aquí faltaba ─────────────────────────────────────────────────────────────
  /** Lo que dijo el último código leído: si es el producto o el lugar de esta tarea. */
  readonly revision = signal<Revision | null>(null);
  /** Las teclas de la cantidad con su instante: el lector teclea a un ritmo que una persona no alcanza. */
  private teclas: Tecla[] = [];
  /** Lo que decía la cantidad al empezar la última ráfaga: si resultó ser un código, se deja como estaba. */
  private antesDeLaRafaga = '';
  /** Lo que esta persona mandó desde que abrió la pantalla. ⛔ Sin decir si coincidió. */
  readonly hechos = signal<{ producto: string; texto: string }[]>([]);
  readonly verHechos = signal(false);
  /** «3 cajas +»: lo ya puesto de una cantidad en dos unidades. Viaja la suma, en la unidad del producto. */
  readonly partes = signal<ParteDeLaMixta[]>([]);
  readonly textoDePartes = textoDePartes;
  private readonly unidadesDeLaSuma = computed(() => this.unidades().map((u, i) => ({ unit: u.unidad, factor: u.factor, es_nativa: i === 0 })));
  /** Las partes más lo que está escrito ahora. */
  private readonly todasLasPartes = computed(() =>
    agregarParte(this.partes(), { unidad: this.unidad() ?? this.unidades()[0]?.unidad ?? null, cantidad: leerCantidad(this.cantidad(), this.conDecimales()).valor }),
  );
  readonly cuentaDeLaSuma = computed(() => (this.partes().length ? cuentaDeLaMixta(this.todasLasPartes(), this.unidadesDeLaSuma()).texto : null));
  /** La unidad que seguiría. Sólo entre las que tienen equivalencia: sin ella no hay suma que mandar. */
  private readonly unidadQueSigue = computed(() => siguienteUnidad(this.unidadesDeLaSuma().filter((u) => u.es_nativa || (u.factor ?? 0) > 1), this.todasLasPartes()));
  readonly puedeSumar = computed(() => {
    const t = this.tarea();
    if (!t || t.pide === 'vistos' || this.corrigiendo() || this.sinEquivalencia()) return false;
    return (leerCantidad(this.cantidad(), this.conDecimales()).valor ?? 0) > 0 && this.unidadQueSigue() !== null;
  });
  private readonly confirmando = computed(() => this.confirmarNoHay() || !!this.confirmarGrande() || !!this.confirmarCorreccion() || this.confirmarSoltar());
  /** La pregunta se oye y queda a la vista: con el teclado abierto salía abajo de lo que se alcanza a ver. */
  private readonly mostrarLaPregunta = effect(() => {
    if (!this.confirmando()) return;
    untracked(() => {
      this.senales.dar('pregunta');
      setTimeout(() => this.host.nativeElement.querySelector('.rc-confirmar')?.scrollIntoView?.({ block: 'nearest' }));
    });
  });
  private readonly noApagarLaPantalla = effect(() => {
    const trabajando = !!this.tarea() || this.esperando();
    untracked(() => (trabajando ? void this.pantalla.mantener() : this.pantalla.soltar()));
  });

  // Barrido
  readonly nivelId = signal<string | null>(null);
  readonly nivelCodigo = computed(() => this.tarea()?.niveles.find((n) => n.id === this.nivelId())?.codigo ?? 'este nivel');
  readonly busqueda = signal('');
  readonly buscando = signal(false);
  readonly candidatos = signal<BuscadorProducto[]>([]);
  readonly elegido = signal<BuscadorProducto | null>(null);
  readonly cantidadVisto = signal('');
  readonly vistos = signal<VistoEnPantalla[]>([]);
  /** Un barrido sin nada anotado pide un segundo toque: «no vi nada» se confirma, no se manda por accidente. */
  readonly confirmarVacio = signal(false);
  /** `[ICR.FL.RD1]` Se tocó «No hay» y todavía no se manda: se confirma o se deshace. */
  readonly confirmarNoHay = signal(false);
  /** `[ICR.8E.14]` Lo que se va a mandar si la persona dice que la cantidad está bien. */
  readonly confirmarGrande = signal<{ texto: string; dto: HacerRecuento13 } | null>(null);
  /** `[ICR.8E.19]` La persona dijo «Es otro producto» y todavía no lo manda. */
  readonly corrigiendo = signal(false);
  /** `[ICR.8E.19]` La corrección armada, esperando su «Sí, corregir». */
  readonly confirmarCorreccion = signal<{ texto: ReturnType<typeof correccionEnPalabras>; grande: boolean; dto: HacerRecuento13; otro: OtroEnPantalla } | null>(null);
  readonly puedeSerOtro = puedeSerOtro;
  readonly preguntaDelOtro = preguntaDelOtro;
  /** En el barrido se anota renglón por renglón: el segundo toque con la misma cantidad la confirma. */
  private vistoGrande: number | null = null;
  /** `[EA.1.5]` «Soltar» con algo escrito pide confirmar: un toque al lado de «Listo» no borra el trabajo. */
  readonly confirmarSoltar = signal(false);
  /** `[EA.1.5]` La unidad del producto elegido en el barrido (la nativa, en la que el servidor guarda el número). */
  readonly cantidadEnPalabras = cantidadEnPalabras;
  readonly sinTareasEnPalabras = sinTareasEnPalabras;
  readonly unidadElegida = computed(() => unidadNativa(this.elegido()));
  readonly preguntaVisto = computed(() => preguntaDelVisto(this.nivelCodigo(), this.unidadElegida()));

  /**
   * ⭐ `[ICR.R4c]` (D39) La respuesta de la tarea en la mano que el servidor todavía no recibió (sin red, tiempo agotado o
   * el servidor falló). Mientras exista no se pide otra tarea: se reintenta sola al volver la señal y cada 15 s.
   */
  readonly guardada = signal<RespuestaGuardada | null>(null);
  /** `false` = no se pudo guardar en el teléfono (sin almacenamiento o sin sesión): vive sólo en esta pantalla. */
  readonly guardadaEnTelefono = signal(false);
  readonly textoGuardada = textoDeLaGuardada;
  private reintento: ReturnType<typeof setInterval> | null = null;
  private readonly soltarReintentoAlSalir = this.destroyRef.onDestroy(() => this.pararReintento());

  /** `[ICR.RP.1]` Hay recuentos para esta persona pero sus anaqueles están ocupados: se busca sola cada 15 s. */
  readonly esperando = computed(() => !this.tarea() && !this.soltada() && esperaLugar(this.sig()));
  private espera: ReturnType<typeof setTimeout> | null = null;
  private pidiendoCallado = false;
  private readonly soltarEsperaAlSalir = this.destroyRef.onDestroy(() => this.pararEspera());

  readonly rotulo = rotuloDeTarea;
  /** `[ICR.13+13.E12]` A dónde ir, ya en palabras del cartel («TE04 · nivel 8»). */
  readonly lugares = paradas;
  readonly texto = instruccion;
  readonly noEsRepetido = noEsRepetido;
  readonly aviso = avisoDeUnidad;
  readonly preguntaDe = pregunta;
  /** «Kilo», «Bulto»: el nombre, como en los demás botones de unidad. */
  nombreDeLaUnidad(u: string): string {
    const n = nombreDeUnidad(u, 1);
    return n.charAt(0).toUpperCase() + n.slice(1);
  }

  elegirOtra(u: string): void {
    this.unidad.set(u);
    this.otrasAbiertas.set(false);
    this.error.set(null);
    if (!this.cantidad().trim()) this.campo?.enfocar();
  }

  constructor() {
    // `[ICR.FL.E3]` Sin marco, como Contar: en la PDA, con el teclado abierto, el encabezado, las migas y la barra de abajo
    // se llevaban casi la mitad de lo que queda a la vista y «Listo» caía sobre las unidades. «Salir» está en el título.
    this.foco.entrar();
    this.destroyRef.onDestroy(() => this.foco.salir());
    window.addEventListener('resize', this.acomodar);
    this.destroyRef.onDestroy(() => window.removeEventListener('resize', this.acomodar));
    // `[ICR.8E.22]` Como Contar: la versión nueva de la app espera a que salga; el lector teclea aunque nada tenga el foco.
    const soltarRecarga = bloquearRecargaAutomatica('recuento-de-inventario');
    const teclea = (ev: KeyboardEvent) => this.alTeclearSinCampo(ev);
    const vuelve = () => this.alVolverALaApp();
    document.addEventListener('keydown', teclea, true);
    document.addEventListener('visibilitychange', vuelve);
    this.destroyRef.onDestroy(() => {
      soltarRecarga();
      this.pantalla.soltar();
      document.removeEventListener('keydown', teclea, true);
      document.removeEventListener('visibilitychange', vuelve);
    });
    this.cargarFolios();
  }

  /**
   * `[ICR.FL.E3]` Con el teclado del teléfono abierto (quedan unos 400 px), deja a la vista «Listo» junto con la cantidad.
   * El navegador sólo cuida el campo enfocado: en la PDA «Listo» quedaba debajo del teclado. Corre al enfocar, al encogerse
   * la pantalla (el teclado sube DESPUÉS del foco) y al llegar la tarea siguiente. Si no caben los dos, gana el campo.
   */
  readonly acomodar = (): void => {
    if (window.innerHeight > 480) return;
    setTimeout(() => {
      const campo = document.activeElement;
      if (!campo?.matches('input.rc-num') || !this.host.nativeElement.contains(campo)) return;
      this.host.nativeElement.querySelector('.rc-barra')?.scrollIntoView?.({ block: 'nearest' });
      campo.scrollIntoView?.({ block: 'nearest' });
    });
  };

  // ── `[ICR.8E.22]` El lector y la cámara ───────────────────────────────────────────────────────────────────────────────

  /** El teléfono soltó la pantalla encendida al pasar atrás, y el cursor se perdió: los dos regresan. */
  private alVolverALaApp(): void {
    if (document.visibilityState !== 'visible') return;
    if (this.tarea() || this.esperando()) void this.pantalla.mantener();
    this.volverAlCampo();
  }

  /** El campo que espera al lector: el del producto si se está buscando uno; si no, la cantidad. */
  private campoDelLector(): HTMLInputElement | null {
    if (!this.tarea() || this.guardada() || this.confirmando() || this.camara?.camaraAbierta()) return null;
    const h = this.host.nativeElement;
    return h.querySelector<HTMLInputElement>('input.rc-texto') ?? h.querySelector<HTMLInputElement>('input.rc-num');
  }

  volverAlCampo(): void {
    setTimeout(() => this.campoDelLector()?.focus({ preventScroll: true }));
  }

  /** ⛔ El lector teclea aunque nada tenga el foco: la primera tecla lo regresa y cae ya en el campo. */
  private alTeclearSinCampo(ev: KeyboardEvent): void {
    const activo = document.activeElement as HTMLElement | null;
    if (!teclaSinCampo({
      tecla: ev.key,
      conModificador: ev.ctrlKey || ev.altKey || ev.metaKey,
      etiqueta: activo && activo !== document.body ? activo.tagName : null,
      editable: !!activo?.isContentEditable,
    })) return;
    const campo = this.campoDelLector();
    if (!campo || ev.target === campo) return;
    // El campo no ve esta primera tecla: se anota aquí para que el código siga completo.
    if (campo.matches('.rc-num')) this.alTeclear(ev);
    campo.focus({ preventScroll: true });
  }

  /** Cada tecla de la cantidad, con su instante. */
  alTeclear(ev: KeyboardEvent): void {
    if (ev.ctrlKey || ev.altKey || ev.metaKey || [...ev.key].length !== 1) return;
    const nuevas = agregarTecla(this.teclas, { c: ev.key, t: performance.now() });
    if (nuevas.length === 1) this.antesDeLaRafaga = String(this.tarea()?.pide === 'vistos' ? this.cantidadVisto() : this.cantidad()).trim();
    this.teclas = nuevas;
  }

  /** ⛔ Un código que cayó en la cantidad nunca es una cantidad: se quita, se deja lo que había y se revisa. */
  private codigoEn(texto: string): { codigo: string; antes: string } | null {
    const c = codigoEnLaCantidad(this.teclas, String(texto ?? ''));
    this.teclas = [];
    return c && { codigo: c.codigo, antes: c.antes || (this.antesDeLaRafaga === c.codigo ? '' : this.antesDeLaRafaga) };
  }

  abrirCamara(): void {
    this.error.set(null);
    void this.camara?.abrirCamara();
  }

  /** La cámara leyó: si se está buscando un producto, se busca; si ya hay uno en pantalla, se revisa que sea ése. */
  alLeerConCamara(codigo: string): void {
    if (this.host.nativeElement.querySelector('input.rc-texto')) {
      this.busqueda.set(codigo);
      this.buscar();
      return;
    }
    this.revisarCodigo(codigo);
  }

  /** ¿El código es del producto de esta tarea (o de su lugar)? Lo dice con palabra y sonido, y no manda nada. */
  private revisarCodigo(codigo: string): void {
    const t = this.tarea();
    const id = this.folioId();
    if (!t || !id) return;
    this.error.set(null);
    const etiqueta = etiquetaDeLaTarea(codigo, t);
    if (etiqueta && etiqueta.tipo !== 'otra') return this.decir(revisionDeEtiqueta(etiqueta, codigo, t));
    const elegido = this.elegido();
    const esperado = elegido ? { product_id: elegido.product_id, nombre: elegido.nombre } : { product_id: t.producto?.product_id ?? null, nombre: t.producto?.nombre ?? null };
    const puedeCorregir = !elegido && puedeSerOtro(t);
    this.comercial
      .buscarProductosDelFolio(id, codigo, t.anaquel?.id ?? null, 8)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          if (this.tarea()?.tarea_id !== t.tarea_id || this.elegido() !== elegido) return; // la respuesta era de otra tarea
          const v = revisionDelProducto(codigo, esperado, r.productos ?? [], puedeCorregir);
          this.decir(v.estado === 'duda' && etiqueta ? revisionDeEtiqueta(etiqueta, codigo, t) : v);
        },
        error: () => this.decir({ estado: 'duda', texto: 'No se pudo revisar el código. Puedes seguir contando.' }),
      });
  }

  private decir(v: Revision): void {
    this.revision.set(v);
    this.senales.dar(v.estado === 'bien' ? 'reconocido' : v.estado === 'mal' ? 'error' : 'pregunta');
    this.volverAlCampo();
    this.acomodar();
  }

  /** «Aquí está ese producto»: la corrección de siempre, con el producto que dijo el código ya elegido. */
  corregirCon(p: BuscadorProducto): void {
    if (this.enviando()) return;
    this.empezarOtro(true);
    this.elegir1(p);
  }

  // ── `[ICR.8E.22]` Dos unidades en una cantidad ─────────────────────────────────────────────────────────────────────────

  agregarOtraUnidad(): void {
    const sigue = this.unidadQueSigue();
    if (!this.puedeSumar() || !sigue) return;
    this.partes.set(this.todasLasPartes());
    this.cantidad.set('');
    this.unidad.set(sigue);
    this.otrasAbiertas.set(false);
    setTimeout(() => this.campo?.enfocar());
  }

  quitarUltimaParte(): void {
    this.partes.update((p) => p.slice(0, -1));
    setTimeout(() => this.campo?.enfocar());
  }

  /** La suma viaja como una sola cantidad en la unidad del producto: es lo que el servidor guarda. */
  private listoConPartes(id: string, t: TareaCiega13): void {
    const todas = this.todasLasPartes();
    const { total, nativa } = cuentaDeLaMixta(todas, this.unidadesDeLaSuma());
    if (total === null || (!Number.isInteger(total) && decimalesDeUnidad(nativa) === 0)) {
      this.error.set('Esa suma no se puede guardar en la unidad del producto. Cuenta todo en una sola unidad.');
      return;
    }
    const dto: HacerRecuento13 = t.pide === 'encontrado' ? { encontrado: total } : { cantidad: total };
    if (cantidadQueSePregunta(todas)) {
      this.confirmarGrande.set({ texto: textoDePartes(todas), dto });
      return;
    }
    this.enviar(id, t.tarea_id, dto);
  }

  cargarFolios(): void {
    this.errorFolios.set(null);
    this.folios.set(null);
    this.api
      .misFolios()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (fs) => {
          this.folios.set(fs);
          // `?folio=` lo pone el panel del supervisor («Hacer un tercer conteo»): sólo si es uno de SUS folios.
          const pedido = this.route.snapshot.queryParamMap.get('folio');
          const deAhi = pedido ? fs.find((f) => f.id === pedido) : undefined;
          if (deAhi) this.elegir(deAhi.id);
          else if (fs.length === 1) this.elegir(fs[0].id);
        },
        error: (e) => {
          this.folios.set([]);
          // Un 403 es «no estás en el equipo de ningún 13+13»: lo dice el vacío, sin un Reintentar que no sirve.
          this.errorFolios.set(e?.status === 403 ? null : textoDeError(e));
        },
      });
  }

  elegir(id: string): void {
    this.folioId.set(id);
    this.hechos.set([]);
    // `[ICR.R4c]` (D39) Si quedó una respuesta sin enviar de este folio (se cerró la app sin señal), se muestra su tarea
    // y se envía antes de pedir otra: si ya había entrado, el servidor contesta «ya quedó» (`[ICR.R4a]`).
    const uid = this.uid();
    const r = uid ? leerRespuesta(uid, id) : null;
    if (r) {
      this.sig.set(r.sig);
      this.guardada.set(r);
      this.guardadaEnTelefono.set(true);
      this.programarReintento();
      this.enviarGuardadaAhora();
      return;
    }
    this.pedir();
  }

  /** `[ICR.R4c]` «Enviar ahora»: manda la respuesta guardada tal cual (mismo número, misma tarea). */
  enviarGuardadaAhora(): void {
    const r = this.guardada();
    if (!r || this.enviando()) return;
    this.enviar(r.folio_id, r.tarea_id, r.dto, r.otro);
  }

  /** `[ICR.R4c]` Volvió la señal: lo guardado sale sin que nadie toque nada. */
  @HostListener('window:online')
  alVolverLaSenal(): void {
    this.enviarGuardadaAhora();
  }

  /** `[ICR.R4c]` Salir con algo sin enviar se confirma (`unsavedChangesGuard`); cerrar la pestaña, con el aviso del navegador. */
  hasUnsavedChanges(): boolean {
    return !!this.guardada() || this.hayTrabajo();
  }

  /** `[ICR.R4c]` Lo que pregunta el guard al salir: dice qué pasa con lo que no se envió, sin prometer de más. */
  mensajeDeSalida(): string {
    if (this.guardada() && this.guardadaEnTelefono()) {
      return 'Tu respuesta todavía no llega: está guardada en este teléfono y se envía cuando vuelvas a Recontar con señal. ¿Salir?';
    }
    return 'Lo que escribiste en esta tarea no se ha enviado y se pierde al salir. ¿Salir?';
  }

  @HostListener('window:beforeunload', ['$event'])
  alCerrar(e: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) e.preventDefault();
  }

  pedir(): void {
    const id = this.folioId();
    if (!id || this.pidiendo() || this.pidiendoCallado) return;
    this.pararEspera();
    this.pidiendo.set(true);
    this.error.set(null);
    this.soltada.set(false);
    this.retirada.set(null);
    this.api
      .siguiente(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (s) => {
          this.pidiendo.set(false);
          this.ponerTarea(s);
        },
        error: (e) => {
          this.pidiendo.set(false);
          this.error.set(textoDeError(e));
          this.programarEspera();
        },
      });
  }

  /** `[ICR.RP.1]` La misma pregunta que «Buscar otra vez», callada: sin girar ni borrar lo que la pantalla dice. */
  private buscarLugar(): void {
    this.espera = null;
    const id = this.folioId();
    if (!id || !this.esperando()) return;
    // Con la pantalla apagada o sin señal no se toma una tarea: ocuparía un lugar sin nadie ahí.
    if (this.pidiendo() || document.visibilityState === 'hidden' || navigator.onLine === false) return this.programarEspera();
    this.pidiendoCallado = true;
    this.api
      .siguiente(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (s) => {
          this.pidiendoCallado = false;
          if (this.folioId() === id) this.ponerTarea(s);
        },
        error: () => {
          this.pidiendoCallado = false;
          this.programarEspera();
        },
      });
  }

  private programarEspera(): void {
    this.pararEspera();
    if (this.esperando()) this.espera = setTimeout(() => this.buscarLugar(), 15_000);
  }

  private pararEspera(): void {
    if (this.espera) clearTimeout(this.espera);
    this.espera = null;
  }

  textoDelBoton(t: TareaCiega13): string {
    if (t.pide !== 'vistos') return 'Listo';
    if (!this.vistos().length) return this.confirmarVacio() ? 'Confirmo: no vi nada' : 'Terminé el barrido';
    return 'Terminé el barrido';
  }

  /** ⛔ Idempotencia visual: `enviando` se prende ANTES de la llamada; un doble toque no envía dos veces. */
  listo(): void {
    const t = this.tarea();
    const id = this.folioId();
    if (!t || !id || this.enviando()) return;
    // `[ICR.8E.22]` ⛔ El Enter del lector no confirma una cantidad (ni «Listo» un código que se quedó escrito).
    if (t.pide !== 'vistos') {
      const leido = this.codigoEn(this.cantidad());
      if (leido) {
        this.cantidad.set(leido.antes);
        this.revisarCodigo(leido.codigo);
        return;
      }
    }
    if (this.corrigiendo()) return this.revisarCorreccion(t);
    let dto: HacerRecuento13;
    if (t.pide === 'vistos') {
      // `[EA.1.5]` Un producto elegido con su cantidad, sin tocar «Anotar», se anota aquí: antes se tiraba en silencio.
      const pendiente = this.elegido();
      if (pendiente) {
        if (!String(this.cantidadVisto() ?? '').trim()) {
          this.error.set(`Te falta cuántas hay de ${pendiente.nombre}. Escríbelo y toca «Anotar», o toca «Cambiar».`);
          setTimeout(() => this.campoVisto?.nativeElement.focus());
          return;
        }
        this.anotar();
        if (this.elegido()) return; // la cantidad no era válida: el error ya se dijo y lo tecleado se queda
      }
      if (!this.vistos().length && !this.confirmarVacio()) {
        this.confirmarVacio.set(true);
        this.error.set('No anotaste nada. Toca otra vez para confirmar que no viste ningún producto.');
        return;
      }
      dto = { vistos: vistosParaEnviar(this.vistos()) };
    } else {
      const { valor, error } = leerCantidad(this.cantidad(), this.conDecimales());
      if (this.partes().length && !error && valor !== 0) return this.listoConPartes(id, t);
      if (valor === null) {
        this.error.set(error ?? 'Escribe cuántas hay, o toca «No hay».');
        this.campo?.enfocar();
        return;
      }
      // ⛔ `[ICR.R2d]` (D16) Un 0 tecleado no se manda: «no hay» se dice con su botón. La pieza ya dice cómo.
      if (esCeroTecleado(String(valor), false)) {
        this.campo?.enfocar();
        return;
      }
      dto = t.pide === 'encontrado' ? { encontrado: valor } : { cantidad: valor };
      // `[ICR.R2a]` La unidad viaja sólo si no es la nativa: el servidor la convierte con el factor que la pantalla mostró.
      const unidad = unidadParaEnviar(this.unidad(), this.unidades());
      if (unidad) dto = { ...dto, unidad };
      // ⭐ `[ICR.8E.14]` La misma pregunta que Contar: una cantidad así suele ser una clave.
      if (cantidadQueSePregunta([{ cantidad: valor }])) {
        this.confirmarGrande.set({ texto: conMiles(valor, this.unidad() ?? t.producto?.unidad), dto });
        return;
      }
    }
    this.enviar(id, t.tarea_id, dto);
  }

  /**
   * ⭐ `[ICR.R2d]` (D16) «No hay»: la tarea queda hecha con 0 y con su marca. No en el barrido (pide «vistos»).
   * `[ICR.FL.RD1]` (Edgar, 2026-12-24) El primer toque no manda nada: pregunta, y se puede deshacer.
   */
  noHay(): void {
    const t = this.tarea();
    if (!t || !this.folioId() || this.enviando() || t.pide === 'vistos') return;
    this.error.set(null);
    this.confirmarNoHay.set(true);
  }

  mandarNoHay(): void {
    const t = this.tarea();
    const id = this.folioId();
    if (!t || !id || this.enviando() || !this.confirmarNoHay()) return;
    this.enviar(id, t.tarea_id, { none_found: true });
  }

  // ── `[ICR.8E.19]` «Es otro producto» ─────────────────────────────────────────────────────────────────────────────

  abrirOtro(): void {
    if (this.enviando()) return;
    this.empezarOtro(true);
    setTimeout(() => this.buscador?.nativeElement.focus());
  }

  /** «Cancelar»: vuelve a la pregunta de la tarea, sin mandar nada. */
  cancelarOtro(): void {
    this.empezarOtro(false);
    setTimeout(() => this.campo?.enfocar());
  }

  /** Lo tecleado era de un producto y ahora se habla de otro: la cantidad y la unidad no se arrastran. */
  private empezarOtro(abierto: boolean): void {
    this.corrigiendo.set(abierto);
    this.revision.set(null);
    this.partes.set([]);
    this.error.set(null);
    this.confirmarNoHay.set(false);
    this.confirmarGrande.set(null);
    this.confirmarCorreccion.set(null);
    this.otrasAbiertas.set(false);
    this.elegido.set(null);
    this.cantidad.set('');
    this.unidad.set(null);
    this.busqueda.set('');
    this.candidatos.set([]);
  }

  /** «Cambiar» el producto elegido: su cantidad y su unidad se van con él. */
  cambiarElegido(): void {
    this.elegido.set(null);
    this.cantidadVisto.set('');
    this.confirmarCorreccion.set(null);
    if (!this.corrigiendo()) return;
    this.cantidad.set('');
    this.unidad.set(null);
    setTimeout(() => this.buscador?.nativeElement.focus());
  }

  private revisarCorreccion(t: TareaCiega13): void {
    const p = this.elegido();
    if (!p) {
      this.error.set('Busca primero el producto que sí está aquí.');
      this.buscador?.nativeElement.focus();
      return;
    }
    const { valor, error } = leerCantidad(this.cantidad(), this.conDecimales());
    if (valor === null || valor <= 0) {
      this.error.set(error ?? (valor === 0 ? 'Escribe cuántas hay de ese producto. Si no hay ninguno, toca «Cancelar» y después «No hay».' : 'Escribe cuántas hay de ese producto.'));
      this.campo?.enfocar();
      return;
    }
    const unidad = unidadParaEnviar(this.unidad(), this.unidades());
    const otro: OtroEnPantalla = { nombre: p.nombre, unidad: this.unidadElegida() };
    this.confirmarCorreccion.set({
      texto: correccionEnPalabras(t, otro, valor, unidad ?? null),
      grande: cantidadQueSePregunta([{ cantidad: valor }]) !== null,
      dto: { otro_producto: { product_id: p.product_id, cantidad: valor, ...(unidad ? { unidad } : {}) } },
      otro,
    });
  }

  mandarCorreccion(): void {
    const t = this.tarea();
    const id = this.folioId();
    const c = this.confirmarCorreccion();
    if (!t || !id || !c || this.enviando()) return;
    this.enviar(id, t.tarea_id, c.dto, c.otro);
  }

  mandarGrande(): void {
    const t = this.tarea();
    const id = this.folioId();
    const g = this.confirmarGrande();
    if (!t || !id || !g || this.enviando()) return;
    this.enviar(id, t.tarea_id, g.dto);
  }

  corregirGrande(): void {
    this.confirmarGrande.set(null);
    setTimeout(() => this.campo?.enfocar());
  }

  deshacerNoHay(): void {
    this.confirmarNoHay.set(false);
    this.confirmarGrande.set(null);
    setTimeout(() => this.campo?.enfocar());
  }

  /** « en TC06 · nivel 2», el lugar de la tarea; sin lugar, nada. */
  dondeNoHay(t: TareaCiega13): string {
    const lugar = paradas(t)[0];
    return lugar ? ` en ${lugar}` : '';
  }

  /** ⛔ Idempotencia visual: `enviando` se prende ANTES de la llamada; un doble toque no envía dos veces. */
  private enviar(id: string, tareaId: string, dto: HacerRecuento13, otro?: OtroEnPantalla): void {
    this.enviando.set(true);
    this.error.set(null);
    // [ICR.RD.M2] Lo que se mandó, con su lugar, para el aviso de «Listo» (la tarea de ahora; la respuesta trae la siguiente).
    const t = this.tarea();
    const mandado = t && t.tarea_id === tareaId ? textoDeHecho(t, dto, otro) : null;
    this.api
      .hacer(id, tareaId, dto)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (h) => {
          this.enviando.set(false);
          this.olvidarGuardada();
          this.retirada.set(null);
          this.hecho.set(mandado ?? rotuloDeTarea(h.hecho.tipo));
          if (mandado) this.hechos.update((x) => [{ producto: t?.producto?.nombre || rotuloDeTarea(h.hecho.tipo), texto: mandado }, ...x]);
          this.senales.dar('anotado');
          this.motorNoMedido.set(h.motor === 'NO_MEDIDO');
          this.ponerTarea(h.siguiente);
        },
        error: (e) => {
          this.enviando.set(false);
          // `[ICR.R4c]` Si el servidor decidió (la retiró o la rechazó con motivo), lo guardado ya no se reintenta.
          if (this.retirar(e)) { this.olvidarGuardada(); return; }
          // ⭐ `[ICR.R4c]` (D39) Sin una respuesta que decida: se guarda y se reintenta sola, sin perder lo escrito.
          if (seGuardaYSeReintenta(e)) { this.guardar(id, tareaId, dto, otro); return; }
          this.olvidarGuardada();
          this.senales.dar('error');
          this.confirmarCorreccion.set(null);
          // Lo escrito se queda: el campo no se limpia ante un error.
          this.error.set(textoDeError(e));
        },
      });
  }

  soltar(t: TareaCiega13): void {
    const id = this.folioId();
    if (!id || this.enviando()) return;
    if (this.hayTrabajo() && !this.confirmarSoltar()) {
      this.confirmarSoltar.set(true);
      return;
    }
    this.confirmarSoltar.set(false);
    this.enviando.set(true);
    this.api
      .soltar(id, t.tarea_id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.enviando.set(false);
          this.sig.set(null);
          this.limpiar();
          // `[EA.1.5]` Lo que decía la tarea anterior («Listo: …», «ya no hacía falta. Va la siguiente.») ya no aplica.
          this.hecho.set(null);
          this.retirada.set(null);
          this.motorNoMedido.set(false);
          this.soltada.set(true);
        },
        error: (e) => {
          this.enviando.set(false);
          if (this.retirar(e)) return;
          this.error.set(textoDeError(e));
        },
      });
  }

  buscar(): void {
    const q = this.busqueda().trim();
    const id = this.folioId();
    const t = this.tarea();
    if (!q || !id || !t || this.buscando()) return;
    // `[ICR.8E.22]` La etiqueta de un nivel de este barrido lo elige; nunca se busca como producto.
    const etiqueta = t.pide === 'vistos' ? etiquetaDeLaTarea(q, t) : null;
    if (etiqueta?.tipo === 'nivel' && etiqueta.id) {
      this.nivelId.set(etiqueta.id);
      this.busqueda.set('');
      this.decir({ estado: 'bien', texto: `Vas en ${this.nivelCodigo()}.` });
      return;
    }
    this.revision.set(null);
    this.buscando.set(true);
    this.candidatos.set([]);
    this.comercial
      .buscarProductosDelFolio(id, q, t.anaquel?.id ?? null, 8)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.buscando.set(false);
          const ps = r.productos ?? [];
          // Un código leído que da UN producto se toma solo; lo demás se elige.
          if (ps.length === 1 && ps[0].por === 'codigo') {
            this.senales.dar('reconocido');
            return this.elegir1(ps[0]);
          }
          if (!ps.length) {
            this.error.set('No está en la lista del folio. Anótalo en papel y avísale a tu supervisor.');
            return;
          }
          this.candidatos.set(ps);
        },
        error: (e) => {
          this.buscando.set(false);
          this.error.set(textoDeError(e));
        },
      });
  }

  elegir1(p: BuscadorProducto): void {
    if (this.corrigiendo() && this.tarea()?.producto?.product_id === p.product_id) {
      this.busqueda.set('');
      this.candidatos.set([]);
      this.error.set('Ése es el mismo producto. Si sí es, toca «Cancelar» y escribe cuántas hay.');
      return;
    }
    this.vistoGrande = null;
    this.elegido.set(p);
    this.candidatos.set([]);
    this.cantidadVisto.set('');
    setTimeout(() => (this.corrigiendo() ? this.campo?.enfocar() : this.campoVisto?.nativeElement.focus()));
  }

  anotar(): void {
    const p = this.elegido();
    const nivel = this.nivelId();
    if (!p || !nivel) return;
    // `[ICR.8E.22]` Un código leído con la cantidad esperando no es la cantidad.
    const leido = this.codigoEn(this.cantidadVisto());
    if (leido) {
      this.cantidadVisto.set(leido.antes);
      this.senales.dar('error');
      this.error.set(`Eso parece un código, no una cantidad. ¿Cuántas hay de ${p.nombre}?`);
      return;
    }
    const { valor, error } = leerCantidad(this.cantidadVisto());
    if (valor === null || valor < 1) {
      this.error.set(error ?? 'Escribe cuántas hay (de 1 en adelante).');
      return;
    }
    if (cantidadQueSePregunta([{ cantidad: valor }]) && this.vistoGrande !== valor) {
      this.vistoGrande = valor;
      this.error.set(`¿Seguro que son ${conMiles(valor, this.unidadElegida())}? Revisa que no sea una clave o un código. Si está bien, toca «Anotar» otra vez.`);
      return;
    }
    this.vistoGrande = null;
    this.vistos.set(agregarVisto(this.vistos(), { bin_id: nivel, product_id: p.product_id, cantidad: valor, nombre: p.nombre, nivel: this.nivelCodigo(), unidad: this.unidadElegida() }));
    this.confirmarVacio.set(false);
    this.elegido.set(null);
    this.busqueda.set('');
    this.cantidadVisto.set('');
    this.error.set(null);
    setTimeout(() => this.buscador?.nativeElement.focus());
  }

  quitar(v: VistoEnPantalla): void {
    this.vistos.set(quitarVisto(this.vistos(), v.bin_id, v.product_id));
  }

  salir(): void {
    // `[ICR.SEG.8]` «Mi trabajo» vive en /projects (/mi-trabajo daba 404), y con `stay` no lo regresa solo a recontar.
    this.router.navigate(['/projects'], { state: { stay: true } });
  }

  /**
   * `[ICR.13+13.O4]` Si el servidor dice que la tarea ya no es mía, se retira de la pantalla, se dice por qué y se
   * pide la siguiente sin otro toque. Lo tecleado era de esa tarea: no se conserva.
   */
  private retirar(e: unknown): boolean {
    const aviso = tareaRetirada(e);
    if (!aviso) return false;
    this.hecho.set(null);
    this.motorNoMedido.set(false);
    this.sig.set(null);
    this.limpiar();
    this.pedir();
    this.retirada.set(aviso);
    return true;
  }

  private ponerTarea(s: Siguiente13): void {
    const antes = this.tarea()?.tarea_id;
    this.sig.set(s);
    this.leidoEn.set(new Date());
    if (s.tarea?.tarea_id !== antes) this.limpiar();
    this.programarEspera();
    const t = s.tarea;
    if (t?.pide === 'vistos' && !this.nivelId()) this.nivelId.set(t.niveles[0]?.id ?? null);
    setTimeout(() => {
      if (t?.pide === 'vistos') this.buscador?.nativeElement.focus();
      else this.campo?.enfocar();
      this.acomodar();
    });
  }

  /** `[EA.1.5]` Hay algo escrito en la tarea que todavía no se envió. */
  private hayTrabajo(): boolean {
    return this.confirmarNoHay() || this.partes().length > 0 || !!String(this.cantidad() ?? '').trim() || this.vistos().length > 0 || !!this.elegido() || !!String(this.cantidadVisto() ?? '').trim();
  }

  private uid(): string | null {
    return this.auth.user()?.sub ?? null;
  }

  /** `[ICR.R4c]` Guarda la respuesta (en el teléfono si se puede) y programa el reintento. */
  private guardar(folioId: string, tareaId: string, dto: HacerRecuento13, otro?: OtroEnPantalla): void {
    const sig = this.sig();
    if (!sig) return;
    const r: RespuestaGuardada = { folio_id: folioId, tarea_id: tareaId, dto, sig, guardada_en: new Date().toISOString(), ...(otro ? { otro } : {}) };
    const uid = this.uid();
    this.guardadaEnTelefono.set(!!uid && guardarRespuesta(uid, r));
    this.guardada.set(r);
    this.confirmarNoHay.set(false);
    this.confirmarGrande.set(null);
    this.confirmarCorreccion.set(null);
    this.error.set(null);
    this.programarReintento();
  }

  private olvidarGuardada(): void {
    const r = this.guardada();
    const uid = this.uid();
    if (r && uid) borrarRespuesta(uid, r.folio_id);
    this.guardada.set(null);
    this.guardadaEnTelefono.set(false);
    this.pararReintento();
  }

  private programarReintento(): void {
    if (this.reintento) return;
    this.reintento = setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      this.enviarGuardadaAhora();
    }, 15_000);
  }

  private pararReintento(): void {
    if (this.reintento) clearInterval(this.reintento);
    this.reintento = null;
  }

  private limpiar(): void {
    this.revision.set(null);
    this.partes.set([]);
    this.teclas = [];
    this.corrigiendo.set(false);
    this.confirmarCorreccion.set(null);
    this.cantidad.set('');
    this.unidad.set(null);
    this.otrasAbiertas.set(false);
    this.vistos.set([]);
    this.elegido.set(null);
    this.candidatos.set([]);
    this.busqueda.set('');
    this.cantidadVisto.set('');
    this.confirmarVacio.set(false);
    this.confirmarSoltar.set(false);
    this.confirmarNoHay.set(false);
    this.confirmarGrande.set(null);
    this.nivelId.set(null);
  }
}
