import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, linkedSignal, output, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageService } from 'primeng/api';
import { firstValueFrom, timeout } from 'rxjs';
import {
  abreviaturaDeUnidad,
  leerKilos,
  cantidadEnPalabras,
  mesCorto,
  warehouseName,
  type CajaYaRecibida,
  type CierreDeLaOcResponse,
  type EtiquetasDeLoRecibidoResponse,
  type EtiquetasParaLaPc,
  type EtiquetaCajaRecepcion,
  type LecturaEnLaOc,
  type LoRecibidoEnLaOcResponse,
  type OcParaRecibirDetalle,
  type LecturasDeLaOcResponse,
  type ProductoDeLaOc,
  type RegistrarRecibidoResponse,
  type RenglonRecibido,
  type SucursalParaRecibir,
} from '@megadulces/contracts';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { RecepcionEtiquetasSocketService } from '../../recepcion-etiquetas-socket.service';
import { motivoHttp, type ErrorHttpLike } from '../../shared/http-motivo';
import { AndenCerrarRecepcionComponent, type QueConLoQueFalta } from './anden-cerrar-recepcion.component';
import { AndenOrdenesComponent, type PorDondeIba } from './anden-ordenes.component';
import { AndenTituloComponent } from './anden-titulo.component';
import { CampoFechaComponent } from './campo-fecha.component';
import { ScanFieldComponent } from './scan-field.component';
import { ProductoTactilComponent, type CampoDeCantidad, type TeclasDe, type ToqueEnProducto, type TrasLaPregunta } from './producto-tactil.component';
import {
  anotarMes, armarPedido, cabeOtraFecha, cajasARegistrar, cajasPorConfirmar, confirmarFechas, finDeMes, formatoKilos, mesEnEtiqueta, moverTotal, nuevoEnCurso,
  otraFecha, porFecha, quitarUltimaCaja, rotuloSueltas, sumarCaja, textoCaja, textoRecibido, unaSolaFecha, vaPorKilo, type ProductoEnCurso,
} from '../recibir-oc';
import {
  alDia, cantidadLeida, comoElVale, contestarRevision, contraLoQueFalta, conVale, corregirCantidad, decirCuantas, empezado, faltaDecirCuantas, leidasSinVale, llenarConVale, pasarCaja,
  pendientesPrimero, sinRespaldo, textoDelProductoEnVale, type RespuestaDeRevision,
} from '../cantidad-del-vale';
import { RafagaDelLector } from '../rafaga-del-lector';
import { imprimirEtiquetasRecepcion } from '../../etiquetas-caja-impresion';
import { type RolloDeCaja, recordarRolloDeCaja, rolloDeCaja } from '../../shared/almacen-preferido';
import { AuthService } from '../../../../core/services/auth.service';
import {
  CARRETA_VACIA, type Carreta, type SinGuardarEnElEquipo, aTexto, alFrente, apartar, deTexto, delCodigo, enLaCarreta, llaveDeCarreta, llaveDeOrdenAbierta, poner,
  porEnviar, quitar, resumenEnCarreta, sinFrente, sinGuardarEnElEquipo, tieneAlgo,
} from '../carreta-de-recepcion';
import { TOPE } from '../anden-offline';
import { conLoQueFalta, guardarOrden, leerOrden, leerSinSenal, productoSinSenal } from '../copia-en-equipo';
import { NOMBRE_DEL_ESTADO, TECLADO, horaCorta, proveedorCorto } from '../ordenes-del-control';
import { SenalDelAndenService } from '../senal-del-anden.service';
import { esEquipoDeMano } from '../equipo-tactil';
import { uuidV4 } from '../../../../core/utils/uuid';
import { CountFocusService } from '../../../../core/services/count-focus.service';
import { SegmentedComponent, type SegOption } from '../../../../shared/components/segmented/segmented.component';
import { imprimeEnEsteEquipo, sucursalDeEntrada } from '../sucursal-para-recibir';
import { cantidadDelRenglon, loDecideCompras, nombreDelRenglon, planDelCierre, renglonesDelCierre, resumenDelCierre, skuComparable, textoDelCierre, textoDelVale } from '../cierre-de-recepcion';

type Aviso =
  | { tipo: 'desconocido'; codigo: string }
  | { tipo: 'ambiguo'; codigo: string; candidatos: Array<{ sku: string; nombre: string | null }> }
  | { tipo: 'caja'; numero: string; caja: CajaYaRecibida | null };

const REFRESCO_MS = 30_000;
/** Algunos lectores mandan dos Enter por disparo: uno solo, después de esto, lo dio la persona. */
const MS_ENTER_DE_LA_PERSONA = 800;

/**
 * Andén · **Recibir camión** — `[PQ.112.13]` E2a C3: recibir contra la orden de compra escaneando, en sombra.
 *
 * Tipo `piso`. La pregunta: «¿qué sigue en este camión?».
 *  · Arriba y grande, de qué orden y proveedor es; abajo, el campo de escaneo con el foco.
 *  · Con el vale de Kepler capturado, el producto se abre con la cantidad que falta ya puesta (DR39, Edgar 2026-12-29, que quita
 *    el conteo a ciegas de DR13): se pone la caducidad y se guarda; si llegó otra cantidad, se corrige.
 *  · Sin vale, un producto a la vez: cada disparo del mismo código suma una caja, y cada caja lleva su caducidad (DR18, DR19).
 *    La siguiente caja propone la caducidad de la anterior. El total también se puede teclear, sean cuantas sean (DR12).
 *  · Lo que no viene en la orden se registra y se marca (DR26); el código que nadie conoce se liga a un producto de
 *    la orden y queda pendiente de Compras (DR20).
 *  · En el equipo de mano, el producto ocupa la pantalla sin teclado ni desplazamiento (`app-producto-tactil`), y la lista de la
 *    orden se ve entre un producto y otro.
 *  · Varias personas reciben la misma orden (DR28): se ve quién más recibe y lo de cada una; cada quien anula lo suyo.
 *  · En sombra: nada mueve existencia ni escribe en Kepler. Recepción sigue capturando la orden de entrada.
 */
