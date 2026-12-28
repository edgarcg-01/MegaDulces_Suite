import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, linkedSignal, output, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageService } from 'primeng/api';
import { firstValueFrom } from 'rxjs';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import {
  abreviaturaDeUnidad,
  mesCorto,
  warehouseName,
  type CajaYaRecibida,
  type CierreDeLaOcResponse,
  type EtiquetasDeLoRecibidoResponse,
  type EtiquetasParaLaPc,
  type EtiquetaCajaRecepcion,
  type LecturaEnLaOc,
  type LoRecibidoEnLaOcResponse,
  type OcParaRecibir,
  type OcParaRecibirDetalle,
  type OcsParaRecibirResponse,
  type ProductoDeLaOc,
  type RenglonRecibido,
  type SucursalParaRecibir,
} from '@megadulces/contracts';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { RecepcionEtiquetasSocketService } from '../../recepcion-etiquetas-socket.service';
import { motivoHttp, type ErrorHttpLike } from '../../shared/http-motivo';
import { CampoFechaComponent } from './campo-fecha.component';
import { ScanFieldComponent } from './scan-field.component';
import {
  anotarMes, armarPedido, cajasARegistrar, cajasPorConfirmar, cajasSinMes, confirmarFechas, finDeMes, formatoKilos, mesEnEtiqueta, nuevoEnCurso,
  quitarUltimaCaja, rotuloSueltas, sumarCaja, textoCaja, textoRecibido, vaPorKilo, type ProductoEnCurso,
} from '../recibir-oc';
import { RafagaDelLector } from '../rafaga-del-lector';
import { imprimirEtiquetasRecepcion } from '../../etiquetas-caja-impresion';
import { type RolloDeCaja, recordarRolloDeCaja, rolloDeCaja } from '../../shared/almacen-preferido';
import { AuthService } from '../../../../core/services/auth.service';
import {
  CARRETA_VACIA, type Carreta, aTexto, alFrente, deTexto, delCodigo, enLaCarreta, llaveDeCarreta, llaveDeOrdenAbierta, poner,
  quitar, resumenEnCarreta, tieneAlgo,
} from '../carreta-de-recepcion';
import { SegmentedComponent, type SegOption } from '../../../../shared/components/segmented/segmented.component';
import { imprimeEnEsteEquipo, sucursalDeEntrada } from '../sucursal-para-recibir';
import { cantidadConUnidad, nombreDelRenglon, planDelCierre, textoDelCierre, textoDelVale } from '../cierre-de-recepcion';

type Aviso =
  | { tipo: 'desconocido'; codigo: string }
  | { tipo: 'ambiguo'; codigo: string; candidatos: Array<{ sku: string; nombre: string | null }> }
  | { tipo: 'caja'; numero: string; caja: CajaYaRecibida | null };

const REFRESCO_MS = 30_000;

/**
 * Andén · **Recibir camión** — `[PQ.112.13]` E2a C3: recibir contra la orden de compra escaneando, en sombra.
 *
 * Tipo `piso`. La pregunta: «¿qué sigue en este camión?».
 *  · Arriba y grande, de qué orden y proveedor es; abajo, el campo de escaneo con el foco.
 *  · Un producto a la vez: cada disparo del mismo código suma una caja, y cada caja lleva su caducidad (DR18, DR19).
 *    La siguiente caja propone la caducidad de la anterior. El total también se puede teclear, sean cuantas sean (DR12).
 *  · Conteo ciego (DR13): de la orden se ven sus productos y lo recibido, nunca lo pedido.
 *  · Lo que no viene en la orden se registra y se marca (DR26); el código que nadie conoce se liga a un producto de
 *    la orden y queda pendiente de Compras (DR20).
 *  · Varias personas reciben la misma orden (DR28): se ve quién más recibe y lo de cada una; cada quien anula lo suyo.
 *  · En sombra: nada mueve existencia ni escribe en Kepler. Recepción sigue capturando la orden de entrada.
 */
@Component({
  selector: 'app-anden-recibir-oc',
  standalone: true,
  imports: [ButtonModule, CampoFechaComponent, DialogModule, ScanFieldComponent, SegmentedComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ro">
      @if (!sucursal()) {
        <header class="ro-hd">
          <button type="button" class="ro-back" aria-label="Volver al menú de Entradas" (click)="volver.emit()">←</button>
          <div class="ro-id"><h2 class="ro-t">Recibir compra</h2><p class="ro-sub">¿A qué sucursal entra?</p></div>
        </header>
        @if (errorSucursales(); as e) {
          <div class="ro-mal" role="alert">
            <p class="ro-mal-t">No se pudieron cargar tus sucursales</p>
            <p>{{ e }}</p>
            <button pButton type="button" size="small" [outlined]="true" (click)="cargarSucursales()">Reintentar</button>
          </div>
        } @else if (!permitidas()) {
          <p class="ro-nota">Buscando tus sucursales…</p>
        } @else if (!permitidas()!.length) {
          <p class="ro-nota">No tienes sucursal para recibir. Pide a Sistemas que te asigne la tuya.</p>
        } @else {
          <ul class="ro-lista">
            @for (s of permitidas(); track s.codigo) {
              <li><button type="button" class="ro-row" (click)="elegirSucursal(s.codigo)"><span class="ro-row-t">{{ s.nombre }}</span></button></li>
            }
          </ul>
        }
      } @else if (!folio()) {
        <!-- Paso 1: qué orden trae el camión. -->
        <header class="ro-hd">
          <button type="button" class="ro-back" aria-label="Volver al menú de Entradas" (click)="volver.emit()">←</button>
          <div class="ro-id">
            <h2 class="ro-t">Recibir compra</h2>
            <p class="ro-sub">{{ nombreSucursal() }} · órdenes de compra abiertas</p>
          </div>
        </header>
        @if (avisoPc(); as a) { <p class="ro-pc" [class.ro-pc-no]="a.falta"><i class="pi pi-print" aria-hidden="true"></i> {{ a.texto }}</p> }
        @if (imprimeAqui) {
          <div class="ro-sec ro-rollo">
            <span class="ro-pc">Rollo puesto en la TSC</span>
            <app-segmented [options]="rollosDeCaja" [value]="rollo()" (valueChange)="elegirRollo($any($event))" ariaLabel="Rollo puesto en la TSC" />
          </div>
        }
        @if (ultimaTanda(); as t) {
          <div class="ro-sec ro-tanda">
            <span class="ro-falta"><i class="pi pi-print" aria-hidden="true"></i> {{ t.etiquetas.length }} {{ t.etiquetas.length === 1 ? 'etiqueta' : 'etiquetas' }} de {{ t.nombre }}</span>
            <button pButton type="button" size="small" [text]="true" severity="secondary" (click)="reimprimir()">Reimprimir</button>
          </div>
        }
        <app-scan-field
          [valor]="buscar()" (valorChange)="buscar.set($event)" (enter)="abrirBuscado()"
          etiqueta="Folio de la orden o proveedor" placeholder="Folio de la orden o proveedor"
          [conCamara]="false" [refocoTick]="refoco()"
          [visibles]="ocsVisibles().length" [total]="ocs()?.ocs?.length ?? 0" />
        @if (cargandoOcs()) {
          <p class="ro-nota">Buscando las órdenes abiertas…</p>
        } @else if (errorOcs(); as e) {
          <div class="ro-mal" role="alert">
            <p class="ro-mal-t">No se pudieron cargar las órdenes</p>
            <p>{{ e }}</p>
            <button pButton type="button" size="small" [outlined]="true" (click)="cargarOcs()">Reintentar</button>
          </div>
        } @else if (ocs(); as r) {
          @if (!ocsVisibles().length) {
            <p class="ro-nota">
              @if (buscar().trim()) { Ninguna orden abierta coincide. Si tienes el folio completo, oprime Enter para abrirla. }
              @else { No hay órdenes de compra abiertas en {{ nombreSucursal() }}. }
            </p>
          } @else {
            <ul class="ro-lista">
              @for (o of ocsVisibles(); track o.folio) {
                <li>
                  <button type="button" class="ro-row ro-row-oc" (click)="abrirOc(o.folio)">
                    <span class="ro-row-t">{{ o.proveedor_nombre || 'Sin proveedor' }}</span>
                    <span class="ro-row-n">{{ o.recibidos ? o.recibidos + ' de ' + o.productos + ' productos' : 'Sin recibir' }}</span>
                    <span class="ro-row-s">OC {{ o.folio }} · {{ fecha(o.doc_date) }}{{ o.recibidos ? '' : ' · ' + o.productos + (o.productos === 1 ? ' producto' : ' productos') }}</span>
                  </button>
                </li>
              }
            </ul>
            @if (r.has_more) {
              <p class="ro-nota">Se muestran las {{ r.tope }} más recientes. Escribe el folio para abrir otra.</p>
            }
          }
        }
      } @else {
        <!-- Paso 2: la orden abierta. Arriba, de qué camión es; el escaneo, con el foco. -->
        <header class="ro-hd">
          <button type="button" class="ro-back" aria-label="Volver a las órdenes" (click)="cerrarOc()">←</button>
          <div class="ro-id">
            <h2 class="ro-t">{{ detalle()?.proveedor_nombre || 'Sin proveedor' }}</h2>
            <p class="ro-sub"><span class="ro-mono">OC {{ folio() }}</span> · {{ nombreSucursal() }}</p>
            @if (tambienReciben(); as otros) {
              <p class="ro-otros"><i class="pi pi-users" aria-hidden="true"></i> También recibe: {{ otros }}</p>
            }
          </div>
        </header>

        @if (confirmandoSalida()) {
          <div class="ro-aviso" role="alertdialog" aria-label="Salir sin guardar">
            <p class="ro-aviso-t">Lo escaneado no se ha guardado</p>
            <p>{{ enCarreta().length === 1 ? '1 producto queda' : enCarreta().length + ' productos quedan' }} en este equipo: al volver a esta orden siguen aquí.</p>
            <div class="ro-sec">
              <button pButton type="button" size="small" (click)="confirmandoSalida.set(false); guardarTodo()">Guardar todo</button>
              <button pButton type="button" size="small" severity="secondary" [outlined]="true" (click)="cerrarOc(true)">Salir</button>
            </div>
          </div>
        }

        @if (errorOc(); as e) {
          <div class="ro-mal" role="alert">
            <p class="ro-mal-t">No se pudo cargar la orden</p>
            <p>{{ e }}</p>
            <button pButton type="button" size="small" [outlined]="true" (click)="cargarOc()">Reintentar</button>
          </div>
        }

        @if (cerrada(); as c) {
          <!-- [PQ.112.6] Cerrada: ya no se escanea; lo que sigue es la orden de entrada en Kepler. -->
          <section class="ro-cerrada" aria-labelledby="ro-cerrada-t">
            <p id="ro-cerrada-t" class="ro-aviso-t"><i class="pi pi-lock" aria-hidden="true"></i> Recepción cerrada</p>
            <p>{{ c.cerrada_por }} · {{ hora(c.cerrada_at) }}</p>
            <p>{{ textoDelCierre(c) }}</p>
          </section>
        } @else {
          @if (avisoPc(); as a) { <p class="ro-pc" [class.ro-pc-no]="a.falta"><i class="pi pi-print" aria-hidden="true"></i> {{ a.texto }}</p> }
          <!-- Sólo lector (como en la carga de traspaso): el campo se vacía al leer, y en el equipo de mano la siguiente caja no se pega a la anterior. -->
          <app-scan-field [soloLector]="true"
            [valor]="escaneo()" (valorChange)="escaneo.set($event)" (enter)="leer()"
            [etiqueta]="enCurso() ? 'Escanea la siguiente caja' : 'Escanea la primera caja'"
            [placeholder]="enCurso() ? 'Escanea la siguiente caja' : 'Escanea la primera caja'"
            [refocoTick]="refoco()" (sinCamara)="avisarSinCamara($event)" />
          @if (errorLectura(); as e) { <p class="ro-error" role="alert">{{ e }}</p> }
        }

        <p class="ro-vivo" aria-live="polite">{{ anuncio() }}</p>

        @if (ultimaTanda(); as t) {
          <!-- [PQ.112.13] E2b: las etiquetas salen solas al guardar cada producto; aquí, volver a sacarlas si la hoja se atoró. -->
          <div class="ro-sec ro-tanda">
            <span class="ro-falta"><i class="pi pi-print" aria-hidden="true"></i> {{ t.etiquetas.length }} {{ t.etiquetas.length === 1 ? 'etiqueta' : 'etiquetas' }} de {{ t.nombre }}</span>
            <button pButton type="button" size="small" [text]="true" severity="secondary" (click)="reimprimir()">Reimprimir</button>
          </div>
        }

        @if (aviso(); as a) {
          <section class="ro-aviso" role="alertdialog" [attr.aria-label]="tituloAviso(a)">
            @switch (a.tipo) {
              @case ('caja') {
                <p class="ro-aviso-t"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> Esta caja ya se recibió</p>
                @if (a.caja; as c) {
                  <p>Caja {{ c.consecutivo }} de {{ c.nombre || c.sku }}{{ c.oc_folio ? ' · OC ' + c.oc_folio : '' }}{{ c.registrada_por ? ' · la registró ' + c.registrada_por : '' }}{{ c.estado === 'anulada' ? ' · anulada' : '' }}. No se cuenta otra vez.</p>
                } @else {
                  <p>El número {{ a.numero }} no es de una caja registrada. No se cuenta.</p>
                }
                <button pButton type="button" size="small" [outlined]="true" (click)="cerrarAviso()">Seguir escaneando</button>
              }
              @case ('desconocido') {
                <p class="ro-aviso-t">Código sin producto · <span class="ro-mono">{{ a.codigo }}</span></p>
                <p>Kepler no lo conoce. ¿Qué producto de la orden es? Compras lo confirma después.</p>
                <ul class="ro-lista ro-elige">
                  @for (p of detalle()?.productos ?? []; track p.sku) {
                    <li><button type="button" class="ro-row" [disabled]="ligando()" (click)="ligar(a.codigo, p)">
                      <span class="ro-row-t">{{ p.nombre || p.sku }}</span><span class="ro-row-s">SKU {{ p.sku }}</span>
                    </button></li>
                  }
                </ul>
                <button pButton type="button" size="small" [text]="true" severity="secondary" (click)="cerrarAviso()">Apartar la caja</button>
              }
              @case ('ambiguo') {
                <p class="ro-aviso-t">Este código es de varios productos</p>
                <p>¿Cuál es?</p>
                <ul class="ro-lista ro-elige">
                  @for (c of a.candidatos; track c.sku) {
                    <li><button type="button" class="ro-row" (click)="elegirCandidato(a.codigo, c.sku, c.nombre)">
                      <span class="ro-row-t">{{ c.nombre || c.sku }}</span><span class="ro-row-s">SKU {{ c.sku }}</span>
                    </button></li>
                  }
                </ul>
                <button pButton type="button" size="small" [text]="true" severity="secondary" (click)="cerrarAviso()">Cancelar</button>
              }
            }
          </section>
        }

        @if (otrosEnCarreta().length) {
          <!-- La carreta: lo escaneado de otros productos, todavía sin guardar. Se guarda en este equipo. -->
          <section class="ro-carreta" aria-labelledby="ro-carreta-t">
            <div class="ro-sec ro-tanda">
              <h3 id="ro-carreta-t" class="ro-bloque-t">También en la carreta, sin guardar · {{ otrosEnCarreta().length }}</h3>
              <button pButton type="button" size="small" [outlined]="true" [disabled]="guardando()" (click)="guardarTodo()">Guardar todo ({{ enCarreta().length }})</button>
            </div>
            <ul class="ro-prods">
              @for (x of otrosEnCarreta(); track x.llave) {
                <li>
                  <button type="button" class="ro-row ro-carro" (click)="traerAlFrente(x.llave)" [attr.aria-label]="'Traer al frente ' + (x.nombre || x.sku)">
                    <span class="ro-row-t">{{ x.nombre || x.sku }}</span>
                    <span class="ro-prod-n">{{ resumenEnCarreta(x).cantidad }}</span>
                    @if (resumenEnCarreta(x).falta; as f) { <span class="ro-row-s ro-falta">{{ f }}</span> }
                  </button>
                </li>
              }
            </ul>
          </section>
        }

        @if (enCurso(); as p) {
          <!-- El producto al frente: lo escaneado todavía sin guardar. -->
          <section class="ro-curso" aria-labelledby="ro-curso-t">
            <h3 id="ro-curso-t" class="ro-curso-t">{{ p.nombre || p.sku }}</h3>
            <p class="ro-curso-s">
              SKU {{ p.sku }}@if (textoCaja(p.caja, p.unidad_base); as c) { · {{ c }} }
            </p>
            @if (p.fuera_de_oc) { <p class="ro-marca"><i class="pi pi-info-circle" aria-hidden="true"></i> No viene en esta orden: se registra y se marca</p> }
            @if (p.liga_pendiente) { <p class="ro-marca"><i class="pi pi-clock" aria-hidden="true"></i> Código ligado, pendiente de Compras</p> }

            @if (porKilo()) {
              <label class="ro-campo">
                <span>Kilos recibidos</span>
                <input class="ro-in" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done"
                  [value]="p.kilos" (beforeinput)="porEntrar($any($event))" (input)="cambiar({ kilos: $any($event.target).value })"
                  (keydown.enter)="alEnterCantidad('kilos', $any($event.target))" />
              </label>
            } @else {
              @if (p.solo_piezas) {
                <p class="ro-marca"><i class="pi pi-info-circle" aria-hidden="true"></i> Kepler no dice cuánto trae su caja: escribe el total que llegó, sin contar cajas. No lleva etiqueta.</p>
              } @else {
                <p class="ro-cuenta"><b>{{ cajasARegistrar(p) }}</b> {{ cajasARegistrar(p) === 1 ? 'caja' : 'cajas' }}
                  @if (p.totalTecleado && p.totalTecleado > p.cajas.length) { <small>total escrito</small> }
                </p>
                @if (muestraFecha()) {
                  <app-campo-fecha [mes]="mesActual()" [de]="p.llave + ':' + (cajaEditada() ?? '')"
                    [etiqueta]="cajaEditada() != null ? 'Caducidad de la caja ' + (cajaEditada()! + 1) : 'Caducidad'"
                    (anotado)="anotar($event)" (pendiente)="fechaAMedias.set($event)" (leido)="leerCodigo($event)" />
                }
                @if (cajasPorConfirmar(p); as n) {
                  <!-- Cambió la fecha con cajas ya escaneadas: o estaba mal, o vienen dos. Sin contestar no se guarda. -->
                  <div class="ro-aviso" role="group" aria-label="Fecha de las cajas ya escaneadas">
                    <p>{{ n === 1 ? '1 caja ya escaneada dice' : n + ' cajas ya escaneadas dicen' }} <b>{{ textoPorConfirmar(p) }}</b>.</p>
                    <div class="ro-sec">
                      <button pButton type="button" class="ro-toque" size="small" [outlined]="true" (click)="confirmar(true)">{{ n === 1 ? 'Cambiarla' : 'Cambiarlas' }} a {{ textoMes(p.mesPropuesto) }}</button>
                      <button pButton type="button" class="ro-toque" size="small" [text]="true" severity="secondary" (click)="confirmar(false)">{{ n === 1 ? 'Dejarla' : 'Dejarlas' }} así</button>
                    </div>
                  </div>
                }
              }

              @if (p.cajas.length) {
                <ul class="ro-cajas" aria-label="Cajas escaneadas">
                  @for (c of p.cajas; track $index) {
                    <li>
                      <button type="button" class="ro-caja" [class.ro-caja-sel]="cajaEditada() === $index" [class.ro-caja-falta]="c.mes === undefined"
                        [attr.aria-label]="'Caja ' + ($index + 1) + ', ' + textoMes(c.mes) + '. Cambiar su caducidad'"
                        (click)="editarCaja($index)">
                        <span>Caja {{ $index + 1 }}</span><b>{{ textoMes(c.mes) }}</b>
                      </button>
                    </li>
                  }
                </ul>
              }

              @if (p.totalTecleado != null) {
                <label class="ro-campo">
                  <span>Total de cajas{{ p.cajas.length === 1 ? ', con la ya escaneada' : p.cajas.length ? ', con las ' + p.cajas.length + ' ya escaneadas' : '' }}</span>
                  <input class="ro-in" data-campo="total" type="text" inputmode="numeric" autocomplete="off"
                    [value]="p.totalTecleado || ''" (beforeinput)="porEntrar($any($event))" (keydown.enter)="alEnterCantidad('total', $any($event.target))" (input)="cambiarTotal($any($event.target).value)" />
                </label>
              }

              <label class="ro-campo">
                <span>{{ rotuloSueltas(p) }}{{ p.solo_piezas ? '' : ' (opcional)' }}</span>
                <input class="ro-in" data-campo="sueltas" type="text" inputmode="numeric" autocomplete="off"
                  [value]="p.sueltas ?? ''" (beforeinput)="porEntrar($any($event))" (keydown.enter)="alEnterCantidad('sueltas', $any($event.target))"
                  (input)="cambiarSueltas($any($event.target).value)" />
              </label>
              @if (p.sueltas && !p.solo_piezas && !muestraFecha()) { <p class="ro-falta">Lo que va sin caja no lleva etiqueta ni caducidad.</p> }

              @if (!p.solo_piezas) {
              <div class="ro-sec">
                @if (p.sin_codigo && p.totalTecleado == null) {
                  <button pButton type="button" class="ro-toque" size="small" [outlined]="true" (click)="sumarSinCodigo()">Sumar caja</button>
                }
                @if (p.cajas.length === 1 && p.totalTecleado == null) {
                  <button pButton type="button" class="ro-toque" size="small" [text]="true" severity="secondary" (click)="soloPiezas()">Llegaron sólo piezas</button>
                } @else if (p.cajas.length) {
                  <button pButton type="button" class="ro-toque" size="small" [text]="true" severity="secondary" (click)="quitarCaja()">Quitar última caja</button>
                }
                @if (p.totalTecleado == null) {
                  <button pButton type="button" class="ro-toque" size="small" [text]="true" severity="secondary" (click)="teclearTotal()">Escribir el total</button>
                } @else {
                  <button pButton type="button" class="ro-toque" size="small" [text]="true" severity="secondary" (click)="cambiar({ totalTecleado: null })">Seguir escaneando</button>
                }
              </div>
              }
            }

            @if (errorGuardar(); as e) { <p class="ro-error" role="alert">{{ e }}</p> }

            <div class="ro-pie">
              @if (motivoNoGuarda(); as m) { <p class="ro-falta">{{ m }}</p> }
              <button pButton type="button" class="ro-principal" [loading]="guardando()"
                [disabled]="!!motivoNoGuarda() || guardando()" (click)="guardar()">{{ textoGuardar() }}</button>
              @if (confirmandoDescarte()) {
                <div class="ro-sec">
                  <span class="ro-falta">Lo escaneado de este producto se pierde.</span>
                  <button pButton type="button" size="small" severity="secondary" [outlined]="true" (click)="descartar(true)">Descartar</button>
                  <button pButton type="button" size="small" [text]="true" severity="secondary" (click)="confirmandoDescarte.set(false)">Seguir aquí</button>
                </div>
              } @else {
                <button pButton type="button" size="small" [text]="true" severity="secondary" (click)="descartar(false)">Descartar este producto</button>
              }
            </div>
          </section>
        }

        @if (detalle(); as d) {
          <section class="ro-bloque" aria-labelledby="ro-prod-t">
            <h3 id="ro-prod-t" class="ro-bloque-t">Productos de la orden · {{ conAlgo() }} de {{ d.productos.length }} con algo recibido</h3>
            @if (!cerrada()) { <p class="ro-falta">¿No trae código de barras? Toca el producto para recibirlo.</p> }
            <ul class="ro-prods">
              @for (p of d.productos; track p.sku) {
                <li>
                  <button type="button" class="ro-prod ro-tocar" [disabled]="!!cerrada() || leyendo()" (click)="recibirSinCodigo(p)">
                    <span class="ro-prod-t">{{ p.nombre || p.sku }}</span>
                    <span class="ro-prod-n" [class.ro-gris]="!textoRecibido(p)">{{ textoRecibido(p) || '—' }}</span>
                    <span class="ro-row-s">SKU {{ p.sku }}{{ p.unidad_pedida ? ' · se pide en ' + unidad(p.unidad_pedida) : '' }}</span>
                  </button>
                </li>
              }
            </ul>
            @if (d.fuera_de_oc.length) {
              <h3 class="ro-bloque-t">No venían en la orden · {{ d.fuera_de_oc.length }}</h3>
              <ul class="ro-prods">
                @for (p of d.fuera_de_oc; track p.sku) {
                  <li class="ro-prod">
                    <span class="ro-prod-t">{{ p.nombre || p.sku }}</span>
                    <span class="ro-prod-n">{{ textoRecibido(p) || '—' }}</span>
                    <span class="ro-row-s">SKU {{ p.sku }}</span>
                  </li>
                }
              </ul>
            }
          </section>
        }

        @if (recibido(); as r) {
          <section class="ro-bloque" aria-labelledby="ro-rec-t">
            <h3 id="ro-rec-t" class="ro-bloque-t">Lo recibido · {{ r.total }}</h3>
            @if (!r.renglones.length) {
              <p class="ro-nota">Todavía nada. Escanea la primera caja.</p>
            } @else {
              <ul class="ro-prods">
                @for (x of r.renglones; track x.id) {
                  <li class="ro-prod" [class.ro-anulado]="x.estado === 'anulada'">
                    <span class="ro-prod-t">{{ x.nombre || x.sku }}</span>
                    <span class="ro-prod-n">{{ cantidadRenglon(x) }}</span>
                    <span class="ro-row-s">{{ x.recibido_por }} · {{ hora(x.recibido_at) }}{{ x.conteo === 'tecleado' ? ' · total escrito' : '' }}{{ x.fuera_de_oc ? ' · no venía en la orden' : '' }}</span>
                    @if (x.estado !== 'anulada' && x.cajas > 0) { <span class="ro-row-s ro-motivo">{{ textoCaducidades(x) }}</span> }
                    @if (x.estado === 'anulada') {
                      <span class="ro-row-s ro-der">Anulado por {{ x.anulada_por }}</span>
                      <span class="ro-row-s ro-motivo">{{ x.anulada_motivo }}</span>
                    } @else {
                      <span class="ro-acts">
                        @if (x.cajas > 0) {
                          <button type="button" class="ro-etq" [disabled]="!!etiquetando()" (click)="etiquetasDe(x)">
                            <i class="pi pi-print" aria-hidden="true"></i> {{ etiquetando() === x.id ? 'Mandando…' : 'Etiquetas' }}
                          </button>
                        }
                        @if (x.puede_anular && !cerrada() && x.caducidades?.length) {
                          <button type="button" class="ro-etq" (click)="pedirCorreccion(x)">Corregir fecha</button>
                        }
                        @if (x.puede_anular && !cerrada()) {
                          <button type="button" class="ro-anular" (click)="pedirAnular(x)">Anular</button>
                        }
                      </span>
                    }
                  </li>
                }
              </ul>
              @if (r.has_more) { <p class="ro-nota">Se muestran los {{ r.tope }} más recientes de {{ r.total }}.</p> }
            }
          </section>
        }

        @if (!cerrada() && !enCarreta().length && hayRecibido()) {
          <button pButton type="button" class="ro-principal ro-cerrar" (click)="abrirCierre()">Cerrar recepción</button>
        }
      }

      <!-- [PQ.112.6] Antes de cerrar: lo recibido contra el vale de Kepler, renglón por renglón (DR29). -->
      <p-dialog [visible]="revisandoCierre()" (visibleChange)="!$event && salirDelCierre()" [modal]="true" [draggable]="false"
        header="Cerrar recepción" [style]="{ width: '34rem' }">
        @if (cierreVista(); as v) {
          <p class="ro-dlg">
            @if (v.vale) { <span class="ro-mono">Vale {{ v.vale.folio }}</span> de Kepler · OC {{ v.folio }} }
            @else if (!v.vales) { Recepción todavía no captura el vale de la OC {{ v.folio }} en Kepler, o tarda unos minutos en verse. }
            @else { OC {{ v.folio }} · {{ v.vales }} vales en Kepler }
          </p>
          <ul class="ro-prods" aria-label="Lo recibido contra el vale">
            @for (x of v.renglones; track x.sku) {
              <li class="ro-prod">
                <span class="ro-prod-t">{{ nombreEnElCierre(x) }}</span>
                <span class="ro-prod-n">{{ cantidadConUnidad(x.recibido, x.unidad_base) }}</span>
                <span class="ro-row-s">{{ textoDelVale(x, !!v.vale) }}</span>
                @if (v.vale) {
                  <span class="ro-row-s ro-der" [class.ro-no-cuadra]="!x.cuadra">
                    <i class="pi" [class.pi-check]="x.cuadra" [class.pi-exclamation-triangle]="!x.cuadra" aria-hidden="true"></i>
                    {{ x.cuadra ? 'Cuadra' : 'No cuadra' }}
                  </span>
                }
              </li>
            }
          </ul>
          @if (diferenciasSinRenglon().length) {
            <ul class="ro-difs" aria-label="Diferencias con el vale">
              @for (d of diferenciasSinRenglon(); track $index) { <li>{{ d }}</li> }
            </ul>
          }
          @if (planCierre(); as p) { <p class="ro-dlg">{{ p.consecuencia }} Después ya no se registra, ni se anula, ni se corrige nada.</p> }
        } @else if (cargandoCierre()) {
          <p class="ro-nota">Buscando el vale en Kepler…</p>
        }
        @if (errorCierre(); as e) { <p class="ro-error" role="alert">{{ e }}</p> }
        <ng-template #footer>
          <button pButton type="button" [text]="true" severity="secondary" (click)="salirDelCierre()">Seguir recibiendo</button>
          @if (errorCierre() && !cierreVista()) {
            <button pButton type="button" [outlined]="true" (click)="cargarCierre(false)">Reintentar</button>
          } @else {
            <button pButton type="button" [loading]="cerrando()" [disabled]="!planCierre()?.sePuede || cerrando() || cargandoCierre()"
              (click)="cerrarRecepcion()">{{ planCierre()?.boton ?? 'Cerrar recepción' }}</button>
          }
        </ng-template>
      </p-dialog>

      <!-- La fecha de lo ya guardado se anotó mal: se corrige sin anular las cajas (Padre Hidalgo, 2026-12-24). -->
      <p-dialog [visible]="!!corrigiendo()" (visibleChange)="!$event && salirDeCorregir()" [modal]="true" [draggable]="false"
        [header]="'Corregir fecha de ' + (corrigiendo()?.nombre || corrigiendo()?.sku || '')" [style]="{ width: '28rem' }">
        @if (corrigiendo(); as x) {
          @if ((x.caducidades?.length ?? 0) > 1) {
            <p class="ro-dlg">¿Qué cajas están mal?</p>
            <ul class="ro-lista ro-cuales">
              @for (g of x.caducidades; track g.caducidad) {
                <li><button type="button" class="ro-row" [class.ro-caja-sel]="fechaMala() === g.caducidad" [attr.aria-pressed]="fechaMala() === g.caducidad"
                  (click)="fechaMala.set(g.caducidad)">
                  <span class="ro-row-t">{{ textoCaducidad(g.caducidad) }}</span><span class="ro-row-n">{{ g.cajas }} {{ g.cajas === 1 ? 'caja' : 'cajas' }}</span>
                </button></li>
              }
            </ul>
          }
          @if (grupoMalo(); as g) {
            <app-campo-fecha [mes]="fechaBuena()" [de]="x.id" etiqueta="Fecha correcta" (anotado)="fechaBuena.set($event)" (pendiente)="buenaAMedias.set($event)" />
            <p class="ro-dlg ro-antes">
              {{ g.cajas }} {{ g.cajas === 1 ? 'caja' : 'cajas' }} de <b>{{ textoCaducidad(g.caducidad) }}</b>
              @if (fechaBuena() !== undefined) { a <b>{{ textoMes(fechaBuena()) }}</b>. {{ avisoPc()?.falta ? 'Sus etiquetas nuevas se sacan con «Etiquetas», con la PC abierta' : 'Salen sus etiquetas nuevas' }}: tira las anteriores. }
            </p>
          }
          @if (errorCorregir(); as e) { <p class="ro-error" role="alert">{{ e }}</p> }
        }
        <ng-template #footer>
          <button pButton type="button" [text]="true" severity="secondary" (click)="salirDeCorregir()">Cancelar</button>
          <button pButton type="button" [loading]="corrigiendoAhora()" [disabled]="!sePuedeCorregir() || corrigiendoAhora()" (click)="corregirFecha()">Corregir fecha</button>
        </ng-template>
      </p-dialog>

      <p-dialog [visible]="!!anulando()" (visibleChange)="!$event && anulando.set(null)" [modal]="true" [draggable]="false"
        [header]="'Anular ' + (anulando()?.nombre || anulando()?.sku || '')" [style]="{ width: '28rem' }">
        @if (anulando(); as x) {
          <p class="ro-dlg">{{ cantidadRenglon(x) }} · lo registró {{ x.recibido_por }}. Sus cajas quedan anuladas; no se borra nada.</p>
          <label class="ro-campo">
            <span>¿Por qué?</span>
            <textarea class="ro-in" rows="2" maxlength="300" [value]="motivoAnular()" (input)="motivoAnular.set($any($event.target).value)"></textarea>
          </label>
          @if (errorAnular(); as e) { <p class="ro-error" role="alert">{{ e }}</p> }
        }
        <ng-template #footer>
          <button pButton type="button" [text]="true" severity="secondary" (click)="anulando.set(null)">Cancelar</button>
          <button pButton type="button" severity="danger" [outlined]="true" [loading]="anulandoAhora()"
            [disabled]="!motivoAnular().trim() || anulandoAhora()" (click)="anular()">Anular</button>
        </ng-template>
      </p-dialog>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .ro { display: flex; flex-direction: column; gap: var(--sp-3); padding-bottom: var(--sp-6); }
    .ro-hd { display: flex; align-items: flex-start; gap: var(--sp-2); }
    .ro-back {
      flex: 0 0 auto; width: max(2.75rem, var(--tap-min)); height: max(2.75rem, var(--tap-min)); cursor: pointer; font: inherit;
      background: var(--card-bg); color: var(--text-main); border: 1px solid var(--border-color); border-radius: var(--r-sm);
    }
    .ro-id { flex-grow: 1; min-width: 0; }
    .ro-t { margin: 0; font-size: var(--fs-h2); font-weight: var(--fw-black); letter-spacing: -0.01em; overflow-wrap: anywhere; }
    .ro-sub { margin: 2px 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ro-otros { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-main); }
    .ro-mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .ro-nota { margin: 0; padding: var(--sp-2) 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ro-vivo { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
    .ro-mal {
      display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-2); padding: var(--sp-3);
      border-radius: var(--r-md); background: var(--bad-soft-bg); color: var(--bad-soft-fg); font-size: var(--fs-sm);
    }
    .ro-mal p { margin: 0; }
    .ro-mal-t { font-weight: var(--fw-bold); }
    .ro-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .ro-row {
      display: grid; grid-template-columns: 1fr auto; gap: 2px var(--sp-2); align-items: baseline;
      width: 100%; min-height: max(2.75rem, var(--tap-min)); padding: var(--sp-2) var(--sp-3); text-align: left; cursor: pointer;
      background: var(--card-bg); color: var(--text-main); border: 1px solid var(--border-color); border-radius: var(--r-md); font: inherit;
    }
    .ro-row:hover { border-color: var(--action); }
    .ro-row:disabled { opacity: .6; cursor: progress; }
    .ro-row-t { font-size: var(--fs-body); font-weight: var(--fw-bold); overflow-wrap: anywhere; }
    .ro-row-n { font-size: var(--fs-sm); font-weight: var(--fw-bold); font-variant-numeric: tabular-nums; text-align: right; }
    .ro-row-s { font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ro-der { text-align: right; }
    .ro-aviso {
      display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3);
      border: 2px solid var(--text-main); border-radius: var(--r-md); background: var(--card-bg);
    }
    .ro-aviso p { margin: 0; font-size: var(--fs-sm); }
    .ro-aviso .ro-aviso-t { font-size: var(--fs-lg); font-weight: var(--fw-black); }
    .ro-elige { max-height: 40vh; overflow-y: auto; }
    .ro-curso {
      display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-3);
      border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg);
    }
    .ro-curso-t { margin: 0; font-size: var(--fs-h2); font-weight: var(--fw-black); overflow-wrap: anywhere; }
    .ro-curso-s { margin: -8px 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ro-marca { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--text-main); }
    .ro-cuenta { margin: 0; font-size: var(--fs-lg); color: var(--text-muted); }
    .ro-cuenta b { font-size: var(--fs-display); font-weight: var(--fw-black); color: var(--text-main); font-variant-numeric: tabular-nums; }
    .ro-campo { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); }
    .ro-in {
      min-height: max(2.75rem, var(--tap-min)); padding: 0 var(--sp-3); font: inherit; font-size: var(--fs-lg); color: var(--text-main);
      background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md);
    }
    textarea.ro-in { padding: var(--sp-2) var(--sp-3); font-size: var(--fs-body); }
    .ro-in:focus-visible, .ro-row:focus-visible, .ro-caja:focus-visible, .ro-tocar:focus-visible, .ro-back:focus-visible, .ro-anular:focus-visible, .ro-etq:focus-visible {
      outline: 2px solid var(--focus-ring); outline-offset: 2px;
    }
    .ro-toque { min-height: max(2.75rem, var(--tap-min)); }
    .ro-cuales { margin-bottom: var(--sp-3); }
    .ro-antes { margin-top: var(--sp-3); }
    .ro-cajas { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr)); gap: var(--sp-1); }
    .ro-caja {
      width: 100%; min-height: max(2.75rem, var(--tap-min)); display: flex; flex-direction: column; align-items: flex-start; gap: 0;
      padding: var(--sp-1) var(--sp-2); font: inherit; font-size: var(--fs-xs); color: var(--text-muted); cursor: pointer;
      background: var(--surface-ground); border: 1px solid var(--border-color); border-radius: var(--r-sm);
    }
    .ro-caja b { font-size: var(--fs-sm); color: var(--text-main); }
    .ro-caja-sel { border: 2px solid var(--text-main); }
    .ro-caja-falta b { color: var(--bad-fg); }
    .ro-sec { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
    .ro-tanda { justify-content: space-between; }
    .ro-carro { width: 100%; text-align: left; }
    .ro-carreta .ro-bloque-t { margin: 0; }
    .ro-pc { margin: 0; padding: var(--sp-1) 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ro-pc-no { color: var(--warn-soft-fg); font-weight: var(--fw-medium); }
    .ro-pie {
      position: sticky; bottom: 0; display: flex; flex-direction: column; gap: var(--sp-2);
      padding: var(--sp-2) 0 calc(var(--sp-2) + env(safe-area-inset-bottom)); background: var(--card-bg);
      border-top: 1px solid var(--border-color);
    }
    .ro-principal { width: 100%; min-height: 52px; justify-content: center; }
    .ro-falta { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ro-error { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--bad-fg); }
    .ro-bloque { display: flex; flex-direction: column; gap: var(--sp-2); }
    .ro-bloque-t { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--text-muted); }
    .ro-prods { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
    .ro-prod {
      display: grid; grid-template-columns: 1fr auto; gap: 2px var(--sp-2); align-items: baseline;
      padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color);
    }
    .ro-tocar { width: 100%; min-height: max(2.75rem, var(--tap-min)); font: inherit; text-align: left; color: inherit; background: none; border-width: 0 0 1px; cursor: pointer; }
    .ro-tocar:hover:enabled { background: var(--overlay-hover); }
    .ro-tocar:disabled { cursor: default; }
    .ro-prod-t { font-size: var(--fs-body); overflow-wrap: anywhere; }
    .ro-prod-n { font-size: var(--fs-body); font-weight: var(--fw-bold); font-variant-numeric: tabular-nums; text-align: right; }
    .ro-gris { color: var(--text-faint); font-weight: var(--fw-regular); }
    .ro-anulado .ro-prod-t, .ro-anulado .ro-prod-n { color: var(--text-faint); text-decoration: line-through; }
    .ro-motivo { grid-column: 1 / -1; }
    .ro-acts { grid-column: 1 / -1; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--sp-2); }
    .ro-anular, .ro-etq {
      grid-column: 2; justify-self: end; min-height: max(2.75rem, var(--tap-min)); padding: 0 var(--sp-3); cursor: pointer;
      font: inherit; font-size: var(--fs-sm); color: var(--text-muted); background: none; border: 1px solid var(--border-color); border-radius: var(--r-sm);
    }
    .ro-dlg { margin: 0 0 var(--sp-3); font-size: var(--fs-sm); color: var(--text-muted); }
    .ro-cerrada {
      display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-3);
      border: 2px solid var(--text-main); border-radius: var(--r-md); background: var(--card-bg);
    }
    .ro-cerrada p { margin: 0; font-size: var(--fs-sm); }
    .ro-cerrada .ro-aviso-t { font-size: var(--fs-lg); font-weight: var(--fw-black); }
    .ro-cerrar { margin-top: var(--sp-3); }
    .ro-no-cuadra { color: var(--bad-fg); font-weight: var(--fw-bold); }
    .ro-difs { margin: var(--sp-2) 0 var(--sp-3); padding-left: var(--sp-4); font-size: var(--fs-sm); color: var(--text-main); }
  `],
})
export class AndenRecibirOcComponent {
  private readonly api = inject(RecepcionOcService);
  private readonly toast = inject(MessageService, { optional: true });
  private readonly canal = inject(RecepcionEtiquetasSocketService);
  private readonly raiz = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** La sucursal asignada a quien recibe; sin ella, se escoge aquí. */
  readonly sucursalInicial = input<string | null>(null);
  readonly volver = output<void>();

  readonly textoCaja = textoCaja;
  readonly textoRecibido = textoRecibido;
  readonly rotuloSueltas = rotuloSueltas;
  readonly cajasARegistrar = cajasARegistrar;

  private readonly elegida = signal<string | null>(null);
  /** Las sucursales donde puede recibir, según su alcance del área almacén; `null` mientras llegan. */
  readonly permitidas = signal<SucursalParaRecibir[] | null>(null);
  readonly errorSucursales = signal<string | null>(null);
  readonly sucursal = computed(() => sucursalDeEntrada(this.permitidas(), this.sucursalInicial(), this.elegida()));
  /** Las etiquetas del último producto guardado, para reimprimirlas (sólo en la PC, que tiene la TSC). */
  readonly ultimaTanda = signal<{ nombre: string; etiquetas: EtiquetaCajaRecepcion[] } | null>(null);
  readonly imprimeAqui = imprimeEnEsteEquipo();
  /** `[PQ.199]` El rollo de la TSC de esta PC: la etiqueta de caja sale de su tamaño. Se recuerda en esta PC. */
  readonly rollo = signal<RolloDeCaja>(rolloDeCaja());
  readonly rollosDeCaja: SegOption[] = [
    { label: '3 al paso', value: '3x' },
    { label: 'Amarillo 6 × 2.9 cm', value: '60x29' },
    { label: 'Amarillo 5.5 × 2.5 cm', value: '55x25' },
  ];
  /** Envíos que salieron de esta PC (se imprimen con su respuesta) y envíos ya impresos: una vez por llave. */
  private readonly llavesDeAqui = new Set<string>();
  private readonly impresas = new Set<string>();
  /**
   * E2b (DR16): dónde salen las etiquetas. En la PC, que ella las imprime; en el teléfono, si hay una PC abierta con
   * el mismo usuario o qué hacer para que salgan.
   */
  readonly avisoPc = computed<{ texto: string; falta: boolean } | null>(() => {
    const n = this.canal.pcs();
    if (this.imprimeAqui) return n == null ? null : { texto: 'Esta PC imprime tus etiquetas.', falta: false };
    if (n == null) return { texto: 'Buscando tu PC del andén…', falta: false };
    return n > 0
      ? { texto: 'Las etiquetas salen en tu PC del andén.', falta: false }
      : { texto: 'Abre Recibir compra en la PC del andén con tu usuario: ahí salen las etiquetas.', falta: true };
  });
  readonly nombreSucursal = computed(() => warehouseName(this.sucursal()) || 'la sucursal');

  readonly refoco = signal(0);
  readonly anuncio = signal('');

  // ── las órdenes ──
  readonly ocs = signal<OcsParaRecibirResponse | null>(null);
  readonly cargandoOcs = signal(false);
  readonly errorOcs = signal<string | null>(null);
  readonly buscar = signal('');
  readonly ocsVisibles = computed(() => {
    // Filtra lo que trajo el servidor (con su tope declarado): un folio fuera de la lista se abre con Enter.
    return filtrarPorBusqueda(this.ocs()?.ocs ?? [], this.buscar(), (o: OcParaRecibir) => [o.folio, o.proveedor_nombre]);
  });

  // ── la orden abierta ──
  readonly folio = signal<string | null>(null);
  readonly detalle = signal<OcParaRecibirDetalle | null>(null);
  readonly recibido = signal<LoRecibidoEnLaOcResponse | null>(null);
  readonly errorOc = signal<string | null>(null);
  readonly conAlgo = computed(() => (this.detalle()?.productos ?? []).filter((p) => textoRecibido(p)).length);
  readonly tambienReciben = computed(() =>
    (this.recibido()?.recibiendo ?? []).filter((g) => !g.soy_yo).map((g) => g.usuario).join(', ') || null);

  // ── el escaneo y el producto en curso ──
  readonly escaneo = signal('');
  readonly leyendo = signal(false);
  readonly aviso = signal<Aviso | null>(null);
  readonly ligando = signal(false);
  /** Lo escaneado sin guardar, de uno o varios productos (la mercancía puede venir revuelta). Vive también en el equipo. */
  readonly carreta = signal<Carreta>(CARRETA_VACIA);
  /** El producto al frente: el que se escaneó al último o el que se tocó en la carreta. */
  readonly enCurso = computed(() => this.carreta().productos.find((p) => p.llave === this.carreta().activo) ?? null);
  readonly enCarreta = computed(() => this.carreta().productos.filter(tieneAlgo));
  readonly otrosEnCarreta = computed(() => this.enCarreta().filter((p) => p.llave !== this.carreta().activo));
  readonly resumenEnCarreta = resumenEnCarreta;
  private readonly auth = inject(AuthService);
  /** De qué orden es la carreta que está en memoria; sin ella no se escribe en el equipo. */
  private readonly dondeCarreta = signal<{ usuario: string; sucursal: string; folio: string } | null>(null);
  readonly cajaEditada = signal<number | null>(null);
  readonly guardando = signal(false);
  readonly errorGuardar = signal<string | null>(null);
  readonly confirmandoDescarte = signal(false);
  readonly confirmandoSalida = signal(false);
  readonly porKilo = computed(() => { const p = this.enCurso(); return !!p && vaPorKilo(p); });
  /** La fecha es de las cajas: sin ninguna no se pide (lo suelto no la guarda). */
  readonly muestraFecha = computed(() => { const p = this.enCurso(); return !!p && !p.solo_piezas && !vaPorKilo(p) && (p.cajas.length > 0 || p.totalTecleado != null); });
  /** El campo de la fecha tiene algo a medio escribir: guardar ahora usaría la fecha anterior, que ya no es la que se ve. */
  readonly fechaAMedias = linkedSignal<string, boolean>({
    source: () => `${this.enCurso()?.llave}|${this.cajaEditada()}|${this.muestraFecha()}`, computation: () => false,
  });
  readonly motivoNoGuarda = computed(() => {
    const p = this.enCurso();
    const s = this.sucursal();
    if (!p || !s) return null;
    if (this.fechaAMedias()) return 'Termina de escribir la fecha.';
    const r = armarPedido(p, s);
    return r.ok ? null : r.motivo;
  });
  readonly textoGuardar = computed(() => {
    const p = this.enCurso();
    if (!p) return 'Guardar';
    if (vaPorKilo(p)) return 'Guardar kilos';
    const n = cajasARegistrar(p);
    return n ? `Guardar ${n} ${n === 1 ? 'caja' : 'cajas'}` : 'Guardar';
  });
  /** El mes que muestra el campo: el de la caja que se edita, o el que se propone. */
  readonly mesActual = computed(() => {
    const p = this.enCurso();
    const i = this.cajaEditada();
    if (!p) return undefined;
    return i != null ? p.cajas[i]?.mes : p.mesPropuesto;
  });
  readonly cajasPorConfirmar = cajasPorConfirmar;
  /** Lo que falló al leer un código: va junto al campo de escaneo, haya o no un producto al frente. */
  readonly errorLectura = signal<string | null>(null);
  /** Lo que disparó el lector mientras el servidor contestaba. */
  private enEspera: string[] = [];
  private readonly rafaga = new RafagaDelLector();

  // ── cerrar la recepción ([PQ.112.6]) ──
  readonly textoDelCierre = textoDelCierre;
  readonly textoDelVale = textoDelVale;
  readonly cantidadConUnidad = cantidadConUnidad;
  readonly cierreVista = signal<CierreDeLaOcResponse | null>(null);
  readonly revisandoCierre = signal(false);
  readonly cargandoCierre = signal(false);
  readonly errorCierre = signal<string | null>(null);
  readonly cerrando = signal(false);
  readonly cerrada = computed(() => this.cierreVista()?.cierre ?? null);
  readonly planCierre = computed(() => { const v = this.cierreVista(); return v ? planDelCierre(v) : null; });
  /** Las diferencias que ningún renglón explica (dos vales abiertos, un producto en dos renglones): los demás ya dicen «No cuadra». */
  readonly diferenciasSinRenglon = computed(() => {
    const v = this.cierreVista();
    if (!v) return [];
    if (!v.vale) return v.diferencias;
    return v.renglones.some((r) => !r.cuadra) ? [] : v.diferencias;
  });
  nombreEnElCierre(x: { sku: string; nombre: string | null }): string {
    return nombreDelRenglon(x, this.detalle()?.productos ?? []);
  }
  readonly hayRecibido = computed(() => (this.recibido()?.renglones ?? []).some((x) => x.estado !== 'anulada'));

  // ── corregir la fecha de lo ya guardado ──
  readonly corrigiendo = signal<RenglonRecibido | null>(null);
  /** La fecha que está mal (la que dicen hoy las cajas); `undefined` hasta escogerla cuando hay varias. */
  readonly fechaMala = signal<string | null | undefined>(undefined);
  readonly fechaBuena = signal<string | null | undefined>(undefined);
  readonly buenaAMedias = signal(false);
  readonly errorCorregir = signal<string | null>(null);
  readonly corrigiendoAhora = signal(false);
  readonly grupoMalo = computed(() => {
    const mala = this.fechaMala();
    return mala === undefined ? null : (this.corrigiendo()?.caducidades ?? []).find((g) => g.caducidad === mala) ?? null;
  });
  readonly sePuedeCorregir = computed(() => {
    const buena = this.fechaBuena();
    const g = this.grupoMalo();
    return !!g && !this.buenaAMedias() && buena !== undefined && (buena === null ? null : finDeMes(buena)) !== g.caducidad;
  });

  // ── anular ──
  readonly anulando = signal<RenglonRecibido | null>(null);
  readonly motivoAnular = signal('');
  readonly errorAnular = signal<string | null>(null);
  readonly anulandoAhora = signal(false);

  constructor() {
    // Lo de las otras personas que reciben la misma orden se refresca solo (DR28).
    const t = setInterval(() => { if (this.folio() && !this.guardando()) void this.cargarOc(true); }, REFRESCO_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
    queueMicrotask(() => void this.cargarSucursales());
    // La carreta se escribe en el equipo con cada cambio: recargar la página o salir de la orden no la pierde.
    effect(() => {
      const c = this.carreta();
      const d = this.dondeCarreta();
      if (!d) return;
      const k = llaveDeCarreta(d.usuario, d.sucursal, d.folio);
      if (c.productos.length) this.escribirEnEquipo(k, aTexto(c));
      else this.borrarDelEquipo(k);
    });
    // E2b: la PC se anuncia como impresora; el teléfono sólo escucha cuántas PC hay.
    this.canal.conectar(this.imprimeAqui);
    const sub = this.canal.etiquetas$.subscribe((e) => this.llegaronEtiquetas(e));
    inject(DestroyRef).onDestroy(() => { sub.unsubscribe(); this.canal.desconectar(); });
  }

  /** En la PC: lo guardado en el teléfono de la misma persona sale aquí, una vez por envío. */
  private llegaronEtiquetas(e: EtiquetasParaLaPc): void {
    const llave = String(e.request_key ?? '').toLowerCase();
    if (!this.imprimeAqui || !e.etiquetas?.length || this.llavesDeAqui.has(llave) || this.impresas.has(llave)) return;
    this.impresas.add(llave);
    this.ultimaTanda.set({ nombre: e.nombre, etiquetas: e.etiquetas });
    imprimirEtiquetasRecepcion(e.etiquetas);
    this.anuncio.set(`${e.etiquetas.length} ${e.etiquetas.length === 1 ? 'etiqueta' : 'etiquetas'} de ${e.nombre}.`);
  }

  async cargarSucursales(): Promise<void> {
    this.errorSucursales.set(null);
    try {
      this.permitidas.set((await firstValueFrom(this.api.sucursales())).sucursales);
      if (this.sucursal()) void this.cargarOcs();
      this.reabrirOrden();
    } catch (e) {
      this.errorSucursales.set(motivoHttp(e as ErrorHttpLike, 'cargar tus sucursales'));
    }
  }

  elegirRollo(r: RolloDeCaja): void {
    recordarRolloDeCaja(r);
    this.rollo.set(rolloDeCaja());
  }

  /** La orden que este equipo tenía abierta (el equipo de mano recargó la página): se vuelve a abrir sola. */
  private reabrirOrden(): void {
    const usuario = this.usuario();
    const s = this.sucursal();
    if (!usuario || !s || this.folio()) return;
    try {
      const x = JSON.parse(this.leerDelEquipo(llaveDeOrdenAbierta(usuario)) ?? 'null') as { sucursal?: unknown; folio?: unknown } | null;
      if (x && x.sucursal === s && typeof x.folio === 'string' && x.folio) this.abrirOc(x.folio);
    } catch {
      /* lo guardado no se entiende: se queda en la lista */
    }
  }

  reimprimir(): void {
    const t = this.ultimaTanda();
    if (t) imprimirEtiquetasRecepcion(t.etiquetas);
  }

  elegirSucursal(codigo: string): void {
    this.elegida.set(codigo);
    void this.cargarOcs();
    this.reabrirOrden();
  }

  async cargarOcs(): Promise<void> {
    const s = this.sucursal();
    if (!s) return;
    this.cargandoOcs.set(true);
    this.errorOcs.set(null);
    try {
      this.ocs.set(await firstValueFrom(this.api.ocs(s)));
    } catch (e) {
      this.errorOcs.set(motivoHttp(e as ErrorHttpLike, 'cargar las órdenes'));
    } finally {
      this.cargandoOcs.set(false);
      this.refoco.update((n) => n + 1);
    }
  }

  abrirBuscado(): void {
    const q = this.buscar().trim();
    if (!q) return;
    const v = this.ocsVisibles();
    if (v.length === 1) return this.abrirOc(v[0].folio);
    const exacta = v.find((o) => o.folio.toLowerCase() === q.toLowerCase());
    this.abrirOc(exacta ? exacta.folio : q);
  }

  abrirOc(folio: string): void {
    this.folio.set(folio);
    this.detalle.set(null);
    this.recibido.set(null);
    this.cierreVista.set(null);
    this.aviso.set(null);
    this.errorLectura.set(null);
    this.enEspera = [];
    // Lo escaneado de esta orden que quedó en el equipo (otra visita, o la página se recargó), y la orden queda recordada.
    const usuario = this.usuario();
    const sucursal = this.sucursal();
    if (usuario && sucursal) {
      this.dondeCarreta.set({ usuario, sucursal, folio });
      this.carreta.set(deTexto(this.leerDelEquipo(llaveDeCarreta(usuario, sucursal, folio))));
      this.escribirEnEquipo(llaveDeOrdenAbierta(usuario), JSON.stringify({ sucursal, folio }));
    } else {
      this.dondeCarreta.set(null);
      this.carreta.set(CARRETA_VACIA);
    }
    void this.cargarOc();
  }

  /** Salir con cajas sin guardar las pierde: se pregunta en la pantalla, con «Guardar» a la mano (ley 13). */
  cerrarOc(confirmado = false): void {
    if (!confirmado && this.hayAlgoSinGuardar()) { this.confirmandoSalida.set(true); return; }
    this.confirmandoSalida.set(false);
    // Primero se suelta la orden: lo escaneado ya está en el equipo y no se debe borrar al vaciar la memoria.
    this.dondeCarreta.set(null);
    const usuario = this.usuario();
    if (usuario) this.borrarDelEquipo(llaveDeOrdenAbierta(usuario));
    this.folio.set(null);
    this.carreta.set(CARRETA_VACIA);
    this.aviso.set(null);
    void this.cargarOcs();
  }

  private hayAlgoSinGuardar(): boolean {
    return this.enCarreta().length > 0;
  }

  private usuario(): string | null {
    const u = this.auth.user?.() as { sub?: unknown; username?: unknown } | null | undefined;
    const x = u?.sub ?? u?.username;
    return typeof x === 'string' || typeof x === 'number' ? String(x) : null;
  }

  private leerDelEquipo(k: string): string | null {
    try { return localStorage.getItem(k); } catch { return null; }
  }

  private escribirEnEquipo(k: string, v: string): void {
    try { localStorage.setItem(k, v); } catch { /* sin almacenamiento: sólo no se recuerda */ }
  }

  private borrarDelEquipo(k: string): void {
    try { localStorage.removeItem(k); } catch { /* sin almacenamiento */ }
  }

  /** Pone el producto (nuevo o cambiado) en la carreta y al frente. */
  private ponerEnCurso(p: ProductoEnCurso): void {
    this.carreta.update((c) => poner(c, p));
  }

  /**
   * Guardado un producto, la pantalla sube al campo de escaneo: el foco ya vuelve solo (el campo es «sólo lector» y lo
   * toma sin mover la pantalla), pero quien guardó seguía viendo el botón de abajo, no lo que sigue.
   */
  private subirAlCampo(): void {
    setTimeout(() => this.raiz.querySelector('app-scan-field')?.scrollIntoView?.({ block: 'start' }), 0);
  }

  traerAlFrente(llave: string): void {
    this.carreta.update((c) => alFrente(c, llave));
    this.cajaEditada.set(null);
    this.errorGuardar.set(null);
    this.refoco.update((n) => n + 1);
  }

  /** Guarda todo lo de la carreta, uno por uno, empezando por el del frente. Lo que no se pudo guardar se queda. */
  async guardarTodo(): Promise<void> {
    for (const p of [...this.enCarreta()]) {
      this.carreta.update((c) => alFrente(c, p.llave));
      if (!(await this.guardar())) return;
    }
  }

  async cargarOc(silencioso = false): Promise<void> {
    const f = this.folio();
    const s = this.sucursal();
    if (!f || !s) return;
    if (!silencioso) this.errorOc.set(null);
    try {
      const [d, r] = await Promise.all([firstValueFrom(this.api.oc(f, s)), firstValueFrom(this.api.recibido(f, s))]);
      if (this.folio() !== f) return;
      this.detalle.set(d);
      this.recibido.set(r);
      this.errorOc.set(null);
    } catch (e) {
      if (!silencioso) this.errorOc.set(motivoHttp(e as ErrorHttpLike, 'cargar la orden'));
    }
    // Si otra persona la cerró, se ve aquí en la siguiente vuelta. Sin esto, la orden se sigue viendo abierta (no se pierde nada:
    // el servidor rechaza registrar en una recepción cerrada).
    if (!this.revisandoCierre()) await this.cargarCierre(true);
  }

  // ── cerrar la recepción ──

  async cargarCierre(silencioso: boolean): Promise<void> {
    const f = this.folio();
    const s = this.sucursal();
    if (!f || !s) return;
    if (!silencioso) { this.cargandoCierre.set(true); this.errorCierre.set(null); }
    try {
      const v = await firstValueFrom(this.api.cierre(f, s));
      if (this.folio() !== f) return;
      const antes = this.cerrada();
      this.cierreVista.set(v);
      if (!antes && v.cierre) this.anuncio.set(`Recepción cerrada por ${v.cierre.cerrada_por}.`);
    } catch (e) {
      if (!silencioso) this.errorCierre.set(motivoHttp(e as ErrorHttpLike, 'leer el vale de Kepler'));
    } finally {
      if (!silencioso) this.cargandoCierre.set(false);
    }
  }

  abrirCierre(): void {
    this.errorCierre.set(null);
    this.revisandoCierre.set(true);
    void this.cargarCierre(false);
  }

  salirDelCierre(): void {
    if (this.cerrando()) return;
    this.revisandoCierre.set(false);
    this.errorCierre.set(null);
    this.refoco.update((n) => n + 1);
  }

  /** Cerrar manda la confirmación sólo si la pantalla mostró diferencias; si aparecieron otras, el servidor se niega y se releen. */
  async cerrarRecepcion(): Promise<void> {
    const f = this.folio();
    const s = this.sucursal();
    const plan = this.planCierre();
    if (!f || !s || !plan?.sePuede || this.cerrando()) return;
    this.cerrando.set(true);
    this.errorCierre.set(null);
    try {
      const v = await firstValueFrom(this.api.cerrar(f, { sucursal: s, confirmo_diferencias: plan.conDiferencias }));
      this.cierreVista.set(v);
      this.revisandoCierre.set(false);
      this.toast?.add({ severity: 'success', summary: 'Recepción cerrada', detail: `OC ${f}`, life: 4000 });
      this.anuncio.set('Recepción cerrada.');
      void this.cargarOc(true);
    } catch (e) {
      this.errorCierre.set(motivoHttp(e as ErrorHttpLike, 'cerrar la recepción'));
      if ((e as { status?: number })?.status === 409) await this.cargarCierre(true);
    } finally {
      this.cerrando.set(false);
    }
  }

  // ── escaneo ──

  async leer(): Promise<void> {
    const codigo = this.escaneo().trim();
    const f = this.folio();
    const s = this.sucursal();
    if (!codigo || !f || !s) return;
    this.escaneo.set('');
    if (this.leyendo()) { this.enEspera.push(codigo); return; }
    this.aviso.set(null);
    this.errorLectura.set(null);
    // El código de un producto que ya está en la carreta suma una caja ahí sin preguntar al servidor: así aguanta la ráfaga,
    // y la mercancía revuelta (A, B, A…) va sumando a cada uno.
    const ya = delCodigo(this.carreta(), codigo);
    if (ya) {
      this.carreta.update((c) => alFrente(c, ya.llave));
      this.sumar();
      this.terminarLectura();
      return;
    }
    this.leyendo.set(true);
    try {
      const r = await firstValueFrom(this.api.leer(f, s, codigo));
      if (this.folio() === f) this.resolver(r, codigo);
    } catch (e) {
      this.errorLectura.set(motivoHttp(e as ErrorHttpLike, 'leer el código'));
      this.anuncio.set('No se pudo leer el código.');
    } finally {
      this.terminarLectura();
    }
  }

  /** El código que el lector escribió en otro campo (la fecha, las piezas): se lee como si hubiera caído en el suyo. */
  leerCodigo(codigo: string): void {
    this.escaneo.set(codigo);
    void this.leer();
  }

  /** Sigue con lo disparado mientras tanto. Si la lectura pide contestar algo, eso no se cuenta y se dice. */
  private terminarLectura(): void {
    this.leyendo.set(false);
    this.volverAlEscaneo();
    if (!this.enEspera.length) return;
    if (this.aviso() || this.errorLectura()) {
      const n = this.enEspera.length;
      this.enEspera = [];
      const falta = `${n === 1 ? 'Otra lectura no se contó' : `Otras ${n} lecturas no se contaron`}: ${n === 1 ? 'pásala' : 'pásalas'} otra vez.`;
      this.errorLectura.update((e) => (e ? `${e} ${falta}` : falta));
      return;
    }
    this.leerCodigo(this.enEspera.shift()!);
  }

  /** El foco, a lo que sigue: el escaneo, o cuántas llegaron si el producto al frente no se cuenta por caja. */
  private volverAlEscaneo(): void {
    const p = this.enCurso();
    if (p?.solo_piezas && !vaPorKilo(p) && !this.aviso()) this.irACampo('sueltas');
    else this.refoco.update((n) => n + 1);
  }

  private resolver(r: LecturaEnLaOc, codigo: string | null): void {
    switch (r.tipo) {
      case 'producto': {
        // Ya en la carreta (con otro código de barras): suma ahí. Si no, entra a la carreta sin guardar el anterior.
        const ya = enLaCarreta(this.carreta(), r.sku);
        if (ya) { this.ponerEnCurso({ ...ya, codigo: ya.codigo ?? codigo }); this.sumar(); return; }
        this.empezar(nuevoEnCurso({
          sku: r.sku, nombre: r.nombre, caja: r.caja, unidad_base: r.unidad_base, unidad_pedida: r.unidad_pedida,
          fuera_de_oc: r.fuera_de_oc, liga_pendiente: r.liga_pendiente, codigo, sin_codigo: codigo == null, solo_piezas: !r.caja,
        }, crypto.randomUUID()));
        return;
      }
      case 'caja_etiquetada':
        this.aviso.set({ tipo: 'caja', numero: r.numero, caja: r.caja });
        this.anuncio.set('Esta caja ya se recibió.');
        return;
      case 'desconocido':
        this.aviso.set({ tipo: 'desconocido', codigo: r.codigo });
        this.anuncio.set('Código sin producto.');
        return;
      case 'ambiguo':
        this.aviso.set({ tipo: 'ambiguo', codigo: codigo ?? '', candidatos: r.candidatos });
        this.anuncio.set('Este código es de varios productos.');
        return;
    }
  }

  private empezar(p: ProductoEnCurso): void {
    this.errorGuardar.set(null);
    this.confirmandoDescarte.set(false);
    this.cajaEditada.set(null);
    const porPiezas = !vaPorKilo(p) && !!p.solo_piezas;
    // Tocado en la lista todavía no hay ninguna caja contada: si además se escanea, no se cuenta dos veces.
    this.ponerEnCurso(vaPorKilo(p) || porPiezas || p.sin_codigo ? p : sumarCaja(p));
    this.anuncio.set(`${p.nombre ?? p.sku}: ${vaPorKilo(p) ? 'escribe los kilos' : porPiezas ? 'escribe cuántas llegaron' : p.sin_codigo ? 'suma cada caja' : 'caja 1'}.`);
  }

  private sumar(): void {
    const p = this.enCurso();
    if (!p) return;
    if (vaPorKilo(p)) { this.anuncio.set('Este producto va por kilo: escribe los kilos.'); return; }
    if (p.solo_piezas) { this.anuncio.set('Este producto no lleva caja: escribe cuántas llegaron.'); return; }
    this.cajaEditada.set(null);
    const n = sumarCaja(p);
    this.ponerEnCurso(n);
    if (navigator.vibrate) navigator.vibrate(40);
    this.anuncio.set(`Caja ${n.cajas.length}${n.mesPropuesto ? ', ' + mesEnEtiqueta(n.mesPropuesto) : ''}.`);
  }

  /**
   * Un producto de la orden sin código de barras (cueritos, papas): se toca en la lista y cada caja se suma con un toque.
   * Se pide por su clave, no como código: la clave no siempre está entre los códigos que Kepler reconoce.
   */
  async recibirSinCodigo(p: ProductoDeLaOc): Promise<void> {
    const f = this.folio();
    const s = this.sucursal();
    if (!f || !s || this.leyendo() || this.cerrada()) return;
    this.aviso.set(null);
    this.errorLectura.set(null);
    const ya = enLaCarreta(this.carreta(), p.sku);
    if (ya) { this.traerAlFrente(ya.llave); this.cambiar({ sin_codigo: true }); this.subirAlCampo(); return; }
    this.leyendo.set(true);
    try {
      const r = await firstValueFrom(this.api.producto(f, s, p.sku));
      if (this.folio() !== f) return;
      this.resolver(r, null);
      this.subirAlCampo();
    } catch (e) {
      this.toast?.add({ severity: 'error', summary: 'No se abrió el producto', detail: motivoHttp(e as ErrorHttpLike, 'abrir el producto'), life: 8000 });
    } finally {
      this.terminarLectura();
    }
  }

  /** Sin código que escanear, cada caja se suma con un toque. */
  sumarSinCodigo(): void {
    this.sumar();
    this.volverAlEscaneo();
  }

  elegirCandidato(codigo: string, sku: string, nombre: string | null): void {
    const pedido = (this.detalle()?.productos ?? []).find((p) => p.sku === sku);
    this.aviso.set(null);
    const ya = enLaCarreta(this.carreta(), sku);
    if (ya) { this.carreta.update((c) => alFrente(c, ya.llave)); this.sumar(); this.refoco.update((n) => n + 1); return; }
    this.empezar(nuevoEnCurso({
      sku, nombre, caja: null, unidad_base: '', unidad_pedida: pedido?.unidad_pedida ?? null,
      fuera_de_oc: !pedido, liga_pendiente: false, codigo,
    }, crypto.randomUUID()));
    this.refoco.update((n) => n + 1);
  }

  async ligar(codigo: string, p: ProductoDeLaOc): Promise<void> {
    const f = this.folio();
    const s = this.sucursal();
    if (!f || !s || this.ligando()) return;
    this.ligando.set(true);
    try {
      const r = await firstValueFrom(this.api.ligar(f, { sucursal: s, codigo, sku: p.sku }));
      this.aviso.set(null);
      this.resolver(r, codigo);
    } catch (e) {
      this.errorLectura.set(motivoHttp(e as ErrorHttpLike, 'ligar el código'));
    } finally {
      this.ligando.set(false);
      this.volverAlEscaneo();
    }
  }

  cerrarAviso(): void {
    this.aviso.set(null);
    this.refoco.update((n) => n + 1);
  }

  avisarSinCamara(motivo: string): void {
    this.toast?.add({ severity: 'warn', summary: 'No abrió la cámara', detail: motivo, life: 6000 });
  }

  // ── el producto en curso ──

  porEntrar(e: InputEvent): void {
    this.rafaga.entra(e.data, (e.target as HTMLInputElement).value);
  }

  /** Enter en una cantidad: si la escribió el lector, era un código; la cantidad vuelve a la que estaba y la caja se cuenta. */
  alEnterCantidad(campo: 'kilos' | 'total' | 'sueltas', el: HTMLInputElement): void {
    const r = this.rafaga.enter();
    if (!r) { if (campo === 'kilos') void this.guardar(); return; }
    el.value = r.antes;
    if (campo === 'kilos') this.cambiar({ kilos: r.antes });
    else if (campo === 'total') this.cambiarTotal(r.antes);
    else this.cambiarSueltas(r.antes);
    this.leerCodigo(r.codigo);
  }

  cambiar(c: Partial<ProductoEnCurso>): void {
    const p = this.enCurso();
    if (p) this.ponerEnCurso({ ...p, ...c });
    this.errorGuardar.set(null);
  }

  cambiarTotal(v: string): void {
    const n = Number(String(v).replace(/[^\d]/g, ''));
    this.cambiar({ totalTecleado: Number.isFinite(n) && n > 0 ? n : 0 });
  }

  cambiarSueltas(v: string): void {
    const t = String(v).replace(/[^\d]/g, '');
    this.cambiar({ sueltas: t ? Number(t) : null });
  }

  teclearTotal(): void {
    const p = this.enCurso();
    if (!p) return;
    // Vacío: con lo escaneado ya puesto, teclear 5 lo volvía 15.
    this.cambiar({ totalTecleado: 0 });
    this.irACampo('total');
  }

  anotar(mes: string | null): void {
    const p = this.enCurso();
    if (!p) return;
    const i = this.cajaEditada();
    // Tocó una caja y escribió su fecha: las que esperaban la suya toman la misma (el campo ya la muestra para todas).
    this.ponerEnCurso(anotarMes(i == null ? p : anotarMes(p, mes, i), mes));
    this.cajaEditada.set(null);
    this.refoco.update((n) => n + 1);
  }

  /** Las cajas ya escaneadas toman la fecha nueva (la anterior se tecleó mal), o se quedan con la suya (vienen dos). */
  confirmar(cambiar: boolean): void {
    const p = this.enCurso();
    if (!p) return;
    this.ponerEnCurso(confirmarFechas(p, cambiar));
    this.anuncio.set(cambiar ? `Ya dicen ${this.textoMes(p.mesPropuesto)}.` : 'Se quedan como estaban.');
    this.refoco.update((n) => n + 1);
  }

  textoPorConfirmar(p: ProductoEnCurso): string {
    return (p.porConfirmar ?? []).filter((f) => p.cajas.some((c) => c.mes === f)).map((f) => this.textoMes(f)).join(' o ');
  }

  editarCaja(i: number): void {
    this.cajaEditada.set(this.cajaEditada() === i ? null : i);
  }

  /** Al escanear se cuenta la caja 1; si sólo llegaron piezas, se quita y se escriben las piezas (Padre Hidalgo, punto 9). */
  soloPiezas(): void {
    const p = this.enCurso();
    if (!p) return;
    this.ponerEnCurso(quitarUltimaCaja(p));
    this.cajaEditada.set(null);
    this.irACampo('sueltas');
  }

  private irACampo(campo: 'sueltas' | 'total'): void {
    setTimeout(() => this.raiz.querySelector<HTMLInputElement>(`input[data-campo="${campo}"]`)?.focus(), 0);
  }

  quitarCaja(): void {
    const p = this.enCurso();
    if (!p) return;
    this.ponerEnCurso(quitarUltimaCaja(p));
    this.cajaEditada.set(null);
    this.refoco.update((n) => n + 1);
  }

  descartar(confirmado: boolean): void {
    const p = this.enCurso();
    const algo = !!p && (p.cajas.length > 0 || !!p.kilos || !!p.sueltas || !!p.totalTecleado);
    if (algo && !confirmado) { this.confirmandoDescarte.set(true); return; }
    if (p) this.carreta.update((c) => quitar(c, p.llave));
    this.confirmandoDescarte.set(false);
    this.errorGuardar.set(null);
    this.refoco.update((n) => n + 1);
  }

  /** Guarda lo del producto en curso; devuelve si quedó. Reintentar manda la MISMA llave: no duplica. */
  async guardar(): Promise<boolean> {
    const p = this.enCurso();
    const f = this.folio();
    const s = this.sucursal();
    if (!p || !f || !s || this.guardando()) return false;
    if (this.fechaAMedias()) { this.errorGuardar.set('Termina de escribir la fecha.'); return false; }
    const r = armarPedido(p, s);
    if (!r.ok) { this.errorGuardar.set(r.motivo); return false; }
    this.guardando.set(true);
    this.errorGuardar.set(null);
    const llave = p.llave.toLowerCase();
    this.llavesDeAqui.add(llave);
    try {
      const res = await firstValueFrom(this.api.registrar(f, r.pedido));
      const que = this.textoCantidad({ cajas: res.cajas.length, sueltas: res.recibido.sueltas ?? 0, kilos: res.recibido.kilos, unidad_base: p.unidad_base });
      this.toast?.add({ severity: 'success', summary: 'Guardado', detail: `${que} de ${res.recibido.nombre ?? res.recibido.sku}`, life: 3000 });
      this.anuncio.set(`Guardado: ${que}.`);
      // E2b: terminado el producto, sus etiquetas salen solas a la TSC de la PC (una por caja).
      if (this.imprimeAqui && res.etiquetas.length && !this.impresas.has(llave)) {
        this.impresas.add(llave);
        this.ultimaTanda.set({ nombre: res.recibido.nombre ?? res.recibido.sku, etiquetas: res.etiquetas });
        imprimirEtiquetasRecepcion(res.etiquetas);
      } else if (!this.imprimeAqui && res.etiquetas.length && res.pcs_imprimiendo === 0) {
        // En el teléfono sin PC abierta: lo guardado quedó, pero sus etiquetas no salieron en ningún lado.
        this.toast?.add({ severity: 'warn', summary: 'Sin etiquetas', detail: `No hay PC abierta con tu usuario: las etiquetas de ${res.recibido.nombre ?? res.recibido.sku} no salieron.`, life: 8000 });
      }
      this.carreta.update((c) => quitar(c, p.llave));
      this.cajaEditada.set(null);
      void this.cargarOc(true);
      this.subirAlCampo();
      return true;
    } catch (e) {
      this.errorGuardar.set(motivoHttp(e as ErrorHttpLike, 'guardar lo recibido'));
      this.anuncio.set('No se guardó.');
      // Quizá sí había quedado (la respuesta se perdió) y el motivo manda a verlo en «Lo recibido»: que esté al día.
      if ((e as { status?: number })?.status === 409) void this.cargarOc(true);
      return false;
    } finally {
      this.guardando.set(false);
      this.refoco.update((n) => n + 1);
    }
  }

  // ── lo recibido ──

  /** El producto que está mandando sus etiquetas otra vez (uno a la vez: el doble toque no las manda dos veces). */
  readonly etiquetando = signal<string | null>(null);

  /**
   * E2b: las etiquetas de un producto ya guardado, otra vez. En la PC salen aquí; en el teléfono se mandan a la PC de
   * la misma persona (lo guardado sin PC abierta se recupera así).
   */
  async etiquetasDe(x: RenglonRecibido): Promise<void> {
    if (this.etiquetando()) return;
    const llave = `reimp-${x.id}-${Date.now()}`.toLowerCase();
    this.llavesDeAqui.add(llave);
    this.etiquetando.set(x.id);
    try {
      this.sacarEtiquetas(await firstValueFrom(this.api.etiquetas(x.id, llave)), llave);
    } catch (e) {
      this.toast?.add({ severity: 'error', summary: 'No salieron', detail: motivoHttp(e as ErrorHttpLike, 'mandar las etiquetas'), life: 8000 });
    } finally {
      this.etiquetando.set(null);
    }
  }

  /** Las etiquetas que devolvió el servidor: en la PC salen aquí; en el teléfono ya se mandaron a la PC, si hay una abierta. */
  private sacarEtiquetas(r: EtiquetasDeLoRecibidoResponse, llave: string): void {
    if (this.imprimeAqui) {
      this.impresas.add(llave);
      this.ultimaTanda.set({ nombre: r.nombre, etiquetas: r.etiquetas });
      imprimirEtiquetasRecepcion(r.etiquetas);
      this.anuncio.set(`${r.etiquetas.length} ${r.etiquetas.length === 1 ? 'etiqueta' : 'etiquetas'} de ${r.nombre}.`);
    } else if (r.pcs_imprimiendo > 0) {
      this.toast?.add({ severity: 'success', summary: 'Mandadas a tu PC', detail: `${r.etiquetas.length} de ${r.nombre}`, life: 3000 });
    } else {
      this.toast?.add({ severity: 'warn', summary: 'Sin PC abierta', detail: 'Abre Recibir compra en la PC del andén con tu usuario y vuelve a tocar Etiquetas.', life: 8000 });
    }
  }

  pedirCorreccion(x: RenglonRecibido): void {
    this.errorCorregir.set(null);
    this.fechaBuena.set(undefined);
    this.buenaAMedias.set(false);
    this.fechaMala.set(x.caducidades.length === 1 ? x.caducidades[0].caducidad : undefined);
    this.corrigiendo.set(x);
  }

  salirDeCorregir(): void {
    if (this.corrigiendoAhora()) return;
    this.corrigiendo.set(null);
    this.refoco.update((n) => n + 1);
  }

  async corregirFecha(): Promise<void> {
    const x = this.corrigiendo();
    const g = this.grupoMalo();
    const buena = this.fechaBuena();
    if (!x || !g || buena === undefined || !this.sePuedeCorregir() || this.corrigiendoAhora()) return;
    const llave = `fecha-${x.id}-${Date.now()}`.toLowerCase();
    this.llavesDeAqui.add(llave);
    this.corrigiendoAhora.set(true);
    this.errorCorregir.set(null);
    try {
      const r = await firstValueFrom(this.api.corregirFecha(x.id, { de: g.caducidad, a: buena === null ? null : finDeMes(buena), request_key: llave }));
      this.corrigiendo.set(null);
      this.toast?.add({
        severity: 'success', summary: 'Fecha corregida', life: 4000,
        detail: `${r.etiquetas.length} ${r.etiquetas.length === 1 ? 'caja' : 'cajas'} de ${r.nombre}: ${this.textoMes(buena)}`,
      });
      this.sacarEtiquetas(r, llave);
      this.refoco.update((n) => n + 1);
    } catch (e) {
      this.errorCorregir.set(motivoHttp(e as ErrorHttpLike, 'corregir la fecha'));
    } finally {
      this.corrigiendoAhora.set(false);
    }
    // También si falló: quizá otra persona ya la corrigió, o la respuesta se perdió y sí quedó.
    await this.cargarOc(true);
  }

  pedirAnular(x: RenglonRecibido): void {
    this.motivoAnular.set('');
    this.errorAnular.set(null);
    this.anulando.set(x);
  }

  async anular(): Promise<void> {
    const x = this.anulando();
    const motivo = this.motivoAnular().trim();
    if (!x || !motivo || this.anulandoAhora()) return;
    this.anulandoAhora.set(true);
    try {
      await firstValueFrom(this.api.anular(x.id, motivo));
      this.anulando.set(null);
      this.toast?.add({ severity: 'success', summary: 'Anulado', detail: x.nombre ?? x.sku, life: 3000 });
      await this.cargarOc(true);
    } catch (e) {
      this.errorAnular.set(motivoHttp(e as ErrorHttpLike, 'anular'));
    } finally {
      this.anulandoAhora.set(false);
    }
  }

  // ── textos ──

  tituloAviso(a: Aviso): string {
    return a.tipo === 'caja' ? 'Esta caja ya se recibió' : a.tipo === 'desconocido' ? 'Código sin producto' : 'Este código es de varios productos';
  }

  textoMes(mes: string | null | undefined): string {
    if (mes === undefined) return 'Falta';
    if (mes === null) return 'Sin caducidad';
    return mesEnEtiqueta(mes) ?? '—';
  }

  unidad(rotulo: string): string {
    const r = rotulo.trim().toUpperCase();
    return r === 'CJA' || r === 'CAJA' ? 'cajas' : r === 'PZA' ? 'piezas' : r === 'KG' || r === 'KGS' ? 'kg' : r === 'PAQ' ? 'paquetes' : r.toLowerCase();
  }

  textoCaducidad(dia: string | null): string {
    return dia === null ? 'Sin caducidad' : mesCorto(dia) ?? '—';
  }

  /** «Caduca AGO 27», o cuántas cajas de cada fecha. */
  textoCaducidades(x: RenglonRecibido): string {
    const g = x.caducidades ?? [];
    if (g.length === 1) return g[0].caducidad === null ? 'Sin caducidad' : `Caduca ${this.textoCaducidad(g[0].caducidad)}`;
    return g.map((c) => `${c.cajas} ${c.cajas === 1 ? 'caja' : 'cajas'}: ${this.textoCaducidad(c.caducidad)}`).join(' · ');
  }

  cantidadRenglon(x: RenglonRecibido): string {
    return this.textoCantidad(x);
  }

  private textoCantidad(x: { cajas: number; sueltas: number; kilos: number | null; unidad_base?: string }): string {
    const partes: string[] = [];
    if (x.cajas > 0) partes.push(`${x.cajas} ${x.cajas === 1 ? 'caja' : 'cajas'}`);
    if (x.sueltas > 0) partes.push(`${x.sueltas} ${abreviaturaDeUnidad(x.unidad_base) || 'pz'} sin caja`);
    if (x.kilos != null) partes.push(`${formatoKilos(x.kilos)} kg`);
    return partes.join(' · ') || '—';
  }

  fecha(dia: string): string {
    const d = new Date(`${dia}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? dia : d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' });
  }

  hora(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es-MX', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' });
  }
}