@Component({
  selector: 'app-anden-recibir-oc',
  standalone: true,
  imports: [ButtonModule, CampoFechaComponent, DialogModule, NgTemplateOutlet, ProductoTactilComponent, ScanFieldComponent, AndenOrdenesComponent, SegmentedComponent, AndenTituloComponent, AndenCerrarRecepcionComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ro" [class.ro-mano]="mano" [class.ro-uno]="mano && !!enCurso()">
      @if (!sucursal()) {
        <app-anden-titulo a="Entradas" titulo="Recibir compra" sub="¿A qué sucursal entra?" (volver)="volver.emit()" />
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
        <!-- Paso 1: en qué va cada orden, y cuál trae el camión. -->
        <app-anden-ordenes [sucursal]="sucursal()!" [usuario]="usuario()" [mano]="mano" [sinGuardar]="sinGuardar()" [(porDondeIba)]="porDondeIba" (abrir)="abrirOc($event)" (volver)="volver.emit()">
        <!-- ⛔ Un @if dentro de otro no se proyecta: el contenedor va siempre. -->
        <ng-container ngProjectAs="[arriba]">
        @if (avisoPc(); as a) { @if (a.falta) { <p class="ro-pc ro-pc-no"><i class="pi pi-print" aria-hidden="true"></i> {{ a.texto }}</p> } }
        @if (ultimaTanda(); as t) {
          <div class="ro-sec ro-tanda">
            <span class="ro-falta"><i class="pi pi-print" aria-hidden="true"></i> {{ t.etiquetas.length }} {{ t.etiquetas.length === 1 ? 'etiqueta' : 'etiquetas' }} de {{ t.nombre }}</span>
            <button pButton type="button" size="small" [text]="true" severity="secondary" (click)="reimprimir()">Reimprimir</button>
          </div>
        }
        </ng-container>
        <!-- Con la PC lista esto no pide nada: va abajo, y su lugar es de las órdenes. -->
        <ng-container ngProjectAs="[abajo]">
        @if (imprimeAqui) {
          <div class="ro-sec ro-rollo">
            <span class="ro-pc"><i class="pi pi-print" aria-hidden="true"></i> Las etiquetas salen en esta PC. Rollo puesto: <b>{{ nombreDelRollo() }}</b></span>
            @if (cambiandoRollo()) { <app-segmented [options]="rollosDeCaja" [value]="rollo()" (valueChange)="elegirRollo($any($event))" ariaLabel="Rollo puesto en la TSC" /> }
            @else { <button pButton type="button" size="small" severity="secondary" [outlined]="true" (click)="cambiandoRollo.set(true)">Cambiar rollo</button> }
          </div>
        } @else if (avisoPc(); as a) { @if (!a.falta) { <p class="ro-pc"><i class="pi pi-print" aria-hidden="true"></i> {{ a.texto }}</p> } }
        </ng-container>
        </app-anden-ordenes>
      } @else if (cierreConFaltantes(); as v) {
        <!-- [PQ.112.23] Cerrar con algo sin escanear: qué pasó con ello (DR46). -->
        <app-anden-cerrar-recepcion [v]="v" [proveedor]="detalle()?.proveedor_nombre ?? null" [recibido]="recibido()" [tambienReciben]="tambienReciben()"
          [ocupado]="cerrando()" [error]="errorCierre()" (volver)="salirDelCierre()" (contesta)="contestarFaltantes($event)" />
      } @else {
        <!-- Paso 2: la orden abierta. Arriba, de qué camión es; el escaneo, con el foco. -->
        <div class="ro-hd">
          @if (mano && enCurso()) {
            <!-- El encabezado cede su lugar: «←» vuelve a la lista de la orden, donde está de quién es. -->
            <button type="button" class="ro-back" aria-label="Volver a la lista de la orden" [disabled]="guardando()" (click)="alTocar({ que: 'lista' })">←</button>
          } @else {
          <div class="ro-id">
            <app-anden-titulo [a]="deDonde()" [titulo]="tituloDeLaOrden()" [sub]="subDeLaOrden()" (volver)="cerrarOc()" />
            @if (tambienReciben(); as otros) {
              <p class="ro-otros"><i class="pi pi-users" aria-hidden="true"></i> También recibe: {{ otros }}</p>
            }
          </div>
          }
        </div>
        @if (senal.sinDesde(); as t) {
          <p class="ro-sin" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>&ngsp;<b>Sin conexión desde las {{ horaCorta(t) }}.</b> Sigue escaneando: se queda en este equipo.</p>
        }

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
            @if (deCompras(); as d) { <p>{{ d }}</p> }
            @if (cajasConEtiqueta(); as n) {
              <button pButton type="button" class="ro-toque" severity="secondary" [outlined]="true" [loading]="!!etiquetando()" [disabled]="!!etiquetando()" (click)="etiquetasDeTodo()">{{ n === 1 ? 'Reimprimir la etiqueta' : 'Reimprimir las ' + n + ' etiquetas' }}</button>
            }
          </section>
        } @else {
          @if (avisoPc(); as a) {
            <!-- En el equipo de mano sólo se dice cuando falta la PC, y no encima del producto. -->
            @if (!mano || (a.falta && !enCurso())) { <p class="ro-pc" [class.ro-pc-no]="a.falta"><i class="pi pi-print" aria-hidden="true"></i> {{ a.texto }}</p> }
          }
          <!-- Sólo lector (como en la carga de traspaso): el campo se vacía al leer, y en el equipo de mano la siguiente caja no se pega a la anterior. -->
          <app-scan-field [soloLector]="true" [compacto]="mano" [rotulos]="rotulos" [conTeclado]="!enCurso()" [conCamara]="!mano || !enCurso()"
            [valor]="escaneo()" (valorChange)="escaneo.set($event)" (enter)="leer()"
            [etiqueta]="invitacion()" [placeholder]="invitacion()"
            [refocoTick]="refoco()" (sinCamara)="avisarSinCamara($event)" />
          @if (errorLectura(); as e) { <p class="ro-error" role="alert">{{ e }}</p> }
        }

        <p class="ro-vivo" aria-live="polite">{{ anuncio() }}</p>
        @if (mano && guardado(); as g) { <p class="ro-marca"><i class="pi pi-check" aria-hidden="true"></i> {{ g }}</p> }

        @if (!(mano && enCurso()) && ultimaTanda(); as t) {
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

        @if (otrosEnCarreta().length && !(mano && enCurso())) {
          <!-- La carreta: lo escaneado de otros productos, todavía sin guardar. Se guarda en este equipo. -->
          <section class="ro-carreta" aria-labelledby="ro-carreta-t">
            <div class="ro-sec ro-tanda">
              <h3 id="ro-carreta-t" class="ro-bloque-t">{{ enCurso() ? 'También en la carreta, sin guardar' : 'Sin guardar' }} · {{ otrosEnCarreta().length }}</h3>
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

        @if (enEspera().length && !(mano && enCurso())) {
          <section class="ro-carreta" aria-labelledby="ro-equipo-t">
            <h3 id="ro-equipo-t" class="ro-bloque-t">Guardado sólo en este equipo · {{ enEspera().length }}</h3>
            <p class="ro-falta">{{ senal.sinDesde() ? 'Se envían solos al volver la señal. No sigas esta orden en otro equipo.' : 'Se están enviando.' }}</p>
            <ul class="ro-prods">
              @for (x of enEspera(); track x.llave) { <li class="ro-prod"><span class="ro-prod-t">{{ x.nombre || x.sku }}</span><span class="ro-prod-n">{{ resumenEnCarreta(x).cantidad }}</span></li> }
            </ul>
          </section>
        }

        @if (mano) {
          @if (enCurso(); as p) {
            @if (!aviso()) {
              <app-producto-tactil [p]="p" [mes]="mesActual()" [pideMes]="muestraFecha()" [conSueltas]="conSueltas()" [teclas]="teclas()" [deLaPrimera]="deLaPrimera()"
                [preguntaCuantas]="preguntaCuantas()" [descartando]="confirmandoDescarte()" [guardando]="guardando()" [leyendo]="leyendo()"
                [motivo]="motivoNoGuarda()" [boton]="textoGuardar()" [aviso]="notaDelProducto()" [error]="errorGuardar()" [otros]="otrosEnCarreta().length"
                (toque)="alTocar($event)" />
            }
          }
        } @else if (enCurso(); as p) {
          <!-- El producto al frente: lo escaneado todavía sin guardar. -->
          <section class="ro-curso" aria-labelledby="ro-curso-t" [attr.inert]="guardando() ? '' : null">
            <ng-template #porConfirmarFecha>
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
            </ng-template>
            <h3 id="ro-curso-t" class="ro-curso-t">{{ p.nombre || p.sku }}</h3>
            <p class="ro-curso-s">
              SKU {{ p.sku }}@if (textoCaja(p.caja, p.unidad_base); as c) { · {{ c }} }
            </p>
            @if (p.fuera_de_oc) { <p class="ro-marca"><i class="pi pi-info-circle" aria-hidden="true"></i> No viene en esta orden: se registra y se marca</p> }
            @if (p.vale; as v) {
              <p class="ro-marca">{{ textoDelProductoEnVale(v, p.unidad_base).trae }}@if (textoDelProductoEnVale(v, p.unidad_base).falta; as f) { · {{ f }} }</p>
              @if (!conVale(p)) { <p class="ro-marca"><i class="pi pi-check" aria-hidden="true"></i> Ya se recibió completo. Si llegaron más, cuéntalas.</p> }
            }
            @if (notaDelProducto(); as a) { <p class="ro-marca" role="status"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ a }}</p> }
            @if (p.liga_pendiente) { <p class="ro-marca"><i class="pi pi-clock" aria-hidden="true"></i> Código ligado, pendiente de Compras</p> }

            @if (porKilo()) {
              <label class="ro-campo">
                <span>Kilos recibidos</span>
                <input class="ro-in" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done"
                  [value]="p.kilos" (beforeinput)="porEntrar($any($event))" (input)="corregir({ kilos: $any($event.target).value })"
                  (keydown.enter)="alEnterCantidad('kilos', $any($event.target))" />
              </label>
              @if (contraLoQueFalta(p); as c) { <p class="ro-falta">{{ c }}</p> }
            } @else if (conVale(p)) {
              <!-- La cantidad ya viene del vale: falta la caducidad. Lo que llegó distinto se escribe encima. -->
              @if (p.solo_piezas) { <p class="ro-falta">Kepler no dice cuánto trae su caja: no lleva etiqueta.</p> }
              <div class="ro-fila">
                @if (!p.solo_piezas) {
                  <label class="ro-campo ro-cant">
                    <span>Cajas que llegaron</span>
                    <input class="ro-in ro-in-cant" data-campo="total" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="done"
                      [value]="p.totalTecleado || ''" (focus)="$any($event.target).select()" (beforeinput)="porEntrar($any($event))"
                      (keydown.enter)="alEnterCantidad('total', $any($event.target))" (input)="cambiarTotal($any($event.target).value)" />
                  </label>
                }
                @if (p.solo_piezas || conSueltas()) {
                  <label class="ro-campo ro-cant">
                    <span>{{ rotuloSueltas(p) }}</span>
                    <input class="ro-in ro-in-cant" data-campo="sueltas" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="done"
                      [value]="p.sueltas ?? ''" (focus)="$any($event.target).select()" (beforeinput)="porEntrar($any($event))"
                      (keydown.enter)="alEnterCantidad('sueltas', $any($event.target))" (input)="cambiarSueltas($any($event.target).value)" />
                  </label>
                }
                @if (muestraFecha()) {
                  <app-campo-fecha class="ro-fecha" [mes]="mesActual()" [de]="p.llave" [foco]="focoFecha()"
                    (anotado)="anotar($event)" (pendiente)="fechaAMedias.set($event)" (leido)="leerCodigo($event)" />
                }
              </div>
              @if (contraLoQueFalta(p); as c) { <p class="ro-falta">{{ c }}</p> }
              @if (!p.solo_piezas && (p.escaneadas ?? 0) >= 2 && !preguntaCuantas()) { <p class="ro-falta">{{ cajasEnPalabras(p.escaneadas!) }} por la pistola</p> }
              @if (textoRepartidas(p); as t) { <p class="ro-marca">{{ t }}</p> }
              <ng-container [ngTemplateOutlet]="porConfirmarFecha" />
              @if (preguntaCuantas()) {
                <!-- Pasó cajas por el lector y no son las del vale: se pregunta al guardar, y la respuesta guarda. -->
                <div class="ro-aviso" role="group" aria-label="Cuántas cajas llegaron">
                  <p>Pasaste <b>{{ cajasEnPalabras(p.escaneadas ?? 0) }}</b> por la pistola. ¿Cuántas llegaron?</p>
                  <div class="ro-sec">
                    <button pButton type="button" class="ro-toque" size="small" [outlined]="true" (click)="decir(false)">{{ preguntaCuantas() === 'guardar' ? 'Guardar ' : '' }}{{ cantidadPuesta(p) }}</button>
                    <button pButton type="button" class="ro-toque" size="small" [outlined]="true" (click)="decir(true)">{{ preguntaCuantas() === 'guardar' ? 'Guardar ' : '' }}{{ cantidadLeida(p) }}</button>
                  </div>
                </div>
              }
              @if (teclas() === 'fecha') {
                <label class="ro-campo">
                  <span>¿Cuántas cajas son {{ textoMes(p.mesPropuesto) }}?</span>
                  <input class="ro-in" data-campo="fecha" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="done" [value]="deLaPrimera()"
                    (beforeinput)="porEntrar($any($event))" (input)="deLaPrimera.set($any($event.target).value)" (keydown.enter)="alEnterCantidad('fecha', $any($event.target))" />
                </label>
                <button pButton type="button" class="ro-toque" size="small" [outlined]="true" (click)="alTocar({ que: 'teclas', de: null })">Listo</button>
              }
              <div class="ro-sec">
                @if (!p.solo_piezas && !conSueltas()) {
                  <button pButton type="button" class="ro-toque" size="small" [text]="true" severity="secondary" (click)="pedirSueltas()">Agregar {{ rotuloSueltas(p).toLowerCase() }}</button>
                }
                @if (p.cajas.length) {
                  <button pButton type="button" class="ro-toque" size="small" [text]="true" severity="secondary" (click)="alTocar({ que: 'una-fecha' })">Una sola fecha</button>
                }
                @if (cabeOtraFecha(p) && teclas() !== 'fecha') {
                  <button pButton type="button" class="ro-toque" size="small" [text]="true" severity="secondary" (click)="alTocar({ que: 'teclas', de: 'fecha' })">Otra fecha</button>
                }
              </div>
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
                <ng-container [ngTemplateOutlet]="porConfirmarFecha" />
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

            @if (p.revisar) {
              <!-- Lo que falta cambió y la cantidad escrita ya no cabe: puede ser lo mismo que otra persona ya registró. -->
              <div class="ro-aviso" role="group" aria-label="Cuántas llegaron">
                @if (leidasSinVale(p); as n) { <p>Pasaste <b>{{ cajasEnPalabras(n) }}</b> por la pistola. ¿Cuántas llegaron?</p> } @else { <p>¿Cuántas llegaron?</p> }
                <div class="ro-sec">
                  @if (conVale(p)) { <button pButton type="button" class="ro-toque" size="small" [outlined]="true" (click)="revisada('falta')">{{ loQueFalta(p) }}</button> }
                  <button pButton type="button" class="ro-toque" size="small" [outlined]="true" (click)="revisada('puesta')">{{ cantidadPuesta(p) }}{{ p.vale && !conVale(p) ? ' más' : '' }}</button>
                  @if (leidasSinVale(p)) { <button pButton type="button" class="ro-toque" size="small" [outlined]="true" (click)="revisada('leidas')">{{ cantidadLeida(p) }}</button> }
                </div>
              </div>
            }
            @if (errorGuardar(); as e) { <p class="ro-error" role="alert">{{ e }}</p> }
            <div class="ro-pie">
              @if (motivoNoGuarda(); as m) { <p class="ro-falta">{{ m }}</p> }
              @if (!preguntaCuantas()) {
                <button pButton type="button" class="ro-principal" [loading]="guardando()"
                  [disabled]="!!motivoNoGuarda() || guardando() || leyendo()" (click)="guardar()">{{ textoGuardar() }}</button>
              }
            </div>
            <div class="ro-desc">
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

        @if (mano && enCurso()) {
          <!-- El producto ocupa la pantalla; la lista está en «Ver lista» y al guardar. -->
        } @else if (detalle(); as d) {
          <section class="ro-bloque" aria-labelledby="ro-prod-t">
            <h3 id="ro-prod-t" class="ro-bloque-t">{{ tituloProductos() }}</h3>
            @if (sinActualizar()) { <p class="ro-marca" role="status"><i class="pi pi-info-circle" aria-hidden="true"></i> No se pudo actualizar: puede faltar lo que registraron otras personas.</p> }
            @if (!cerrada()) {
              <div class="ro-cab">
                <p class="ro-falta">{{ mano ? 'Sin código de barras: toca el producto.' : '¿No trae código de barras? Toca el producto para recibirlo.' }}</p>
                @if (mano && d.vale) { <span class="ro-falta">Faltan</span> }
              </div>
            }
            <ul class="ro-prods">
              @for (p of enOrden(); track p.sku) {
                <li>
                  <button type="button" class="ro-prod ro-tocar" [disabled]="!!cerrada() || leyendo()" (click)="recibirSinCodigo(p)">
                    <span class="ro-prod-t">{{ p.nombre || p.sku }}</span>
                    @if (mano && p.vale) {
                      <!-- Lo que falta, en un renglón: la lista completa cabe sin desplazarse. -->
                      <span class="ro-prod-n" [class.ro-gris]="p.vale.falta.base <= 0">{{ p.vale.falta.base <= 0 ? 'Completo' : loQueFalta(p) }}</span>
                      @if (p.vale.falta.base > 0 && textoRecibido(p)) { <span class="ro-row-s">Van {{ textoRecibido(p) }}</span> }
                    } @else {
                    <span class="ro-prod-n" [class.ro-gris]="!textoRecibido(p)">{{ textoRecibido(p) ? (mano && d.vale ? 'Van ' : '') + textoRecibido(p) : '—' }}</span>
                    @if (p.vale; as v) {
                      <span class="ro-row-s">SKU {{ p.sku }} · {{ textoDelProductoEnVale(v, p.unidad_base).trae }}</span>
                      @if (textoDelProductoEnVale(v, p.unidad_base); as t) { <span class="ro-row-s ro-der">{{ t.completo ? 'Completo' : t.falta }}</span> }
                    } @else {
                      <span class="ro-row-s">SKU {{ p.sku }}{{ p.unidad_pedida ? ' · se pide en ' + unidad(p.unidad_pedida) : '' }}{{ !d.vale ? '' : p.vale_sin_medida ? ' · viene en el vale: cuéntalo' : ' · no viene en el vale' }}</span>
                    }
                    }
                  </button>
                </li>
              }
            </ul>
            @if (d.fuera_de_oc.length) {
              <h3 class="ro-bloque-t">No venían en la orden · {{ d.fuera_de_oc.length }}</h3>
              <ul class="ro-prods">
                @for (p of d.fuera_de_oc; track p.sku) {
                  @if (p.vale; as v) {
                    <li>
                      <button type="button" class="ro-prod ro-tocar" [disabled]="!!cerrada() || leyendo()" (click)="recibirSinCodigo(p)">
                        <span class="ro-prod-t">{{ p.nombre || p.sku }}</span>
                        <span class="ro-prod-n" [class.ro-gris]="!textoRecibido(p)">{{ textoRecibido(p) || '—' }}</span>
                        <span class="ro-row-s">SKU {{ p.sku }} · {{ textoDelProductoEnVale(v, p.unidad_base).trae }}</span>
                        @if (textoDelProductoEnVale(v, p.unidad_base); as t) { <span class="ro-row-s ro-der">{{ t.completo ? 'Completo' : t.falta }}</span> }
                      </button>
                    </li>
                  } @else {
                    <li class="ro-prod">
                      <span class="ro-prod-t">{{ p.nombre || p.sku }}</span>
                      <span class="ro-prod-n">{{ textoRecibido(p) || '—' }}</span>
                      <span class="ro-row-s">SKU {{ p.sku }}{{ !d.vale ? '' : p.vale_sin_medida ? ' · viene en el vale: cuéntalo' : ' · no viene en el vale' }}</span>
                    </li>
                  }
                }
              </ul>
            }
          </section>
        }

        @if (!(mano && enCurso()) && recibido(); as r) {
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
                    <span class="ro-row-s">{{ x.recibido_por }} · {{ hora(x.recibido_at) }}{{ x.conteo === 'tecleado' ? ' · total escrito' : x.conteo === 'vale' ? ' · como el vale' : '' }}{{ x.fuera_de_oc ? ' · no venía en la orden' : '' }}</span>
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

        @if (!cerrada() && !enCarreta().length && !enEspera().length && hayRecibido()) {
          <!-- Con productos del vale por recibir no es lo que sigue: queda al final, sin color. -->
          <button pButton type="button" class="ro-principal ro-cerrar" [class.ro-fijo]="mano && !faltaDelVale()" [outlined]="mano && faltaDelVale()"
            [severity]="mano && faltaDelVale() ? 'secondary' : undefined" [disabled]="!!senal.sinDesde()" (click)="abrirCierre()">Cerrar recepción</button>
          @if (senal.sinDesde()) { <p class="ro-falta">Sin señal no se puede cerrar.</p> }
        }
      }

      <!-- [PQ.112.6] Antes de cerrar: lo recibido contra el vale de Kepler, renglón por renglón (DR29). -->
      <p-dialog [visible]="revisandoCierre() && !cierreConFaltantes()" (visibleChange)="!$event && salirDelCierre()" [modal]="true" [draggable]="false"
        header="Cerrar recepción" [style]="{ width: '34rem' }">
        @if (cierreVista(); as v) {
          <p class="ro-dlg">
            @if (v.vale) { <span class="ro-mono">Vale {{ v.vale.folio }}</span> de Kepler · OC {{ v.folio }} }
            @else if (!v.vales) { Recepción todavía no captura el vale de la OC {{ v.folio }} en Kepler, o tarda unos minutos en verse. }
            @else { OC {{ v.folio }} · {{ v.vales }} vales en Kepler }
          </p>
          @if (resumenDelCierre(v); as r) { <p class="ro-aviso-t">{{ r }}</p> }
          @if (tambienReciben(); as otros) { <p class="ro-dlg"><b>También recibe: {{ otros }}.</b> Lo que no haya guardado ya no entra.</p> }
          @if (planCierre(); as p) { <p class="ro-dlg">@if (deCompras(); as d) { {{ d }} }{{ p.consecuencia }} Después ya no se registra, ni se anula, ni se corrige nada.</p> }
          <ul class="ro-prods" aria-label="Lo recibido contra el vale">
            @for (x of renglonesDelCierre(v); track x.sku) {
              <li class="ro-prod">
                <span class="ro-prod-t">{{ nombreEnElCierre(x) }}</span>
                <span class="ro-prod-n">{{ cantidadDelRenglon(x.recibido, x.unidad_base, x.caja) }}</span>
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
    .ro-cab { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-2); }
    .ro-desc { display: flex; }
    /* El equipo de mano (medido en la N60, 393 px de ancho): menos aire entre bloques, el campo y los renglones en su mínimo táctil. */
    .ro-mano { gap: var(--sp-2); padding-bottom: var(--sp-2); }
    .ro-mano .ro-hd { align-items: center; }
    .ro-mano .ro-t { font-size: var(--fs-lg); line-height: 1.2; }
    .ro-mano .ro-prod { padding: var(--sp-1) 0; align-content: center; min-height: 44px; }
    .ro-mano .ro-bloque-t { margin: 0; }
    .ro-fijo { position: sticky; bottom: var(--sp-2); }
    /* Con un producto al frente: «←» y el escaneo en el mismo renglón. */
    .ro-uno { flex-direction: row; flex-wrap: wrap; }
    .ro-uno > * { flex: 1 1 100%; min-width: 0; }
    .ro-uno > .ro-hd { flex: 0 0 auto; }
    .ro-uno > app-scan-field { flex: 1 1 0; }
    .ro-fila { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--sp-3); }
    .ro-cant { flex: 1 1 8rem; }
    .ro-in-cant { width: 100%; min-width: 0; font-weight: var(--fw-bold); font-variant-numeric: tabular-nums; }
    .ro-fecha { flex: 2 1 16rem; min-width: 0; }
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
    .ro-pc b { color: var(--text-main); }
    .ro-sin { margin: 0; padding: var(--sp-2) var(--sp-3); font-size: var(--fs-sm); color: var(--card-bg); background: var(--text-main); border: 1px solid transparent; border-radius: var(--r-md); }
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
    .ro-dlg + .ro-aviso-t { margin: 0 0 var(--sp-1); font-size: var(--fs-lg); font-weight: var(--fw-black); color: var(--text-main); }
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

  /** El equipo de mano: el producto ocupa la pantalla, con las teclas de la app y sin el marco de la Suite. */
  readonly mano = esEquipoDeMano();
  readonly rotulos = TECLADO;
  private readonly marco = inject(CountFocusService);

  readonly textoCaja = textoCaja;
  readonly textoRecibido = textoRecibido;
  readonly rotuloSueltas = rotuloSueltas;
  readonly cajasARegistrar = cajasARegistrar;
  readonly conVale = conVale;
  readonly cabeOtraFecha = cabeOtraFecha;
  readonly contraLoQueFalta = contraLoQueFalta;
  readonly cantidadLeida = cantidadLeida;
  readonly leidasSinVale = leidasSinVale;
  readonly textoDelProductoEnVale = textoDelProductoEnVale;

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
  readonly nombreDelRollo = computed(() => this.rollosDeCaja.find((r) => r.value === this.rollo())?.label ?? '');
  readonly cambiandoRollo = signal(false);
  readonly nombreSucursal = computed(() => warehouseName(this.sucursal()) || 'la sucursal');
  readonly senal = inject(SenalDelAndenService);
  readonly horaCorta = horaCorta;

  /** Lo último que se guardó, dicho en su lugar: en el equipo de mano el aviso flotante taparía el escaneo. */
  readonly guardado = signal<string | null>(null);
  readonly refoco = signal(0);
  readonly anuncio = signal('');

  // ── la orden abierta ──
  readonly folio = signal<string | null>(null);
  readonly detalle = signal<OcParaRecibirDetalle | null>(null);
  readonly recibido = signal<LoRecibidoEnLaOcResponse | null>(null);
  readonly errorOc = signal<string | null>(null);
  readonly enOrden = computed(() => pendientesPrimero(this.detalle()?.productos ?? []));
  /** Con vale, cuántos ya están completos; sin vale no se sabe, y se dice cuántos tienen algo. */
  readonly tituloProductos = computed(() => {
    const d = this.detalle();
    const productos = d?.productos ?? [];
    if (!d?.vale) return `Productos de la orden · ${productos.filter((p) => textoRecibido(p)).length} de ${productos.length} con algo recibido`;
    const enVale = [...productos, ...d.fuera_de_oc].filter((p) => p.vale);
    return `Productos · ${enVale.filter((p) => p.vale!.falta.base <= 0).length} de ${enVale.length} del vale completos`;
  });
  /** De qué vale salen las cantidades, o por qué se cuentan. */
  readonly textoVale = computed(() => {
    const d = this.detalle();
    if (!d || d.vale === undefined) return null;
    if (d.vale) return `Vale ${d.vale.folio}`;
    return d.vales ? `Tiene ${d.vales} vales en Kepler: cuenta lo que llegue` : 'Sin vale en Kepler: cuenta lo que llegue';
  });
  readonly tituloDeLaOrden = computed(() => { const d = this.detalle(); return d ? proveedorCorto(d.proveedor_nombre) : this.errorOc() ? 'Orden de compra' : 'Abriendo la orden…'; });
  readonly subDeLaOrden = computed(() => [`OC ${this.folio()}`, this.mano ? '' : this.nombreSucursal(), this.textoVale()].filter(Boolean).join(' · '));
  /** A dónde regresa «←»: a la lista de donde se abrió. */
  readonly deDonde = computed(() => { const x = this.porDondeIba(); return x?.buscar ? 'Búsqueda' : x?.estado ? NOMBRE_DEL_ESTADO[x.estado] : 'Recibir compra'; });
  /** Lo que se puede leer en la orden, por si se va la señal. */
  private lecturas: LecturasDeLaOcResponse['lecturas'] | null = null;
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
  readonly enCarreta = computed(() => this.carreta().productos.filter((p) => tieneAlgo(p) && !p.apartado));
  /** Lo que se guardó sin señal: se envía solo. */
  readonly enEspera = computed(() => this.carreta().productos.filter((p) => p.apartado));
  readonly otrosEnCarreta = computed(() => this.enCarreta().filter((p) => p.llave !== this.carreta().activo));
  readonly resumenEnCarreta = resumenEnCarreta;
  private readonly auth = inject(AuthService);
  /** De qué orden es la carreta que está en memoria; sin ella no se escribe en el equipo. */
  private readonly dondeCarreta = signal<{ usuario: string; sucursal: string; folio: string } | null>(null);
  readonly cajaEditada = signal<number | null>(null);
  readonly guardando = signal(false);
  /** De qué producto son: al traer otro al frente, el error y la pregunta del anterior no se le quedan a éste. */
  private readonly alFrenteEsta = computed(() => this.enCurso()?.llave ?? null);
  readonly errorGuardar = linkedSignal<string | null, string | null>({ source: () => this.alFrenteEsta(), computation: () => null });
  readonly confirmandoDescarte = linkedSignal<string | null, boolean>({ source: () => this.alFrenteEsta(), computation: () => false });
  /** Pasó por la pistola otra cantidad: se pregunta al guardar (la respuesta guarda) o antes de repartirla en dos fechas. */
  readonly preguntaCuantas = linkedSignal<string | null, TrasLaPregunta | null>({ source: () => this.alFrenteEsta(), computation: () => null });
  /** Qué cantidad se está escribiendo con las teclas de la app. Si nadie puso la cantidad, salen solas. */
  readonly teclas = linkedSignal<string | null, TeclasDe | null>({
    source: () => this.alFrenteEsta(),
    computation: () => untracked(() => {
      const p = this.enCurso();
      if (!p || !this.mano) return null;
      if (vaPorKilo(p)) return p.kilos ? null : 'kilos';
      return p.solo_piezas && !p.sueltas ? 'sueltas' : null;
    }),
  });
  /** Con dos caducidades: cuántas cajas son de la primera, mientras se escribe. */
  readonly deLaPrimera = linkedSignal<string, string>({ source: () => `${this.alFrenteEsta()}|${this.teclas()}`, computation: () => '' });
  readonly confirmandoSalida = signal(false);
  readonly porKilo = computed(() => { const p = this.enCurso(); return !!p && vaPorKilo(p); });
  /** La fecha es de las cajas: sin ninguna no se pide (lo suelto no la guarda). */
  readonly muestraFecha = computed(() => { const p = this.enCurso(); return !!p && !p.solo_piezas && !vaPorKilo(p) && (p.cajas.length > 0 || p.totalTecleado != null); });
  readonly invitacion = computed(() => {
    const p = this.enCurso();
    return !p ? (this.enCarreta().length || this.hayRecibido() ? 'Escanea una caja' : 'Escanea la primera caja') : conVale(p) ? 'Escanea el siguiente producto' : 'Escanea la siguiente caja';
  });
  /** El producto con vale al que se le pidió escribir lo suelto; si el vale ya trae suelto, el campo sale solo. */
  private readonly pideSueltas = signal<string | null>(null);
  readonly conSueltas = computed(() => { const p = this.enCurso(); return !!p && (p.sueltas != null || !!p.vale?.falta.sueltas || this.pideSueltas() === p.llave); });
  /** Cuándo pedir el cursor en la fecha, y de qué producto. */
  private readonly pideFecha = signal<{ llave: string; vez: number }>({ llave: '', vez: 0 });
  readonly focoFecha = computed(() => { const f = this.pideFecha(); return this.enCurso()?.llave === f.llave ? f.vez : 0; });
  /** Lo que cambió del vale con este producto abierto (otra persona registró una parte). */
  private readonly cambios = signal<Record<string, string>>({});
  /** Lo que pasó al escanear el producto que ya está abierto y no lleva la cuenta de cajas (kilos, piezas). */
  private readonly notaDeLectura = linkedSignal<string | null, string | null>({ source: () => this.alFrenteEsta(), computation: () => null });
  /** Uno a la vez: con un error a la vista, el aviso diría lo mismo con otras palabras. */
  readonly notaDelProducto = computed(() => (this.errorGuardar() ? null : this.notaDeLectura() ?? this.cambios()[this.enCurso()?.llave ?? ''] ?? null));
  /** El refresco solo (cada 30 s) no contestó: lo de las otras personas puede estar atrasado. */
  readonly sinActualizar = signal(false);
  private ultimaLectura = 0;
  /** La cantidad era la del vale cuando empezó a escribirse lo de ahora (por si resulta que era el lector). */
  private antesDeEscribir = false;
  /** El campo de la fecha tiene algo a medio escribir: guardar ahora usaría la fecha anterior, que ya no es la que se ve. */
  readonly fechaAMedias = linkedSignal<string, boolean>({
    source: () => `${this.enCurso()?.llave}|${this.cajaEditada()}|${this.muestraFecha()}`, computation: () => false,
  });
  readonly motivoNoGuarda = computed(() => {
    const p = this.enCurso();
    const s = this.sucursal();
    if (!p || !s) return null;
    if (this.fechaAMedias()) return 'Termina de escribir la fecha.';
    if (this.teclas() === 'fecha') return `Di cuántas cajas son ${this.textoMes(p.mesPropuesto)}.`;
    const r = armarPedido(p, s);
    return r.ok ? null : r.motivo;
  });
  readonly textoGuardar = computed(() => {
    const p = this.enCurso();
    if (!p) return 'Guardar';
    // En el equipo de mano el botón repite la fecha: es lo último que se ve antes de guardar.
    const fechas = this.mano && !vaPorKilo(p) ? porFecha(p) : [];
    const fecha = fechas.length === 1 && fechas[0].mes ? ` · ${this.textoMes(fechas[0].mes)}` : '';
    if (conVale(p)) return `Guardar ${this.cantidadPuesta(p)}${fecha}`;
    if (vaPorKilo(p)) return 'Guardar kilos';
    const n = cajasARegistrar(p);
    return n ? `Guardar ${n} ${n === 1 ? 'caja' : 'cajas'}${fecha}` : 'Guardar';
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
  private porLeer: string[] = [];
  private readonly rafaga = new RafagaDelLector();

  // ── cerrar la recepción ([PQ.112.6]) ──
  readonly textoDelCierre = textoDelCierre;
  readonly textoDelVale = textoDelVale;
  readonly cantidadDelRenglon = cantidadDelRenglon;
  readonly renglonesDelCierre = renglonesDelCierre;
  readonly resumenDelCierre = resumenDelCierre;
  readonly cierreVista = signal<CierreDeLaOcResponse | null>(null);
  readonly revisandoCierre = signal(false);
  /** Falta algo y se está cerrando: la pregunta ocupa la pantalla. Ausente en el servidor anterior: queda el diálogo. */
  readonly cierreConFaltantes = computed(() => { const v = this.cierreVista(); return this.revisandoCierre() && v?.faltan?.length && !v.cierre ? v : null; });
  readonly cargandoCierre = signal(false);
  readonly errorCierre = signal<string | null>(null);
  readonly cerrando = signal(false);
  readonly cerrada = computed(() => this.cierreVista()?.cierre ?? null);
  readonly deCompras = computed(() => { const v = this.cierreVista(); return v ? loDecideCompras(v) : null; });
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
  readonly faltaDelVale = computed(() => {
    const d = this.detalle();
    return !d?.vale || [...d.productos, ...d.fuera_de_oc].some((p) => (p.vale?.falta.base ?? 0) > 0);
  });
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
    // Con la orden abierta, la barra y el menú de la Suite se quitan del equipo de mano: se sale con «←».
    if (this.mano) {
      effect(() => { if (this.folio()) this.marco.entrar(); else this.marco.salir(); });
      inject(DestroyRef).onDestroy(() => this.marco.salir());
    }
    // Sin señal, con una orden abierta se vuelve a preguntar solo; al volver, sale lo que se guardó en el equipo.
    effect(() => { if (this.senal.intento()) untracked(() => { if (this.folio() && !this.guardando()) void this.cargarOc(true); }); });
    effect(() => { if (this.senal.sinDesde() == null && this.sucursal()) untracked(() => void this.enviarPendientes()); });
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
      this.reabrirOrden();
    } catch (e) {
      this.errorSucursales.set(motivoHttp(e as ErrorHttpLike, 'cargar tus sucursales'));
    }
  }

  elegirRollo(r: RolloDeCaja): void {
    recordarRolloDeCaja(r);
    this.rollo.set(rolloDeCaja());
    this.cambiandoRollo.set(false);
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
    this.reabrirOrden();
  }

  abrirOc(folio: string): void {
    this.folio.set(folio);
    this.sinActualizar.set(false);
    this.guardado.set(null);
    this.detalle.set(null);
    this.recibido.set(null);
    this.cierreVista.set(null);
    this.aviso.set(null);
    this.errorLectura.set(null);
    this.revisandoCierre.set(false);
    this.porLeer = [];
    this.lecturas = null;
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
    void this.bajarLecturas(folio);
  }

  /** Todo lo que se puede leer en la orden, para seguir si se va la señal. Si no baja, sólo no se podrá leer sin señal. */
  private async bajarLecturas(f: string): Promise<void> {
    const s = this.sucursal();
    if (!s) return;
    try {
      const { lecturas } = await firstValueFrom(this.api.lecturas(f, s));
      if (this.folio() !== f) return;
      this.lecturas = lecturas;
      this.copiarAlEquipo();
    } catch {
      /* se intenta otra vez al volver a abrirla */
    }
  }

  private copiarAlEquipo(): void {
    const [u, s, f, detalle, recibido] = [this.usuario(), this.sucursal(), this.folio(), this.detalle(), this.recibido()];
    if (u && s && f && detalle && recibido && this.lecturas) guardarOrden(localStorage, u, s, f, { detalle, recibido, lecturas: this.lecturas });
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
  }

  private hayAlgoSinGuardar(): boolean {
    return this.enCarreta().length > 0;
  }

  /** Se lee del equipo cada vez que se vuelve a la lista. */
  readonly sinGuardar = computed<ReadonlyMap<string, SinGuardarEnElEquipo>>(() => {
    this.enviados();
    const usuario = this.usuario();
    const sucursal = this.sucursal();
    if (this.folio() || !usuario || !sucursal) return new Map<string, SinGuardarEnElEquipo>();
    try { return sinGuardarEnElEquipo(localStorage, usuario, sucursal); } catch { return new Map<string, SinGuardarEnElEquipo>(); }
  });
  /** Avanza cuando sale algo de lo guardado en el equipo. */
  private readonly enviados = signal(0);
  private enviando = false;
  readonly porDondeIba = signal<PorDondeIba | null>(null);

  usuario(): string | null {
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
    // En el equipo de mano basta que se vea el encabezado: si ya se ve, la pantalla no se mueve.
    setTimeout(() => {
      if (this.mano) this.raiz.querySelector('.ro-hd')?.scrollIntoView?.({ block: 'nearest' });
      else this.raiz.querySelector('app-scan-field')?.scrollIntoView?.({ block: 'start' });
    }, 0);
  }

  traerAlFrente(llave: string): void {
    if (this.guardando()) return;
    this.carreta.update((c) => alFrente(c, llave));
    this.cajaEditada.set(null);
    this.refoco.update((n) => n + 1);
  }

  /** Guarda todo lo de la carreta, uno por uno, empezando por el del frente. Lo que no se pudo guardar se queda. */
  async guardarTodo(): Promise<void> {
    if (this.guardando()) return;
    const llaves = this.enCarreta().map((p) => p.llave);
    for (const [i, llave] of llaves.entries()) {
      this.carreta.update((c) => alFrente(c, llave));
      if (!(await this.guardar(i === llaves.length - 1))) return;
    }
  }

  /** `trasRechazo`: el servidor acaba de decir por qué no guardó; ese motivo se queda a la vista. */
  async cargarOc(silencioso = false, trasRechazo = false): Promise<void> {
    const f = this.folio();
    const s = this.sucursal();
    if (!f || !s) return;
    if (!silencioso) this.errorOc.set(null);
    try {
      const [d, r] = await Promise.all([firstValueFrom(this.api.oc(f, s).pipe(timeout(TOPE.lectura))), firstValueFrom(this.api.recibido(f, s).pipe(timeout(TOPE.lectura)))]);
      this.senal.contesto();
      if (this.folio() !== f) return;
      this.detalle.set(d);
      this.recibido.set(r);
      this.ponerAlDia(d, trasRechazo);
      this.errorOc.set(null);
      this.sinActualizar.set(false);
      this.copiarAlEquipo();
      if (!this.lecturas && silencioso) void this.bajarLecturas(f);
    } catch (e) {
      const sinSenal = this.senal.fallo(e);
      if (this.folio() !== f) return;
      if (sinSenal && !this.detalle() && this.deLaCopia(f, s)) return;
      if (silencioso) this.sinActualizar.set(true);
      else this.errorOc.set(motivoHttp(e as ErrorHttpLike, 'cargar la orden'));
    }
    // Si otra persona la cerró, se ve aquí en la siguiente vuelta. Sin esto, la orden se sigue viendo abierta (no se pierde nada:
    // el servidor rechaza registrar en una recepción cerrada).
    if (!this.revisandoCierre()) await this.cargarCierre(true);
  }

  /** Sin señal, la orden como se vio la última vez en este equipo. */
  private deLaCopia(f: string, s: string): boolean {
    const u = this.usuario();
    const copia = u ? leerOrden(localStorage, u, s, f) : null;
    if (!copia) return false;
    this.detalle.set(copia.dato.detalle);
    this.recibido.set(copia.dato.recibido);
    this.lecturas = copia.dato.lecturas;
    return true;
  }

  /** Lo que falta de los productos abiertos, con lo que otra persona ya registró (o con el vale que cambió). */
  private ponerAlDia(d: OcParaRecibirDetalle, trasRechazo: boolean): void {
    if (this.guardando()) return;
    const porSku = new Map([...d.productos, ...d.fuera_de_oc].map((p) => [p.sku.trim().toUpperCase(), p.vale]));
    for (const p of this.carreta().productos) {
      // Una respuesta sin el campo (servidor anterior) no dice nada del vale.
      if (d.vale === undefined) continue;
      const v = d.vale ? porSku.get(p.sku.trim().toUpperCase()) : null;
      const { producto, aviso } = alDia(p, d.vale && v ? { ...v, folio: d.vale.folio } : null, d.vales);
      if (producto === p) continue;
      this.carreta.update((c) => ({ ...c, productos: c.productos.map((x) => (x.llave === p.llave ? producto : x)) }));
      if (aviso) {
        this.cambios.update((m) => ({ ...m, [p.llave]: aviso }));
        if (this.enCurso()?.llave === p.llave) {
          this.anuncio.set(aviso);
          // Lo que se dijo antes hablaba de la cantidad anterior: taparía lo que cambió.
          this.notaDeLectura.set(null);
          this.preguntaCuantas.set(null);
          if (!trasRechazo) this.errorGuardar.set(null);
        }
      }
    }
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

  /** Qué pasó con lo que falta: seguir escaneando, dejarla abierta, o cerrarla diciéndolo. */
  async contestarFaltantes(r: QueConLoQueFalta): Promise<void> {
    const f = this.folio();
    const s = this.sucursal();
    if (r === 'escanear') { this.salirDelCierre(); return; }
    if (r !== 'despues') { await this.cerrarRecepcion(r); return; }
    if (!f || !s || this.cerrando()) return;
    this.cerrando.set(true);
    this.errorCierre.set(null);
    try {
      await firstValueFrom(this.api.vieneDespues(f, { sucursal: s, request_key: this.llaveDespues }));
      this.llaveDespues = uuidV4();
      this.toast?.add({ severity: 'success', summary: 'Se queda en Recibiendo', detail: `OC ${f}`, life: 4000 });
      this.cerrarOc(true);
    } catch (e) {
      this.errorCierre.set(motivoHttp(e as ErrorHttpLike, 'dejar la orden abierta'));
    } finally {
      this.cerrando.set(false);
    }
  }
  /** La misma mientras no conteste. */
  private llaveDespues = uuidV4();

  /** Cerrar manda la confirmación sólo si la pantalla mostró diferencias; si aparecieron otras, el servidor se niega y se releen. */
  async cerrarRecepcion(faltantes?: 'sin_etiqueta' | 'no_llegaron'): Promise<void> {
    const f = this.folio();
    const s = this.sucursal();
    const plan = this.planCierre();
    if (!f || !s || !plan?.sePuede || this.cerrando()) return;
    this.cerrando.set(true);
    this.errorCierre.set(null);
    try {
      const v = await firstValueFrom(this.api.cerrar(f, { sucursal: s, confirmo_diferencias: plan.conDiferencias, ...(faltantes ? { faltantes } : {}) }));
      this.cierreVista.set(v);
      this.revisandoCierre.set(false);
      this.toast?.add({ severity: 'success', summary: 'Recepción cerrada', detail: `OC ${f}`, life: 4000 });
      this.anuncio.set('Recepción cerrada.');
      // Con el servidor anterior (sin `faltan`) no hay pantalla de la orden hecha: se queda en la recepción cerrada.
      if (v.faltan) { this.porDondeIba.set({ sucursal: s, estado: null, buscar: '', folio: f, ver: 'hecha' }); this.cerrarOc(true); }
      else void this.cargarOc(true);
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
    if (!codigo) { this.enterSinCodigo(); return; }
    if (!f || !s) return;
    this.ultimaLectura = Date.now();
    this.escaneo.set('');
    this.guardado.set(null);
    // También lo que se dispara mientras se guarda: se lee en cuanto termine.
    if (this.leyendo() || this.guardando()) { this.porLeer.push(codigo); return; }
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
      // Sin señal no se espera al servidor si el código está entre los de la orden.
      const local = this.senal.sinDesde() != null ? this.sinPreguntar(codigo) : null;
      const r = local ?? await firstValueFrom(this.api.leer(f, s, codigo).pipe(timeout(TOPE.lectura)));
      if (!local) this.senal.contesto();
      if (this.folio() === f) this.resolver(r, codigo);
    } catch (e) {
      const local = this.senal.fallo(e) && this.folio() === f ? this.sinPreguntar(codigo) : null;
      if (local) { this.resolver(local, codigo); return; }
      this.errorLectura.set(this.senal.sinDesde() != null && this.lecturas ? 'Este código no está en la orden. Aparta la caja y pásala cuando vuelva la señal.' : motivoHttp(e as ErrorHttpLike, 'leer el código'));
      this.anuncio.set('No se pudo leer el código.');
    } finally {
      this.terminarLectura();
    }
  }

  /** De qué producto es, con lo que este equipo ya sabe de la orden y lo que tiene guardado sin enviar. */
  private sinPreguntar(codigo: string | null, sku?: string): LecturaEnLaOc | null {
    const d = this.detalle();
    const r = !this.lecturas ? null : codigo != null ? leerSinSenal(this.lecturas, codigo) : productoSinSenal(this.lecturas, sku ?? '');
    if (!r || !d) return null;
    const aqui = this.enEspera().filter((p) => skuComparable(p.sku) === skuComparable(r.sku)).reduce((n, p) => {
      if (vaPorKilo(p)) { const k = leerKilos(p.kilos); return n + (k.ok ? k.kilos : 0); }
      return n + cajasARegistrar(p) * (p.caja?.uxc ?? 0) + (p.sueltas ?? 0);
    }, 0);
    return conLoQueFalta(r, d, aqui);
  }

  /** Enter con el campo vacío: la cantidad ya está y la fecha también, así que guarda sin buscar el botón. */
  private enterSinCodigo(): void {
    const p = this.enCurso();
    if (!p || !conVale(p) || this.aviso() || this.leyendo() || this.guardando() || Date.now() - this.ultimaLectura < MS_ENTER_DE_LA_PERSONA) return;
    const falta = this.motivoNoGuarda();
    if (!falta) { void this.guardar(); return; }
    this.anuncio.set(falta);
    this.volverAlEscaneo();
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
    if (!this.porLeer.length) return;
    if (this.aviso() || this.errorLectura()) {
      const falta = this.soltarEspera();
      this.errorLectura.update((e) => (e ? `${e} ${falta}` : falta));
      return;
    }
    this.leerCodigo(this.porLeer.shift()!);
  }

  /**
   * El foco, a lo que sigue: la fecha si la cantidad ya está; cuántas llegaron si no se cuenta por caja; si no, el escaneo. En el
   * equipo de mano siempre es el escaneo: la fecha y la cantidad se tocan.
   */
  private volverAlEscaneo(): void {
    if (this.mano) { this.refoco.update((n) => n + 1); return; }
    const p = this.enCurso();
    if (p && conVale(p) && !this.aviso()) {
      if (p.totalTecleado && p.mesPropuesto === undefined) this.pideFecha.update((x) => ({ llave: p.llave, vez: x.vez + 1 }));
      else this.refoco.update((n) => n + 1);
      return;
    }
    if (p?.solo_piezas && !vaPorKilo(p) && !this.aviso()) this.irACampo('sueltas');
    else this.refoco.update((n) => n + 1);
  }

  private resolver(r: LecturaEnLaOc, codigo: string | null, ambiguo = false): void {
    switch (r.tipo) {
      case 'producto': {
        // Ya en la carreta (con otro código de barras): suma ahí. Si no, entra a la carreta sin guardar el anterior.
        const ya = this.yaEmpezado(r.sku);
        if (ya) { this.ponerEnCurso({ ...ya, ...(ya.codigo ? {} : { codigo, codigo_ambiguo: ambiguo }) }); this.sumar(); return; }
        const nuevo = nuevoEnCurso({
          sku: r.sku, nombre: r.nombre, caja: r.caja, unidad_base: r.unidad_base, unidad_pedida: r.unidad_pedida,
          fuera_de_oc: r.fuera_de_oc, liga_pendiente: r.liga_pendiente, codigo, codigo_ambiguo: ambiguo, sin_codigo: codigo == null, solo_piezas: !r.caja,
        }, uuidV4());
        this.empezar(!r.vale ? nuevo : r.vale.falta.base > 0 ? llenarConVale(nuevo, r.vale, codigo != null) : { ...nuevo, vale: r.vale });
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

  /** El producto que ya está en la carreta con algo. Uno que sólo se abrió del vale se vuelve a abrir, con lo que falte hoy. */
  private yaEmpezado(sku: string): ProductoEnCurso | null {
    const ya = enLaCarreta(this.carreta(), sku);
    if (!ya || !conVale(ya) || empezado(ya)) return ya;
    this.carreta.update((c) => quitar(c, ya.llave));
    return null;
  }

  private empezar(p: ProductoEnCurso): void {
    this.cajaEditada.set(null);
    if (conVale(p)) {
      this.ponerEnCurso(p);
      this.anuncio.set(`${p.nombre ?? p.sku}: ${this.cantidadPuesta(p)}${p.totalTecleado ? `. ${this.mano ? 'Toca' : 'Escribe'} la caducidad` : ''}.`);
      return;
    }
    const porPiezas = !vaPorKilo(p) && !!p.solo_piezas;
    // Tocado en la lista todavía no hay ninguna caja contada: si además se escanea, no se cuenta dos veces.
    this.ponerEnCurso(vaPorKilo(p) || porPiezas || p.sin_codigo ? p : sumarCaja(p));
    this.anuncio.set(`${p.nombre ?? p.sku}: ${vaPorKilo(p) ? 'escribe los kilos' : porPiezas ? 'escribe cuántas llegaron' : p.sin_codigo ? 'suma cada caja' : 'caja 1'}.`);
  }

  private sumar(): void {
    const p = this.enCurso();
    if (!p) return;
    if (p.sinRespuesta) {
      // Se repite igual para saber si quedó: otra caja aquí lo volvería otro envío.
      this.errorLectura.set('Esta caja no se contó. Guarda otra vez este producto y vuelve a pasarla.');
      this.anuncio.set('Esta caja no se contó.');
      return;
    }
    if (vaPorKilo(p) || p.solo_piezas) {
      if (p.kilos || p.sueltas) this.notaDeLectura.set('Ya está abierto: ajusta la cantidad.');
      this.anuncio.set(vaPorKilo(p) ? 'Este producto va por kilo: escribe los kilos.' : 'Este producto no lleva caja: escribe cuántas llegaron.');
      return;
    }
    if (conVale(p) || sinRespaldo(p)) {
      const m = pasarCaja(p);
      this.ponerEnCurso(m);
      if (navigator.vibrate) navigator.vibrate(40);
      this.anuncio.set(conVale(p) ? `Caja ${m.escaneadas} de ${p.totalTecleado ?? 0}.` : `Caja ${m.escaneadas}.`);
      return;
    }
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
    if (!f || !s || this.leyendo() || this.guardando() || this.cerrada()) return;
    this.aviso.set(null);
    this.guardado.set(null);
    this.errorLectura.set(null);
    const ya = this.yaEmpezado(p.sku);
    if (ya) { this.traerAlFrente(ya.llave); if (!conVale(ya)) this.cambiar({ sin_codigo: true }); this.subirAlCampo(); return; }
    await this.abrirPorClave(p.sku, null);
  }

  /** Abre un producto por su clave. `codigo`: el que se escaneó, si la persona escogió de cuál era. */
  private async abrirPorClave(sku: string, codigo: string | null, ambiguo = false): Promise<void> {
    const f = this.folio();
    const s = this.sucursal();
    if (!f || !s || this.leyendo()) return;
    this.leyendo.set(true);
    try {
      const r = (this.senal.sinDesde() != null ? this.sinPreguntar(null, sku) : null)
        ?? await firstValueFrom(this.api.producto(f, s, sku).pipe(timeout(TOPE.lectura))).catch((e: unknown) => { const local = this.senal.fallo(e) ? this.sinPreguntar(null, sku) : null; if (!local) throw e; return local; });
      if (this.folio() !== f) return;
      this.resolver(r, codigo, ambiguo);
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

  async elegirCandidato(codigo: string, sku: string, nombre: string | null): Promise<void> {
    const d = this.detalle();
    const pedido = (d?.productos ?? []).find((p) => p.sku === sku);
    this.aviso.set(null);
    // De la orden o del vale: se abre como los demás, con su caja y lo que falta.
    if ((pedido || d?.fuera_de_oc.some((p) => p.sku === sku && p.vale)) && !this.yaEmpezado(sku)) { await this.abrirPorClave(sku, codigo, true); return; }
    const ya = enLaCarreta(this.carreta(), sku);
    if (ya) { this.carreta.update((c) => alFrente(c, ya.llave)); this.sumar(); this.refoco.update((n) => n + 1); return; }
    this.empezar(nuevoEnCurso({
      sku, nombre, caja: null, unidad_base: '', unidad_pedida: pedido?.unidad_pedida ?? null,
      fuera_de_oc: !pedido, liga_pendiente: false, codigo, codigo_ambiguo: true,
    }, uuidV4()));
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
    const seguido = this.rafaga.entra(e.data, (e.target as HTMLInputElement).value);
    const p = this.enCurso();
    this.antesDeEscribir = (!!p && comoElVale(p)) || (seguido && this.antesDeEscribir);
  }

  /** Enter en una cantidad: si la escribió el lector, era un código; la cantidad vuelve a la que estaba y la caja se cuenta. */
  alEnterCantidad(campo: TeclasDe, el: HTMLInputElement): void {
    const r = this.rafaga.enter();
    if (!r) {
      const p = this.enCurso();
      if (campo === 'fecha') this.repartir();
      else if (campo === 'kilos') void this.guardar();
      else if (p && conVale(p)) this.volverAlEscaneo();
      return;
    }
    el.value = r.antes;
    // El lector escribió encima de la cantidad: vuelve la que estaba, y si era la del vale, sigue siéndolo.
    const eraDelVale = this.antesDeEscribir;
    if (campo === 'fecha') { this.deLaPrimera.set(r.antes); this.leerCodigo(r.codigo); return; }
    if (campo === 'kilos') this.corregir({ kilos: r.antes });
    else if (campo === 'total') this.cambiarTotal(r.antes);
    else this.cambiarSueltas(r.antes);
    if (eraDelVale) this.cambiar({ corregida: false });
    this.leerCodigo(r.codigo);
  }

  cambiar(c: Partial<ProductoEnCurso>): void {
    const p = this.enCurso();
    if (p) this.ponerEnCurso({ ...p, ...c });
    this.errorGuardar.set(null);
  }

  /** La persona escribió una cantidad: con vale, queda como corregida y ya no se vuelve a llenar sola. */
  corregir(c: Partial<Pick<ProductoEnCurso, 'totalTecleado' | 'sueltas' | 'kilos'>>): void {
    const p = this.enCurso();
    if (p) this.ponerEnCurso(corregirCantidad(p, c));
    this.notaDeLectura.set(null);
    this.preguntaCuantas.set(null);
    this.errorGuardar.set(null);
  }

  cambiarTotal(v: string): void {
    const n = Number(String(v).replace(/[^\d]/g, ''));
    this.corregir({ totalTecleado: Number.isFinite(n) && n > 0 ? n : 0 });
  }

  cambiarSueltas(v: string): void {
    const t = String(v).replace(/[^\d]/g, '');
    this.corregir({ sueltas: t ? Number(t) : null });
  }

  pedirSueltas(): void {
    this.pideSueltas.set(this.enCurso()?.llave ?? null);
    this.irACampo('sueltas');
  }

  /** Ya dijo cuántas llegaron: sigue lo que estaba haciendo, guardar o repartirlas en dos fechas. */
  decir(lasLeidas: boolean): void {
    const p = this.enCurso();
    const seguia = this.preguntaCuantas();
    if (!p) return;
    const n = decirCuantas(p, lasLeidas);
    this.ponerEnCurso(n);
    this.preguntaCuantas.set(null);
    if (seguia !== 'fecha') void this.guardar();
    else if (cabeOtraFecha(n)) this.alTocar({ que: 'teclas', de: 'fecha' });
    else this.volverAlEscaneo();
  }

  private preguntar(para: TrasLaPregunta): void {
    this.teclas.set(null);
    this.preguntaCuantas.set(para);
    this.anuncio.set('¿Cuántas cajas llegaron?');
  }

  revisada(cual: RespuestaDeRevision): void {
    const p = this.enCurso();
    if (!p) return;
    this.ponerEnCurso(contestarRevision(p, cual));
    this.volverAlEscaneo();
  }

  loQueFalta(p: Pick<ProductoEnCurso | ProductoDeLaOc, 'vale' | 'unidad_base'>): string {
    return p.vale ? cantidadEnPalabras(p.vale.falta, p.unidad_base) : '';
  }

  /** Con dos fechas, cuántas cajas lleva cada una: «8 cajas AGO 27 · faltan 4». */
  textoRepartidas(p: ProductoEnCurso): string | null {
    const g = porFecha(p);
    return g.length < 2 ? null : g.map((x) => (x.mes === undefined ? `faltan ${x.cajas}` : `${this.cajasEnPalabras(x.cajas)} ${this.textoMes(x.mes)}`)).join(' · ');
  }

  /** «Otra fecha»: las que se dijeron se quedan con la anotada; a las demás les falta la suya. */
  private repartir(): void {
    const p = this.enCurso();
    const n = Number(this.deLaPrimera());
    if (!p || !this.deLaPrimera()) { this.teclas.set(null); this.volverAlEscaneo(); return; }
    const total = cajasARegistrar(p) - p.cajas.length;
    if (!Number.isInteger(n) || n < 1 || n >= total) { this.errorGuardar.set(`Tienen que ser entre 1 y ${total - 1}.`); return; }
    this.errorGuardar.set(null);
    this.ponerEnCurso(otraFecha(p, n));
    this.teclas.set(null);
    this.anuncio.set(`${this.cajasEnPalabras(n)} ${this.textoMes(p.mesPropuesto)}. Falta la fecha de las demás.`);
    this.volverAlEscaneo();
  }

  /** Lo que se tocó en la tarjeta del equipo de mano. */
  alTocar(t: ToqueEnProducto): void {
    const p = this.enCurso();
    if (!p || this.guardando()) return;
    this.guardado.set(null);
    // Corregir la cantidad o repartir las fechas ya es otra cosa: la pregunta que estaba a la vista se quita y se rehace al guardar.
    if (t.que === 'paso' || t.que === 'teclas') { this.preguntaCuantas.set(null); this.confirmandoDescarte.set(false); }
    switch (t.que) {
      case 'mes': this.anotar(t.mes); return;
      case 'cuantas': this.decir(t.leidas); return;
      case 'revision': this.revisada(t.cual); return;
      case 'fechas': this.confirmar(t.cambiar); return;
      case 'guardar': void this.guardar(); return;
      case 'seguir': this.confirmandoDescarte.set(false); return;
      case 'descartar': this.descartar(this.confirmandoDescarte()); return;
      case 'una-fecha': this.ponerEnCurso(unaSolaFecha(p)); return;
      case 'lista': this.carreta.update(sinFrente); this.refoco.update((n) => n + 1); return;
      case 'paso': this.unoMas(p, t.campo, t.d); return;
      case 'teclas':
        // «Listo» de las cajas de la primera fecha es la respuesta; en lo demás la cantidad ya quedó con cada tecla.
        if (t.de === null && this.teclas() === 'fecha') { this.repartir(); return; }
        if (t.de === 'sueltas') this.pideSueltas.set(p.llave);
        this.errorGuardar.set(null);
        // Repartir una cantidad que no cuadra con la pistola la daría por buena: primero cuántas llegaron.
        if (t.de === 'fecha' && faltaDecirCuantas(p)) { this.preguntar('fecha'); return; }
        this.teclas.set(t.de);
        if (t.de === 'fecha' && !this.mano) this.irACampo('fecha');
        return;
      case 'escribir': {
        const de = this.teclas();
        if (de === 'fecha') this.deLaPrimera.set(t.valor);
        else if (de === 'kilos') this.corregir({ kilos: t.valor });
        else if (de === 'total') this.cambiarTotal(t.valor);
        else if (de === 'sueltas') this.cambiarSueltas(t.valor);
      }
    }
  }

  /** − y +: con el total puesto cambia el total; contando sin vale, es una caja más o quitar la última. */
  private unoMas(p: ProductoEnCurso, campo: CampoDeCantidad, d: 1 | -1): void {
    if (campo === 'kilos') {
      const n = Math.max(0, Math.round(((Number(p.kilos.replace(',', '.')) || 0) + d) * 1000) / 1000);
      this.corregir({ kilos: n ? String(n) : '' });
    } else if (campo === 'sueltas') this.corregir({ sueltas: Math.max(0, (p.sueltas ?? 0) + d) || null });
    else if (conVale(p) || sinRespaldo(p)) this.corregir({ totalTecleado: Math.max(0, (p.totalTecleado ?? 0) + d) });
    else { this.errorGuardar.set(null); this.ponerEnCurso(p.totalTecleado != null ? moverTotal(p, d) : { ...(d > 0 ? sumarCaja(p) : quitarUltimaCaja(p)), revisar: false }); }
  }

  cajasEnPalabras(n: number): string {
    return cantidadEnPalabras({ cajas: n, sueltas: 0, kilos: null }, null);
  }

  /** Lo que se va a guardar, como se lee en el botón: «12 cajas y 3 pz». */
  cantidadPuesta(p: ProductoEnCurso): string {
    if (vaPorKilo(p)) return p.kilos ? `${p.kilos} kg` : 'kilos';
    return cantidadEnPalabras({ cajas: p.totalTecleado ?? 0, sueltas: p.sueltas ?? 0, kilos: null }, p.unidad_base);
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
    this.errorGuardar.set(null);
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

  private irACampo(campo: 'sueltas' | 'total' | 'fecha'): void {
    if (this.mano) { this.teclas.set(campo); return; }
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
    const algo = !!p && (conVale(p) ? empezado(p) : p.cajas.length > 0 || !!p.kilos || !!p.sueltas || !!p.totalTecleado);
    if (algo && !confirmado) { this.confirmandoDescarte.set(true); return; }
    if (p) this.carreta.update((c) => quitar(c, p.llave));
    this.refoco.update((n) => n + 1);
  }

  /**
   * Guarda lo del producto en curso; devuelve si quedó. Reintentar manda la MISMA llave: no duplica. `seguir`: al terminar se lee
   * lo que se disparó mientras tanto (guardando varios, hasta el último).
   */
  async guardar(seguir = true): Promise<boolean> {
    const p = this.enCurso();
    const f = this.folio();
    const s = this.sucursal();
    if (!p || !f || !s || this.guardando()) return false;
    const falta = this.motivoNoGuarda();
    if (falta) { this.errorGuardar.set(falta); return false; }
    const r = armarPedido(p, s);
    if (!r.ok) { this.errorGuardar.set(r.motivo); return false; }
    if (faltaDecirCuantas(p)) { this.preguntar('guardar'); return false; }
    let quedo = false;
    const yaSinSenal = this.senal.sinDesde() != null;
    this.guardando.set(true);
    this.errorGuardar.set(null);
    const llave = p.llave.toLowerCase();
    this.llavesDeAqui.add(llave);
    try {
      const res = await firstValueFrom(this.api.registrar(f, r.pedido).pipe(timeout(TOPE.escritura)));
      const que = this.textoCantidad({ cajas: res.cajas.length, sueltas: res.recibido.sueltas ?? 0, kilos: res.recibido.kilos, unidad_base: p.unidad_base });
      const deQue = `${que} de ${res.recibido.nombre ?? res.recibido.sku}`;
      if (this.mano) this.guardado.set(`Guardado: ${deQue}`);
      else this.toast?.add({ severity: 'success', summary: 'Guardado', detail: deQue, life: 3000 });
      this.anuncio.set(`Guardado: ${que}.`);
      this.salenSusEtiquetas(res, llave);
      this.carreta.update((c) => quitar(c, p.llave));
      this.cajaEditada.set(null);
      this.senal.contesto();
      void this.cargarOc(true);
      this.subirAlCampo();
      quedo = true;
      return true;
    } catch (e) {
      // Ya se sabía que no hay señal: se queda en el equipo, se envía solo al volver y se sigue escaneando.
      if (this.senal.fallo(e) && yaSinSenal) {
        this.carreta.update((c) => apartar(c, p.llave));
        this.cajaEditada.set(null);
        const que = `${resumenEnCarreta(p).cantidad} de ${p.nombre ?? p.sku}`;
        if (this.mano) this.guardado.set(`Guardado en este equipo: ${que}`);
        else this.toast?.add({ severity: 'info', summary: 'Guardado en este equipo', detail: que, life: 3000 });
        this.anuncio.set(`Guardado en este equipo: ${que}.`);
        this.subirAlCampo();
        quedo = true;
        return true;
      }
      const estado = (e as { status?: number })?.status ?? 0;
      const sinSaber = estado === 0 || estado >= 500;
      // Lo que se disparó mientras tanto no se lee encima del error: se pide otra vez.
      const otras = this.soltarEspera();
      this.errorGuardar.set([estado === 0 ? 'No hubo respuesta: guarda otra vez. Si ya había quedado, no se repite.' : motivoHttp(e as ErrorHttpLike, 'guardar lo recibido'), otras].filter(Boolean).join(' '));
      this.anuncio.set(estado === 0 ? 'No hubo respuesta.' : 'No se guardó.');
      // Sin respuesta no se sabe si quedó: no se toca hasta repetirlo igual. Con respuesta, lo que falta se pone al día.
      this.carreta.update((c) => ({ ...c, productos: c.productos.map((x) => (x.llave === p.llave ? { ...x, sinRespuesta: sinSaber } : x)) }));
      // Quizá sí había quedado (la respuesta se perdió) y el motivo manda a verlo en «Lo recibido»: que esté al día.
      if ((e as { status?: number })?.status === 409) void this.cargarOc(true, true);
      return false;
    } finally {
      this.guardando.set(false);
      if (quedo && seguir) this.terminarLectura();
      else this.refoco.update((n) => n + 1);
    }
  }

  /** E2b: terminado el producto, sus etiquetas salen solas a la TSC de la PC (una por caja). */
  private salenSusEtiquetas(res: RegistrarRecibidoResponse, llave: string): void {
    const nombre = res.recibido.nombre ?? res.recibido.sku;
    if (this.imprimeAqui && res.etiquetas.length && !this.impresas.has(llave)) {
      this.impresas.add(llave);
      this.ultimaTanda.set({ nombre, etiquetas: res.etiquetas });
      imprimirEtiquetasRecepcion(res.etiquetas);
    } else if (!this.imprimeAqui && res.etiquetas.length && res.pcs_imprimiendo === 0) {
      // En el teléfono sin PC abierta: lo guardado quedó, pero sus etiquetas no salieron en ningún lado.
      this.toast?.add({ severity: 'warn', summary: 'Sin etiquetas', detail: `No hay PC abierta con tu usuario: las etiquetas de ${nombre} no salieron.`, life: 8000 });
    }
  }

  /**
   * Lo que se guardó sin señal sale solo al volver, de esta orden y de las otras de este equipo, con la misma llave: si ya había
   * quedado, no se repite. ⛔ Lo que el servidor rechaza no se tira: se queda en su orden, con el motivo a la vista.
   */
  private async enviarPendientes(): Promise<void> {
    const u = this.usuario();
    const s = this.sucursal();
    if (!u || !s || this.enviando) return;
    this.enviando = true;
    try {
      for (const f of this.conPendientes(u, s)) {
        const abierta = (): boolean => this.folio() === f;
        const k = llaveDeCarreta(u, s, f);
        const carreta = (): Carreta => (abierta() ? this.carreta() : deTexto(this.leerDelEquipo(k)));
        const cambiar = (que: (c: Carreta) => Carreta): void => {
          if (abierta()) { this.carreta.update(que); return; }
          const c = que(carreta());
          if (c.productos.length) this.escribirEnEquipo(k, aTexto(c)); else this.borrarDelEquipo(k);
        };
        for (const p of porEnviar(carreta())) {
          if (this.guardando()) return;
          const r = armarPedido(p, s);
          const llave = p.llave.toLowerCase();
          this.llavesDeAqui.add(llave);
          try {
            if (!r.ok) throw { status: 400, error: { message: r.motivo } };
            const res = await firstValueFrom(this.api.registrar(f, r.pedido).pipe(timeout(TOPE.escritura)));
            cambiar((c) => quitar(c, p.llave));
            this.salenSusEtiquetas(res, llave);
          } catch (e) {
            if (this.senal.fallo(e)) return;
            cambiar((c) => ({ ...c, productos: c.productos.map((x) => (x.llave === p.llave ? { ...x, apartado: undefined, sinRespuesta: undefined } : x)) }));
            this.toast?.add({ severity: 'error', summary: `No se guardó ${p.nombre ?? p.sku}`, detail: `OC ${f}. ${motivoHttp(e as ErrorHttpLike, 'guardar lo recibido')}`, sticky: true });
          }
          this.enviados.update((n) => n + 1);
        }
        if (abierta()) void this.cargarOc(true);
      }
    } finally {
      this.enviando = false;
    }
  }

  private conPendientes(u: string, s: string): string[] {
    try {
      const f = this.folio();
      const deOtras = [...sinGuardarEnElEquipo(localStorage, u, s)].filter(([x, g]) => x !== f && g.listos).map(([x]) => x);
      return f && porEnviar(this.carreta()).length ? [f, ...deOtras] : deOtras;
    } catch { return []; }
  }

  /** Quita lo que se disparó y no se alcanzó a leer, y dice que se pase otra vez. */
  private soltarEspera(): string {
    const n = this.porLeer.length;
    this.porLeer = [];
    return !n ? '' : `${n === 1 ? 'Otra lectura no se contó: pásala' : `Otras ${n} lecturas no se contaron: pásalas`} otra vez.`;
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

  /** Cuántas etiquetas hay de la orden cerrada; 0 si no se ven todos sus renglones: no se promete un total que no se conoce. */
  readonly cajasConEtiqueta = computed(() => { const r = this.recibido(); return !r || r.has_more ? 0 : r.renglones.reduce((n, x) => n + (x.estado === 'anulada' ? 0 : x.cajas), 0); });

  /** Todas otra vez, producto por producto. Se detiene en el primero que falle, y lo dice. */
  async etiquetasDeTodo(): Promise<void> {
    if (this.etiquetando()) return;
    const vez = Date.now();
    const todas: EtiquetaCajaRecepcion[] = [];
    try {
      for (const x of (this.recibido()?.renglones ?? []).filter((y) => y.estado !== 'anulada' && y.cajas > 0)) {
        this.etiquetando.set(x.id);
        const llave = `reimp-${x.id}-${vez}`.toLowerCase();
        this.llavesDeAqui.add(llave);
        const r = await firstValueFrom(this.api.etiquetas(x.id, llave));
        todas.push(...r.etiquetas);
        if (!this.imprimeAqui && !r.pcs_imprimiendo) { this.sacarEtiquetas(r, llave); return; }
      }
      // En la PC salen en un solo envío a la impresora; en el teléfono ya se mandaron.
      if (this.imprimeAqui) imprimirEtiquetasRecepcion(todas);
      else this.toast?.add({ severity: 'success', summary: 'Mandadas a tu PC', detail: `${todas.length} etiquetas`, life: 3000 });
      this.anuncio.set(`${todas.length} etiquetas.`);
    } catch (e) {
      this.toast?.add({ severity: 'error', summary: this.imprimeAqui || !todas.length ? 'No salieron las etiquetas' : 'No salieron todas', detail: motivoHttp(e as ErrorHttpLike, 'mandar las etiquetas'), life: 8000 });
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
