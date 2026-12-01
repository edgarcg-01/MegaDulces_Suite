import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewChild, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
/** `[ICR.M40]` `timeout` para que la descarga del catálogo no pueda quedarse colgada. */
import { timeout } from 'rxjs';

import { DecimalPipe } from '@angular/common';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import { MessageService } from 'primeng/api';
import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import { DecodeHintType, BarcodeFormat } from '@zxing/library';
import { controlesSiSigueAbierta, detenerLector } from '../../../shared/util/lector-camara.util';
import { App as CapApp } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import {
  ComercialService, InventoryCount, InventoryCounterProgress, ResolvedProduct,
  RackDeLaCola, TomarSiguienteRackRespuesta,
} from '../comercial.service';
import { CountFocusService } from '../../../core/services/count-focus.service';
import { CantidadFisicaDirective } from '../../../shared/directives/cantidad-fisica.directive';
import { InventoryOfflineService } from '../../../core/services/inventory-offline.service';
import type { AvisoDeCaptura } from '../../../core/services/inventory-offline.service';
import type { InventoryScanPending } from '../../../core/services/offline-database.service';
import { cuentaDeConversion, type CuentaDeConversion } from './conteo-cuenta-de-conversion';

/**
 * `[IC.F13]` Lo que el servidor reconoce de un código, con el nombre de la CATEGORÍA.
 *
 * ⚠️ **Deuda con nombre:** `category_name` va acá y no en `ResolvedProduct` porque al cerrar
 * esto `comercial.service.ts` tenía trabajo sin commitear de otra sesión (`[IC.27]`, la lista
 * universal de asignables) y tocarlo se lo habría llevado puesto en este commit. Cuando eso
 * aterrice, el campo se muda al contrato y este alias se borra.
 */
type ProductoResuelto = ResolvedProduct & { category_name?: string | null };

/** `[IC.F24]` Una opción del selector de unidad, ya con su texto armado. */
interface OpcionDeUnidad {
  unit: string;
  etiqueta: string;
}

interface FeedEntry {
  sku: string | null;
  name: string | null;
  qty: number;
  slot: string;
  ts: Date;
  /**
   * `[ICR.M37]` Lo necesario para BORRAR o CORREGIR esta captura. Sin esto el feed era un
   * recibo que no se podia deshacer: una cantidad mal tecleada se quedaba en el inventario.
   */
  count_id: string;
  product_id: string | null;
  barcode: string | null;
  unit: string | null;
  /**
   * `[ICR.M46]` Las piezas por unidad con que se multiplico. Viajaba en el renglon del feed
   * desde que existe el selector, pero el tipo no lo declaraba: el literal lo colaba sin que
   * nadie lo viera. Lo saco `[ICR.M50]` al anotar el renglon.
   */
  unit_factor?: number | null;
  aisle_id: string | null;
  capture_pass: number;
  /** Queda en 0 cuando la persona la borro, para que se vea que se borro y no desaparezca. */
  borrada?: boolean;
  /**
   * `[ICR.M50]` Esta captura REEMPLAZO a una anterior del mismo producto en el mismo anaquel.
   * El renglon viejo no se queda al lado: confunde (Edgar, 2026-12-01). Queda la hora.
   */
  editada?: boolean;
  /** Lo que decia antes de corregirse. Solo para el rotulo; la bitacora del servidor guarda todo. */
  antes?: number | null;
}

/** `[ICR.M49]` Un producto entre los que casaron con lo que se tecleo, para que la persona elija. */
interface CandidatoDeBusqueda {
  product_id: string | null;
  sku: string | null;
  product_name: string | null;
  barcode: string | null;
}

/**
 * Página del CONTADOR (Fase I.2) — pensada para handheld (lector HID que teclea
 * el código + Enter). Conteo CIEGO: nunca muestra el teórico ni la varianza.
 *
 * Flujo de un gesto: escaneás el código (→ salta a cantidad) → tecleás cantidad
 * (→ Enter envía) → confirmación en el feed → foco vuelve al código.
 */
@Component({
  selector: 'app-comercial-inventory-count',
  standalone: true,
  imports: [
    // `[ICR.M6]` En un standalone el pipe se declara o el AOT de producción truena, aunque el
    // build local pase en verde.
    DecimalPipe,
    FormsModule,
    ButtonModule,
    SelectModule,
    InputNumberModule,
    InputTextModule,
    TagModule,
    ToastModule,
    TooltipModule,
    CantidadFisicaDirective,
],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page in ic-page" [class.is-counting]="sessionActive()">
      <p-toast position="top-center"></p-toast>
      <!--
        [ICR.M12] El encabezado SE VA mientras se cuenta, y esto no es cosmetica.

        Medido el 2026-11-28 en la pantalla viva, celular de 390px con el TECLADO ABIERTO
        (quedan ~420px de alto): el campo de codigo empezaba en y=476, la cantidad en y=569
        y el boton de registrar en y=642. O sea CERO pixeles de trabajo visibles: la persona
        veia el titulo, el subtitulo, las migas y la barra de progreso, y el trabajo empezaba
        56px DEBAJO de donde terminaba la pantalla.

        El titulo y el subtitulo son una instruccion que se lee UNA vez, antes de empezar.
        Mientras se cuenta no deciden nada y pagan 170px que el trabajo necesita.
      -->
      @if (!sessionActive()) {
        <header class="surf-page-head ic-head">
          <div class="surf-page-head-text">
            <h1>Conteo de inventario</h1>
            <p class="surf-page-sub">Escanea el código y registra la cantidad física. No verás el teórico.</p>
          </div>
          <!--
            [ICR.M22] LA UNICA salida mientras no se esta contando. La pantalla ya no lleva
            marco (ni barra lateral, ni topbar, ni migas), asi que sin esto quien se asomo por
            error queda sin forma de volver. Una vez iniciada la jornada desaparece: entonces
            la salida es «Terminar», que cierra como corresponde.
          -->
          <button pButton [text]="true" severity="secondary" size="small" class="ic-salir"
                  (click)="salirDelConteo()" aria-label="Salir del conteo y volver a Almacén">
            <span class="p-button-icon pi pi-arrow-left" aria-hidden="true"></span>
            <span class="p-button-label">Salir</span>
          </button>
        </header>
      }

      @if (!folios().length) {
        <div class="ic-empty">
          <i class="pi pi-inbox"></i>
          <!--
            [IC.F22] Esta pantalla NO sabe si no hay folio abierto o si lo hay y no te asignaron:
            la lista de "mis folios" devuelve vacío en los dos casos. Decía «no hay ninguno
            abierto» y mandaba a pedir algo que ya existía — el supervisor que recibía el reclamo
            veía el folio vivo y no entendía nada. El texto ahora dice lo que sí sabe, y la
            acción es la que ya está escrita en ContarOAsignadoGuard.

            ⛔ Sin comillas invertidas acá adentro: parten el template literal (§8).
          -->
          <p>No tienes folios para contar.</p>
          <small>Si ya abrieron uno, pídele a quien arma el equipo que te agregue como contador.</small>
        </div>
      } @else {
        <!-- Selector de folio (oculto mientras hay un conteo en curso) -->
        @if (!sessionActive()) {
          <div class="ic-folio-row">
            <p-select
              [options]="folios()"
              [(ngModel)]="selectedFolioId"
              optionLabel="label"
              optionValue="id"
              placeholder="Elige el folio"
              styleClass="ic-folio-select"
              appendTo="body"
              (onChange)="onFolioChange()"
            ></p-select>
          </div>
        }

        <!--
          [ICR.M5] LA COLA, VISIBLE EN TODOS LOS ESTADOS.

          Estaba dentro del bloque de sesion activa, o sea que desaparecía justo cuando importa:
          al tocar «Terminar» la persona se va, y lo que quedó sin subir se iba con ella sin
          decir nada (E4 del acta del 2026-11-27). Ahora cuelga del folio, no de la jornada:
          se ve al elegir el folio, contando y después de terminar.

          Sigue sin ocupar un pixel cuando no hay nada que decir — las dos cajas son
          condicionales. El marco de esta pantalla ya se come el 48 % del alto en celular.

          ⚠️ El contador de pendientes cuenta la cola ENTERA (todos los folios), no la del folio
          elegido: es a propósito, porque lo que no subió de otro folio tampoco llegó.
        -->
        <!--
          ⭐⭐ [ICR.M41] LA LINEA QUE DICE QUE EL TRABAJO ESTA A SALVO.
          Edgar: «el telefono se cierra o se sale y se pierde lo contado» + «hay que generar
          un control de que uno no pierda informacion». Medido: las capturas NO se pierden
          (viven en Dexie y sobreviven a cerrar la app), pero la pantalla solo hablaba cuando
          algo iba MAL -- y callar es indistinguible de «se perdio». Quien cerraba el telefono
          y volvia a entrar no tenia una sola senal de que su trabajo seguia ahi, porque el
          feed vive en memoria y arranca vacio.
          Esta linea lee Dexie, asi que sobrevive a recargar, a cerrar la app y a que se muera
          la bateria. Es la cifra que deja a alguien irse tranquilo -- o quedarse.
        -->
        @if (resumen(); as r) {
          @if (r.total > 0) {
            <div class="ic-guardado" [class.ic-guardado-falta]="r.pendientes > 0" role="status">
              <!--
                  [ICR.M51] Tres estados, no dos: subidas, esperando señal, y esperando que una
                  PERSONA diga cuál producto. El tercero NO sube solo (flush saltea los ambiguos
                  a proposito), y contarlo como "sin subir" prometia una espera que no terminaba.
              -->
              @if (r.pendientes === 0 && r.esperando === 0) {
                <span><i class="pi pi-check-circle" aria-hidden="true"></i> <b>{{ r.total }}</b> captura(s) de este folio guardadas en este equipo y <b>subidas</b>.</span>
              } @else {
                <span><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> <b>{{ r.total }}</b> captura(s) guardadas en este equipo@if (r.pendientes > 0) { · <b>{{ r.pendientes }}</b> sin subir todavía (se suben solas al haber señal) }@if (r.esperando > 0) { · <b>{{ r.esperando }}</b> esperan que digas cuál producto contaste: ésas NO suben solas }.</span>
                <!--
                  [ICR.M43] CRUCE 1 del protocolo de auditoria: toda cifra publicada se tiene
                  que poder RECORRER. Publicaba «3 sin subir» y no habia forma de llegar a
                  esas 3 -- la persona sabia que faltaba algo y no QUE. Con la lista puede
                  decidir si vale la pena esperar la señal o ir a buscarla.
                -->
                <button pButton [text]="true" size="small" severity="secondary" class="ic-guardado-ver"
                        (click)="verPendientes()">
                  <span class="p-button-label">{{ pendientesVisibles().length ? 'Ocultar' : 'Ver cuáles' }}</span>
                </button>
                @if (pendientesVisibles().length) {
                  <ul class="ic-discarded-list">
                    @for (p of pendientesVisibles(); track p.scan_uuid) {
                      <li><b>{{ p.quantity }}</b> · {{ p.barcode || p.product_id }}</li>
                    }
                  </ul>
                }
              }
            </div>
          }
        }
        @if (!offline.online() || offline.pending() > 0) {
          <div class="ic-net" role="status" [class.ic-net-off]="!offline.online()">
            @if (!offline.online()) {
              <span><i class="pi pi-wifi"></i> Sin conexión · <b>{{ offline.pending() }}</b> sin subir — se guardan aquí y se suben al reconectar.</span>
            } @else {
              <span><i class="pi pi-sync pi-spin"></i> <b>{{ offline.pending() }}</b> sin subir…</span>
              <button pButton [text]="true" size="small" class="ic-net-retry" (click)="retrySync()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Reintentar</span></button>
            }
          </div>
        }
        <!--
          [ICR.M5] Este dispositivo llegó sin el catálogo y sin red: no puede reconocer ni un
          código. Se DICE antes de empezar, en vez de que se descubra escaneando.
          Se pinta sólo con la medición hecha (0) — nunca con catalogoLocal() en null.
        -->
        <!--
          [ICR.M40] En que va la descarga del catalogo. Antes no se decia nada: si la peticion
          se colgaba, la persona miraba «cargando» para siempre sin saber si podia empezar.
        -->
        @if (catalogoEstado() === 'bajando') {
          <div class="ic-net" role="status"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Descargando el catálogo para poder contar sin señal…</div>
        } @else if (catalogoEstado() === 'fallo') {
          <div class="ic-net ic-net-off" role="alert">
            <span><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No se pudo descargar el catálogo. Con señal podés contar igual; sin señal no se van a reconocer los códigos.</span>
            <button pButton size="small" severity="secondary" class="ic-cat-reintentar" (click)="reintentarCatalogo()"><span class="p-button-label">Reintentar</span></button>
          </div>
        }
        @if (!offline.online() && catalogoLocal() === 0) {
          <div class="ic-net ic-net-off" role="alert">
            <span><i class="pi pi-database"></i> Este dispositivo no tiene descargado el catálogo del folio y no hay conexión: ningún código se va a reconocer. Conéctate una vez antes de empezar.</span>
          </div>
        }
        <!--
          [ICR.M10] El código casa con más de un producto y la captura está DETENIDA, no
          perdida: en el folio de Yurécuaro una cuchara y un tenedor de Reyher comparten
          código. Hasta que alguien diga cuál contó, la captura no entra al folio — por eso
          esto es rojo y pide una acción, no un aviso que se pueda ignorar.
        -->
        @if (ambiguos().length) {
          <div class="ic-net ic-net-off ic-net-discarded" role="alert">
            <span><i class="pi pi-question-circle"></i> {{ ambiguos().length }} escaneo(s) esperan que digas qué producto contaste.</span>
            @for (a of ambiguos(); track a.scan_uuid) {
              <div class="ic-ambiguo">
                <span class="ic-ambiguo-cab">Contaste <b>{{ a.quantity }}</b> con el código {{ a.barcode }}. ¿Cuál era?</span>
                @for (c of a.candidatos ?? []; track c.product_id) {
                  <button pButton type="button" severity="secondary" size="small" class="ic-ambiguo-btn" (click)="elegirCandidato(a.scan_uuid, c.product_id)"><span class="p-button-label">{{ c.product_name || c.sku || 'Producto sin nombre' }}@if (c.sku) { · {{ c.sku }} }</span></button>
                }
                @if (!(a.candidatos ?? []).length) {
                  <span class="ic-ambiguo-sin">El servidor no mandó entre cuáles elegir. Avisa al supervisor y vuelve a contarlo buscando el código del producto.</span>
                }
              </div>
            }
          </div>
        }
        <!--
          ⭐⭐ [ICR.M13] EL AVISO DE QUE ALGUIEN MAS YA LO CONTO. Edgar, 2026-11-27: «podemos dar
          un aviso: contado en otro rack, ¿estas seguro de agregar?, pero no negarlo, solo
          advertirlo». El servidor lo mandaba desde entonces y la pantalla lo tiraba.

          ⛔ AMBAR, no rojo, y sin boton de accion: NO hay nada que arreglar. El numero se sumo
          bien. Esto informa, porque sumar dos conteos del mismo producto en racks distintos es
          correcto cuando la mercancia esta en los dos lados y es un error cuando alguien conto
          de mas — y quien puede distinguirlo es la persona, no el sistema.
          ⛔ Nunca dice la cantidad ajena: el conteo es ciego.
        -->
        @if (avisos().length) {
          <div class="ic-net ic-aviso-dup" role="status">
            <span class="ic-aviso-cab"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ avisos().length === 1 ? 'Este producto ya se había contado' : avisos().length + ' productos ya se habían contado' }}</span>
            <ul class="ic-aviso-list">
              @for (v of avisos(); track v.scan_uuid) {
                <li>
                  <b>{{ v.product_name || v.sku || 'Producto' }}</b>@if (v.capture_mode === 'added') {<span> — se <b>sumó</b> a lo de @for (o of v.other_captures; track $index) {<span class="ic-aviso-donde">{{ o.aisle_code || 'el montón' }}</span>@if (o.counted_by_name) {<span> ({{ o.counted_by_name }})</span>}@if (!$last) {<span>, </span>}}</span>} @else {<span> — <b>reemplazó</b> tu captura@if (v.previous_own_qty !== null) {<span> de {{ v.previous_own_qty }}</span>} en este rack</span>}
                  <!--
                    ⭐⭐ [ICR.M33] Si el producto esta en DOS repisas del mismo anaquel, la
                    segunda captura pisa a la primera y se pierden las piezas de la primera.
                    Medido en el folio del 2-dic: le pasa a 3 de 61 productos. El aviso
                    informaba el dano y dejaba a la persona hacer la suma de cabeza y volver a
                    escanear. Ahora la ofrece en un toque, con la cuenta hecha a la vista.
                  -->
                  @if (v.capture_mode === 'correction' && v.previous_own_qty !== null) {
                    <button pButton size="small" severity="secondary" class="ic-aviso-sumar"
                            [disabled]="sumando() === v.scan_uuid" (click)="sumarAviso(v)">
                      <span class="p-button-label">Sumar: {{ v.previous_own_qty }} + {{ v.cantidad }} = {{ v.previous_own_qty + v.cantidad }}</span>
                    </button>
                  }
                </li>
              }
            </ul>
            <button pButton [text]="true" size="small" severity="secondary" class="ic-aviso-ok" (click)="limpiarAvisos()"><span class="p-button-label">Entendido</span></button>
          </div>
        }
        <!-- Escaneos rechazados por el servidor (folio cerrado / segregación): no se
             reintentan, pero NO desaparecen en silencio — el contador los ve y avisa. -->
        @if (discarded().length) {
          <div class="ic-net ic-net-off ic-net-discarded" role="alert">
            <span><i class="pi pi-exclamation-triangle"></i> {{ discarded().length }} escaneo(s) rechazado(s) — no llegaron al conteo. Avisa al supervisor.</span>
            <ul class="ic-discarded-list">
              @for (d of discarded(); track d.scan_uuid) {
                <li><b>{{ d.quantity }}</b> · {{ d.barcode || d.product_id }} <small>{{ d.motivo_descarte }}</small></li>
              }
            </ul>
          </div>
        }

        @if (selectedFolioId() && !sessionActive() && justFinishedPass() === null) {
          <!-- Pantalla de inicio: arrancar la jornada de conteo -->
          <div class="ic-start">
            <i class="pi pi-stopwatch"></i>
            <h2>Fase {{ currentPass() }} · {{ currentPass() === 1 ? 'Primer conteo' : 'Segundo conteo (ciego)' }}</h2>
            <p>Al iniciar entras en modo conteo: la app queda fija en esta pantalla hasta que toques <b>Terminar</b>.</p>
            <button pButton class="ic-start-btn" [loading]="starting()" (click)="startCount()"><span class="p-button-icon p-button-icon-left pi pi-play" aria-hidden="true"></span><span class="p-button-label">Iniciar conteo</span></button>
          </div>
        }

        @if (justFinishedPass() !== null) {
          <!--
            Jornada terminada.

            [ICR.M5] El rótulo dice lo que PASÓ, no lo que se esperaba: decía «Registramos tu
            conteo» aunque quedaran escaneos en la cola, que es exactamente el silencio de E4.
            Con cola sucia la tarjeta se pone en rojo y nombra el número — es el momento en que
            alguien se va de la sucursal, y la regla operativa es que nadie se va con la cola
            en rojo. El botón «Reintentar» está arriba, en la caja de la cola.
          -->
          <div class="ic-done" [class.ic-done-sucia]="colaSucia()">
            <i class="pi" [class.pi-check-circle]="!colaSucia()" [class.pi-exclamation-triangle]="colaSucia()"></i>
            <h2>Fase {{ justFinishedPass() }} terminada</h2>
            @if (ambiguos().length) {
              <!-- Va primero: estos SI cuentan como pendientes, pero reintentar no los mueve
                   — lo que falta es que alguien diga qué producto contó, arriba. -->
              <p><b>{{ ambiguos().length }}</b> escaneos esperan que digas qué producto contaste. Resuélvelos arriba antes de irte: así como están, no entran al folio.</p>
            } @else if (offline.pending() > 0) {
              <!-- [ICR.M51] Lo que sube solo pide ESPERAR; lo ambiguo pide CONTESTAR. Son dos frases. -->
              <p>Faltan <b>{{ offline.pending() }}</b> escaneos por subir. No cierres la app ni te vayas hasta que llegue a cero.</p>
            } @else if (discarded().length) {
              <p>Tu conteo subió, pero <b>{{ discarded().length }}</b> escaneos quedaron rechazados y no entraron al folio. Avisa al supervisor antes de irte.</p>
            } @else {
              <p>Todo lo que contaste ya se subió. Espera a que el supervisor habilite la siguiente fase o cierre el folio.</p>
            }
            <button pButton [text]="true" severity="secondary" (click)="startCount()"><span class="p-button-icon p-button-icon-left pi pi-replay" aria-hidden="true"></span><span class="p-button-label">Volver a contar esta fase</span></button>
          </div>
        }

        @if (sessionActive()) {
          <!--
            [ICR.M12] EL AVANCE va FUERA de lo pegado, a proposito.

            «Llevas N» no se consulta mientras se teclea: se mira al levantar la vista. Si
            viaja pegado arriba, roba 24px a lo que SI se mira, que es el producto. Medido el
            2026-11-28: con el progreso adentro, la barra pegada crecia a ~150px y tapaba la
            unidad y la mitad del campo de cantidad — y la captura de pantalla lo desmintio
            despues de que el rect dijera que «se veian».
          -->
          <div class="ic-avance">
            <div class="ic-avance-barra"><div class="ic-avance-fill" [style.width.%]="pct()"></div></div>
            <p class="ic-avance-meta">
              <!-- [ICR.M12] La fase baja acá: ocupaba lugar en la fila pegada y el rack lo necesita. -->
              <span class="ic-fase"><i class="pi pi-stopwatch" aria-hidden="true"></i> Fase {{ currentPass() }}</span>
              <span aria-hidden="true">·</span>
              <span>llevas <b>{{ progress()?.mine ?? 0 }}</b></span>
              <span aria-hidden="true">·</span>
              <span>el folio <b>{{ progress()?.counted ?? 0 }}</b>/<b>{{ progress()?.total ?? 0 }}</b></span>
            </p>
          </div>

          <!--
            [ICR.M12] LA ZONA PEGADA: las dos unicas cosas que no pueden perderse mientras se
            teclea con el teclado abierto — DONDE estoy parada (el rack) y QUE tengo en la
            mano (el producto). Todo lo demas se desplaza.

            ⛔ El rack es el LUGAR FISICO desde donde se cuenta, no el que el catalogo le
            asigna al producto.

            ⭐⭐ [ICR.M8b] YA NO SE ELIGE: el sistema lo ENTREGA. Edgar, 2026-11-30: «debemos
            asignar todo automaticamente para dejar lo menos posible al error humano». Antes
            habia un desplegable con los racks del almacen — tres toques por rack (abrir,
            buscar, elegir), nada que impidiera que dos personas eligieran el mismo, y en
            Yurecuaro salia VACIO porque leia un catalogo muerto. Ahora la cola bloquea un
            rack a tu nombre y «Termine» cierra y trae el siguiente en el mismo viaje.
          -->
          <div class="ic-barra">
            <div class="ic-barra-fila">
              @if (rackActual(); as r) {
                <span class="ic-rack-chip" [attr.aria-label]="'Estás contando en ' + (r.name || r.code)">
                  <i class="pi pi-map-marker" aria-hidden="true"></i>
                  <b class="ic-rack-code">{{ r.code }}</b>
                  @if (r.name) { <span class="ic-rack-name">{{ r.name }}</span> }
                </span>
                <button pButton size="small" class="ic-rack-listo" [loading]="cerrandoRack()"
                        (click)="terminarRack()"
                        [attr.aria-label]="'Terminé el rack ' + r.code + ', dame el siguiente'">
                  <span class="p-button-icon pi pi-check" aria-hidden="true"></span>
                  <span class="ic-rack-listo-txt">Terminé</span>
                </button>
              } @else if (pidiendoRack()) {
                <span class="ic-rack-esperando"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Buscando tu rack…</span>
              } @else if (colaAgotada()) {
                <!--
                  [ICR.M8b] El hueco se DECLARA (regla 11): «no queda nada» y «no te toca nada»
                  son cosas distintas, y el servidor las distingue. El motivo viene de el.
                -->
                <span class="ic-sin-racks"><i class="pi pi-flag" aria-hidden="true"></i> {{ colaAgotada() }}</span>
              } @else {
                <span class="ic-sin-racks"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> Sin rack asignado · todo cae en el montón</span>
              }
              <!--
                «Terminar» cierra la jornada y es lo unico irreversible de esta pantalla.
                Con el pulgar sobre el teclado no puede compartir fila con lo que se toca
                cien veces por hora, asi que queda al extremo y solo con su icono + rotulo
                accesible (Von Restorff al reves: lo peligroso no se destaca, se aparta).
              -->
              <button pButton severity="success" size="small" class="ic-terminar" [loading]="finishing()" (click)="finishCount()" aria-label="Terminar la jornada de conteo"><span class="p-button-icon pi pi-flag-fill" aria-hidden="true"></span></button>
            </div>
            <!--
              [ICR.M12] QUE ESTOY CONTANDO, pegado junto a DONDE ESTOY.

              Estaba abajo, dentro de la tarjeta de captura, y al enfocar la cantidad con el
              teclado abierto el navegador lo desplazaba fuera de la vista: la persona tecleaba
              un numero sin el nombre del producto a la vista. Son las dos unicas cosas que no
              pueden perderse mientras se teclea — donde estoy parada y que tengo en la mano —,
              asi que viajan juntas y no se van con el desplazamiento.
            -->
            @if (resolving()) {
              <div class="ic-prod ic-prod-loading"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Buscando producto…</div>
            } @else if (resolved()) {
              <div class="ic-prod ic-prod-ok" aria-live="polite">
                <i class="pi pi-check-circle" aria-hidden="true"></i>
                <div class="ic-prod-info">
                  <span class="ic-prod-name">{{ resolved()?.product_name }}</span>
                  <span class="ic-prod-meta">{{ resolved()?.sku }}@if (resolved()?.brand_name) { · {{ resolved()?.brand_name }} }@if (resolved()?.location) { · ubic. {{ resolved()?.location }} }</span>
                </div>
              </div>
            } @else if (candidatos().length) {
              <!--
                [ICR.M49] Buscar por descripcion casi siempre casa con varios. Antes el 409 se
                veia como "codigo no reconocido" y la persona contaba a ciegas; la pregunta
                llegaba despues, en la bandeja de ambiguos. Se pregunta AQUI, antes de contar.
              -->
              <div class="ic-prod ic-prod-warn ic-elegir">
                <span class="ic-elegir-cab">{{ candidatosTotal() }} productos coinciden. Toca el que contaste:</span>
                @for (c of candidatos(); track c.product_id) {
                  <button pButton type="button" severity="secondary" size="small" class="ic-ambiguo-btn"
                          (click)="elegirProducto(c)"><span class="p-button-label">{{ c.product_name || c.sku || 'Producto sin nombre' }}@if (c.sku) { &middot; {{ c.sku }} }</span></button>
                }
                @if (candidatosTotal() > candidatos().length) {
                  <span class="ic-elegir-mas">Si no esta aqui, escribe una palabra mas (la marca o el tamano).</span>
                }
              </div>
            } @else if (notFound()) {
              @if (!offline.online()) {
                <div class="ic-prod ic-prod-warn"><i class="pi pi-cloud" aria-hidden="true"></i> Sin conexión — se registra y se identifica al subir.</div>
              } @else {
                <div class="ic-prod ic-prod-bad"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Código no reconocido en el catálogo</div>
              }
            }
          </div>

          <div class="ic-work">
          <!-- Captura -->
          <div class="ic-capture">
            <!--
              [ICR.M31] El campo del código es un IDENTIFICADOR, no prosa. Sin autocorrect,
              autocapitalize y spellcheck apagados, el teclado del celular puede corregir o
              capitalizar lo que la persona teclea a mano y el código deja de machar — y el
              defecto se ve como «el producto no existe», que manda a buscar el problema al
              catálogo en vez de al teclado. enterkeyhint="send" hace que la tecla diga
              «Enviar» en vez de un salto de línea genérico, que es lo que el Enter hace acá.
              (Guía «forms» de modern-web-guidance.)
              ⛔ Sin acentos graves acá adentro: cierran el template literal (TS1010).
            -->
            <label class="ic-label" for="ic-code">Código de barras</label>
            <div class="ic-code-row">
              <input
                #codeInput
                id="ic-code"
                pInputText
                type="text"
                inputmode="numeric"
                autocomplete="off"
                autocorrect="off"
                autocapitalize="none"
                spellcheck="false"
                enterkeyhint="send"
                [(ngModel)]="code"
                (keydown.enter)="onCodeEnter()"
                placeholder="Escanea, o teclea código, SKU o nombre"
                class="ic-input ic-input-code"
              />
              @if (scanSupported()) {
                <button pButton type="button" class="ic-scan-btn" aria-label="Escanear con la cámara" pTooltip="Escanear con la cámara" (click)="startScan()"><span class="p-button-icon p-button-icon-left pi pi-camera" aria-hidden="true"></span></button>
              }
            </div>

            <!-- Overlay de cámara — pantalla completa solo mientras escaneás. -->
            @if (scanning()) {
              <div class="ic-scan-overlay" role="dialog" aria-label="Escanear código de barras" (keydown.escape)="stopScan()">
                <video #scanVideo class="ic-scan-video" playsinline muted></video>
                <div class="ic-scan-mask">
                  <div class="ic-scan-frame"></div>
                  <p class="ic-scan-hint">Apunta al código de barras</p>
                </div>
                <button #scanCancel pButton class="ic-scan-cancel" (click)="stopScan()"><span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span><span class="p-button-label">Cancelar</span></button>
              </div>
            }

            <!-- [ICR.M12] El producto reconocido se MOVIÓ a la zona pegada, junto al rack. -->

            <!--
              [IC.F24] EN QUE UNIDAD se cuenta, antes de teclear el numero.
              El teorico del folio esta en la unidad nativa del almacen, y hasta hoy la pantalla
              no la nombraba: el campo decia «Cantidad fisica» a secas. Medido en prod: 2,596 de
              3,364 articulos (77 %) tienen un factor de 12 o mas, asi que contar cajas donde el
              sistema espera paquetes equivoca la varianza por el factor.
              El valor por defecto es el del codigo que viene con el SKU (is_primary, que son
              todos kepler_base con factor 1). El selector solo aparece cuando hay mas de una.
            -->
            <!--
              [ICR.M12] CUANTO y DE QUE son UN SOLO dato, asi que van en una sola fila.

              Estaban en dos bloques separados por 56px, y con el teclado abierto esa franja
              caia justo detras de la barra pegada: la unidad no se veia mientras se tecleaba
              el numero. Medido el 2026-11-28, y el desplazamiento NO lo arreglaba — la pagina
              ya esta al final del scroll y no queda recorrido que dar.
              Juntas tambien se leen mejor: «12 PAQ» es una frase, «12» y «PAQ» a 56px no.
            -->
            <label class="ic-label" for="ic-qty">Cantidad física</label>
            <div class="ic-cantidad-fila">
              <!--
                ⛔⛔ [ICR.M59] EL CAMPO ACEPTA DECIMALES, Y ANTES NO.

                Edgar, 2026-12-01: «mismo problema con las unidades en kg, medio kilo o asi».
                Tenia razon y era peor de lo que parece: un p-inputnumber SIN maxFractionDigits
                es literalmente la configuracion "integer only" de PrimeNG (verificado en su
                documentacion, v22.1.4, no de memoria). O sea que medio kilo NO SE PODIA
                TECLEAR: el campo lo redondeaba y nadie veia por que.

                Tres decimales porque es EXACTAMENTE lo que el servidor guarda: la cantidad
                se normaliza con toFixed(3). Un campo que acepta menos de lo que la base
                almacena pierde datos en silencio; uno que acepta mas promete una precision
                que no existe. Medido en el folio vivo: 2 renglones tienen teorico
                fraccionario, asi que la fraccion no es un caso hipotetico.
              -->
              <p-inputnumber
                #qtyInput
                appCantidadFisica
                inputId="ic-qty"
                [(ngModel)]="qty"
                mode="decimal"
                [minFractionDigits]="0"
                [maxFractionDigits]="3"
                [min]="0"
                [max]="TOPE_CANTIDAD"
                [showButtons]="true"
                buttonLayout="horizontal"
                incrementButtonIcon="pi pi-plus"
                decrementButtonIcon="pi pi-minus"
                inputStyleClass="ic-input ic-input-qty"
                (onKeyDown)="onQtyKey($event)"
                placeholder="0"
              ></p-inputnumber>
              <!--
                ⭐⭐ [ICR.M46] EL SELECTOR SALE SIEMPRE, no solo cuando el catalogo declara dos.
                Edgar, contando: «las unidades de medida siguen sin permitirlas cambiar; deberia
                ser un selector». Medido en el folio del 1-dic: de 136 productos, **113 (83%)
                declaran UNA sola unidad**, asi que en 8 de cada 10 escaneos no habia selector y
                quien tenia una tarima de cajas enfrente tenia que abrirlas o multiplicar de
                cabeza.
                La opcion «Otra unidad...» pide cuantas piezas trae, porque el factor NO se puede
                inventar: medido, el del ERP coincide con el del catalogo en 4.1% de los casos.
                Lo declara quien tiene la caja en la mano y queda registrado con esa procedencia.
              -->
              @if (resolved()) {
                @if (opcionesDeUnidad().length > 1 || unidad()) {
                  <p-select
                    inputId="ic-unidad"
                    [options]="opcionesDeUnidad()"
                    [(ngModel)]="unidad"
                    (onChange)="alCambiarUnidad()"
                    optionLabel="etiqueta"
                    optionValue="unit"
                    class="ic-unidad"
                    ariaLabel="Unidad en la que estás contando"
                  ></p-select>
                }
                @if (unidadOtra()) {
                  <!--
                    ⛔⛔ [ICR.M55] AQUI YA NO SE PIDE EL FACTOR. Edgar, 2026-12-01: «si es caja
                    se declara en caja, si es pieza se declara pieza, por eso el selector de
                    unidad de medida». El selector existe para declarar la UNIDAD; convertir
                    cajas a piezas es trabajo del catalogo, no de quien esta parado frente al
                    anaquel con la caja en la mano. Se captura «10 CJA» y asi se guarda; la
                    equivalencia la pone despues el supervisor, y hasta entonces el folio no
                    se puede reconciliar (bloqueo sin_equivalencia).
                  -->
                  <div class="ic-otra-unidad">
                    <input pInputText class="ic-input ic-otra-nombre" [(ngModel)]="otraUnidad"
                           placeholder="CAJA" autocapitalize="characters" autocorrect="off"
                           spellcheck="false" aria-label="Nombre de la unidad, por ejemplo CAJA" />
                    <span class="ic-otra-ayuda">Cuenta en {{ otraUnidad() || 'esa unidad' }} y teclea cuántas hay. No necesitas saber cuántas piezas trae.</span>
                  </div>
                }
                @if (false) {
                  <!--
                    ⛔ Medido el 2026-11-28 en Yurecuaro: 1,420 de 2,016 articulos (70.5 %)
                    declaran UNA sola unidad, asi que esto es lo que ve la persona en 7 de cada
                    10 escaneos — y 345 de esos productos tienen caja. No se puede ofrecer
                    «cajas» donde el catalogo no la declara sin inventar el factor (el del ERP
                    coincide con el del catalogo en 21 de 511, 4.1 %). Queda como DEUDA con
                    nombre en el anexo 3.2f: preguntarle a quien tiene la caja en la mano.
                  -->
                  <span class="ic-unidad-chip" [attr.aria-label]="'Se cuenta en ' + unidad()">{{ unidad() }}</span>
                  @if (sinEquivalencia()) {
                    <!-- [ICR.M55] Se DICE, no se esconde: la captura vale y la conversion falta. -->
                    <span class="ic-unidad-chip ic-unidad-falta">falta equivalencia</span>
                  }
                } @else {
                  <span class="ic-unidad-chip ic-unidad-falta" aria-label="Este producto no tiene unidad declarada en el catálogo">
                    <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> sin unidad
                  </span>
                }
              }
            </div>
            <!--
              ⛔⛔ [ICR.M33] SIN CONEXION este letrero MENTIA, y mentia en el 100% de los
              escaneos. El catalogo que se descarga para trabajar sin red no guarda las
              unidades, asi que al caerse la señal unidad() queda vacia SIEMPRE y la pantalla
              afirmaba «este producto no tiene unidad en el catalogo» de los 61 productos --
              cuando casi todos si la tienen. Un aviso que suena 61 veces deja de significar
              algo, y encima acusa al catalogo de un hueco que es de la cache.
              Lo que no se pudo medir se DECLARA (regla 11): sin red decimos que no podemos
              confirmarla, no que no existe.
            -->
            @if (resolved() && !unidad()) {
              @if (!offline.online()) {
                <p class="ic-unidad-aviso">Sin conexión: no puedo confirmar la unidad de este producto. Cuenta como venga; al volver la señal se verifica.</p>
              } @else {
                <p class="ic-unidad-aviso">Este producto no tiene unidad en el catálogo. Cuenta como venga y avisa al supervisor.</p>
              }
            }

            <!--
              [ICR.M6] LA CUENTA, ANTES DE ACEPTAR.

              Contar en cajas multiplica el error por el factor, y NINGUNA base sabe cuántas
              piezas trae la caja que está en el anaquel: medido en prod el 2026-11-27 para
              Yurécuaro, de los 133 productos con código de caja el factor del catálogo y el
              del ERP discrepan en 123 de 134 comparaciones. Si alguien cuenta 3 cajas, la
              caja real trae 12 y el sistema cree 24, registramos 72 donde hay 36.

              Entonces la pantalla no esconde la multiplicación: la escribe, con el factor
              suelto, para que se verifique contra la caja que la persona tiene en la mano.
              El factor sale del resolvedor (catalog.product_barcodes) — no se inventa, y sin
              unidad nativa no se afirma ninguna conversion: el bloque entero no se pinta.

              Sólo aparece cuando se cuenta en una unidad que NO es la nativa: en el caso
              común —un solo código, factor 1— la tarjeta queda exactamente como estaba.
            -->
            @if (conversion(); as c) {
              <div class="ic-conversion">
                <span class="ic-conversion-cuenta">{{ c.cantidad | number: '1.0-3' }} {{ c.unidad }} × {{ c.factor | number: '1.0-3' }} = <b>{{ c.total | number: '1.0-3' }} {{ c.nativa }}</b></span>
                <span class="ic-conversion-verifica">Verifica que 1 {{ c.unidad }} traiga {{ c.factor | number: '1.0-3' }} {{ c.nativa }}. Si no, cambia la unidad y avisa al supervisor.</span>
              </div>
            }

            <!--
              [ICR.M6] El botón dice lo que va a ESCRIBIR, no lo que hace. Lo último que toca
              el pulgar es la cifra que queda en el folio, en la unidad del teórico.
              ⛔ PrimeNG 22: la directiva pButton ignora el atributo label — el texto va en el span, como el resto
              de los botones de esta pantalla.
            -->
            <button pButton class="ic-submit" [loading]="submitting()" [disabled]="!code() || qty() === null || qty() === undefined" (click)="submit()"><span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">@if (conversion(); as c) { Registrar {{ c.total | number: '1.0-3' }} {{ c.nativa }} } @else { Registrar conteo }</span></button>
          </div>

          <!-- Feed de últimos conteos -->
          @if (feed().length) {
            <div class="ic-feed">
              <h3>Últimos conteos</h3>
              @for (e of feed(); track e.ts) {
                <div class="ic-feed-row" [class.ic-feed-borrada]="e.borrada">
                  <div class="ic-feed-main">
                    <span class="ic-feed-name">{{ e.name || e.sku || '—' }}</span>
                    @if (e.sku) { <span class="ic-feed-sku">{{ e.sku }}</span> }
                  </div>
                  <span class="ic-feed-qty">{{ e.qty }}</span>
                  @if (e.editada && !e.borrada) {
                    <!-- [ICR.M50] Un solo renglon por producto: el vigente, con la hora en que se corrigio. -->
                    <span class="ic-feed-editada">corregido {{ hora(e.ts) }}</span>
                  }
                  <p-tag
                    [value]="slotLabel(e.slot)"
                    [severity]="e.slot === 'count_2' ? 'success' : (e.slot === 'count_3' ? 'warn' : 'info')"
                  ></p-tag>
                  <!--
                    [ICR.M37] Corregir y borrar lo recien contado. Hasta hoy el feed era un
                    recibo que no se podia deshacer: una cantidad mal tecleada se quedaba en
                    el inventario y la unica salida era volver a escanear de memoria.
                  -->
                  @if (!e.borrada) {
                    <button pButton [text]="true" size="small" severity="secondary" class="ic-feed-accion"
                            [attr.aria-label]="'Corregir ' + (e.name || e.sku || 'este conteo')"
                            (click)="corregirDelFeed(e)"><span class="p-button-label">Corregir</span></button>
                    <button pButton [text]="true" size="small" severity="danger" class="ic-feed-accion"
                            [disabled]="borrando() === e.ts.toISOString()"
                            [attr.aria-label]="'Borrar el conteo de ' + (e.name || e.sku || 'este producto')"
                            (click)="borrarDelFeed(e)"><span class="p-button-label">Borrar</span></button>
                  } @else {
                    <span class="ic-feed-borrada-txt">borrada</span>
                  }
                </div>
              }
            </div>
          }
          </div>
        }
      }
    </div>
  `,
  styles: [`
    /* Layout responsive — móvil/tablet-portrait: 1 columna enfocada. En ≥900px
       (tablet-landscape, laptop; y el modo-foco que va a pantalla completa sin
       sidebar) pasa a 2 columnas: captura sticky | feed, usando el espacio que
       antes quedaba muerto. La columna ancha solo aplica mientras se cuenta. */
    .ic-page { max-width: 560px; margin: 0 auto; }
    .ic-work { display: flex; flex-direction: column; }
    @media (min-width: 56.25rem) {
      .ic-page.is-counting { max-width: 1080px; }
      .ic-page.is-counting .ic-work { display: grid; grid-template-columns: minmax(0, 520px) 1fr; gap: 1.5rem; align-items: start; }
      .ic-page.is-counting .ic-capture { position: sticky; top: 1rem; margin-bottom: 0; }
    }

    /* Empty state operacional (sin folio) — voz técnica, sin CTA (lo abre el supervisor). */
    .ic-empty { text-align: center; padding: 3rem 1rem; color: var(--text-muted, #52525B); }
    .ic-empty i { font-size: 2.5rem; opacity: .5; display: block; margin-bottom: .75rem; color: var(--text-faint, #A1A1AA); }
    .ic-empty p { margin: 0 0 .25rem; font-weight: 600; color: var(--text-main, #09090B); }
    .ic-empty small { color: var(--text-muted, #52525B); }

    /* Selector de folio */
    .ic-folio-row { margin-bottom: 1rem; }
    :host ::ng-deep .ic-folio-select { width: 100%; }

    /* Estados de jornada (arranque / terminada) — card hairline, sin sombra (regla elevación). */
    .ic-start, .ic-done { text-align: center; padding: 2.5rem 1.25rem; background: var(--card-bg, #fff); border: 1px solid var(--border-color, #E4E4E7); border-radius: var(--r-lg, 16px); }
    .ic-start i, .ic-done i { font-size: 2.75rem; display: block; margin-bottom: .75rem; }
    .ic-start i { color: var(--action, #f05a28); }
    .ic-done i { color: var(--ok-fg, #16a34a); }
    /* [ICR.M5] Cola sucia al terminar: el check verde sería un rótulo que miente. */
    .ic-done-sucia { border-color: var(--bad-fg, #dc2626); }
    .ic-done-sucia i { color: var(--bad-fg, #dc2626); }
    .ic-done-sucia p { color: var(--bad-soft-fg, #991b1b); }
    .ic-done-sucia p b { font-family: var(--font-mono, monospace); font-variant-numeric: tabular-nums; }
    .ic-start h2, .ic-done h2 { font-size: 1.2rem; margin: 0 0 .4rem; color: var(--text-main, #09090B); }
    .ic-start p, .ic-done p { color: var(--text-muted, #52525B); margin: 0 auto 1.25rem; max-width: 34ch; line-height: 1.45; }
    :host ::ng-deep .ic-start-btn { padding: .9rem 2rem; font-size: 1.05rem; min-height: 48px; }

    /* Banner "conteo en curso" */
    /*
      [ICR.M12] La barra unica: fase + rack + «Terminar», y debajo el progreso en 3px.
      Reemplaza a .ic-phase-banner + .ic-progress, que juntos pagaban ~140px arriba del
      trabajo. Medido con el teclado abierto (~420px de alto), ese precio dejaba el boton
      de registrar fuera de la pantalla.
    */
    /*
      ⭐ PEGADA ARRIBA (Edgar, 2026-11-27: «debemos mostrar qué rack está contando para evitar
      confusiones»). Medido el 2026-11-28: al enfocar la cantidad con el teclado abierto, el
      navegador desplaza para que el boton de registrar entre, y el rack se iba 135px arriba
      de la pantalla. Un rack que se ve sólo cuando no estás capturando no evita ninguna
      confusión: se ve JUSTO mientras tecleás o no sirve.
      Fondo opaco y no translúcido: si no, el contenido se lee por debajo al desplazar.
    */
    /*
      ⛔⛔ [ICR.M35] ESTA BARRA ERA CASI BLANCA EN MODO OSCURO, y es la barra que lleva el
      nombre del producto, el campo de cantidad y el boton Registrar -- o sea, el trabajo.

      La causa no era el color: era un TOKEN FANTASMA. Pedia --surface-page, que NO EXISTE en
      tokens.css (medido: 1 solo uso en todo el repo, y cero definiciones), asi que siempre
      ganaba el respaldo #FAFAF9. Mezclado con el naranja daba #f9eae4 en los DOS temas, y
      encima iba texto --text-main, que en oscuro vale #FAFAFA.
      Medido: texto a 1.12:1 y el atenuado a 2.19:1, contra un piso de 4.5. Invisible.

      Va --card-bg, que si existe y vale #18181B en oscuro: 16.97:1 en los dos modos.
      ⭐ La leccion no es el token que elegi: es que un respaldo CLARO sobre un token que no
      existe rompe el modo oscuro EN SILENCIO -- el CSS es valido y nada se queja.
    */
    .ic-barra { position: sticky; top: 0; z-index: 5; margin-bottom: .75rem; padding: .4rem .45rem .5rem; border-radius: var(--r-md, 12px); background: color-mix(in srgb, var(--action, #f05a28) 10%, var(--card-bg, #fff)); }
    /*
      ⛔ Una barra pegada TAPA lo que el navegador desplaza debajo de ella, y el desplazamiento
      lo hace solo al enfocar un campo con el teclado abierto. Medido el 2026-11-28: sin esto,
      al tocar «Cantidad física» el nombre del producto y la unidad quedaban DETRÁS de la barra
      — el rect decía «dentro del viewport» y la captura mostraba que no se veían.
      scroll-margin-top le dice al navegador donde empieza de verdad el contenido.
      ⛔ SIN ACENTOS GRAVES en este bloque: es un template literal de JS y uno solo lo CIERRA.
      Ya paso tres veces (TS1010 «Failed to resolve styles at position 1 to a string»).
    */
    .ic-capture, .ic-capture input, .ic-capture .p-inputnumber, .ic-submit {
      /* --ic-pegado lo escribe el componente midiendo la barra; 10rem es el piso si no corre. */
      scroll-margin-top: calc(var(--ic-pegado, 10rem) + 5.5rem);
    }
    .ic-barra-fila { display: flex; align-items: center; gap: .5rem; }
    .ic-fase { font-weight: 700; color: var(--text-main, #09090B); white-space: nowrap; }
    .ic-fase i { margin-right: .25rem; color: var(--action, #f05a28); }
    /*
      [ICR.M8b] El rack ENTREGADO. Se come el espacio sobrante: es lo que la persona tiene que
      poder leer entero, y ya no es un control — es un rotulo, porque no hay nada que elegir.

      El codigo va grande (es lo que esta impreso en el carton del anaquel y lo que la persona
      compara de un vistazo); el nombre largo va chico y se recorta, porque sirve para confirmar,
      no para buscar. Jerarquia por tamano + contraste, no por color (Q.5).
    */
    .ic-rack-chip {
      flex: 1 1 auto; min-width: 0; display: flex; align-items: baseline; gap: .4rem;
      padding: .3rem .55rem; border-radius: var(--radius-md, .5rem);
      background: color-mix(in srgb, var(--action, #f05a28) 10%, transparent);
    }
    .ic-rack-chip i { color: var(--action, #f05a28); align-self: center; }
    .ic-rack-code { font-size: var(--fs-md, 1rem); font-weight: 800; letter-spacing: .02em; white-space: nowrap; color: var(--text-main, #09090B); }
    .ic-rack-name { font-size: var(--fs-xs); color: var(--fg-2, #52525B); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    /* El boton que se usa a cada rack: area tactil completa y rotulo visible, no solo icono. */
    .ic-rack-listo { flex: none; min-height: 44px; }
    .ic-rack-listo-txt { margin-left: .3rem; }
    .ic-rack-esperando { flex: 1 1 auto; font-size: var(--fs-xs); color: var(--fg-2, #52525B); display: flex; align-items: center; gap: .35rem; }
    /*
      [ICR.M22] La cabecera reparte: el titulo a la izquierda y la UNICA salida a la derecha.
      Sin marco, este boton es la forma de volver — asi que area tactil de 44px aunque sea
      secundario, y rotulo visible, no solo icono.
    */
    .ic-head { display: flex; align-items: flex-start; justify-content: space-between; gap: .75rem; }
    .ic-salir { flex: none; min-height: 44px; }
    /*
      [ICR.M13] El aviso de duplicado. Ambar y SIN boton de accion: no hay nada que arreglar.
      ⛔ El color del texto va con --warn-soft-fg, no con --warn-fg: medido, --warn-fg sobre
      blanco da 2.15:1 y no pasa AA como texto (sirve para rellenos, iconos y bordes).
    */
    .ic-aviso-dup {
      /*
        ⛔ COLUMNA, no fila. .ic-net es flex en fila y con un parrafo largo partia el titulo en
        cuatro renglones de dos palabras a la izquierda y empujaba el boton FUERA de la caja
        (medido en 420px el 2026-11-30: «Entendido» se leia «ntendid»). align-items: stretch
        para que la lista y el boton ocupen el ancho, no el alto de una fila.
      */
      flex-direction: column; align-items: stretch; gap: .3rem;
      border: 1px solid color-mix(in srgb, var(--warn-fg, #F59E0B) 45%, transparent);
      background: color-mix(in srgb, var(--warn-fg, #F59E0B) 8%, transparent);
      color: var(--warn-soft-fg, #92400E);
    }
    .ic-aviso-cab { display: flex; align-items: center; gap: .4rem; }
    .ic-aviso-list { margin: 0; padding-left: 1.1rem; font-size: var(--fs-xs); line-height: 1.5; }
    /*
      ⛔ El nombre del producto NO va monoespaciado: .ic-net b lo pone asi porque ahi los <b>
      son cifras (tabular-nums). Aqui son nombres, y el mono los vuelve mas dificiles de leer.
    */
    .ic-aviso-list b { font-family: inherit; font-variant-numeric: normal; }
    .ic-aviso-donde { font-weight: 700; }
    /*
      [ICR.M33] Los dos botones del aviso, a 44px. Medido antes: «Entendido» y «Reintentar»
      daban 72x27 contra el piso tactil de 44, y «Reintentar» es justo el que se aprieta de
      pie y con prisa cuando la cola se traba. El de sumar es el que recupera piezas: no
      puede ser el mas chico de la pantalla.
    */
    .ic-aviso-ok { align-self: flex-end; }
    /*
      ⛔ Sin ::ng-deep: pButton es una directiva sobre un button NATIVO de esta plantilla, asi
      que el atributo de alcance del componente ya cae sobre el y basta la clase. La compuerta
      «cascada» frena el ::ng-deep nuevo y tenia razon: lo habia puesto de reflejo.
      font-variant-numeric se hereda al rotulo, que es lo unico que necesitaba la cifra.
      ⛔ Y sin acentos graves aca adentro: parten el bloque de estilos (TS1005).
    */
    .ic-aviso-ok, .ic-aviso-sumar { min-height: 44px; }
    .ic-aviso-sumar { display: block; margin-top: .4rem; font-variant-numeric: tabular-nums; }
    /*
      Lo irreversible, apartado y con area tactil de 44px (Fitts en puntero grueso).
      ⛔ SIN ::ng-deep, a proposito. La clase va en el <button> de ESTA plantilla, asi que el
      encapsulado le pone su atributo y el selector compila a .ic-terminar[_ngcontent-x]:
      especificidad 0,2,0 contra el 0,1,0 de .p-button de PrimeNG, o sea que gana sin perforar
      la cascada. Perforarla costaba un +1 en check-cascada (sello 580) y esa deuda tiene que
      BAJAR, no crecer.
    */
    .ic-terminar { flex: none; width: 44px; height: 44px; padding: 0; justify-content: center; }
    .ic-sin-racks { flex: 1 1 auto; min-width: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--warn-soft-fg); display: flex; align-items: center; gap: .3rem; }
    /* El avance, FUERA de lo pegado: se mira al levantar la vista, no mientras se teclea. */
    .ic-avance { margin: 0 .1rem .6rem; }
    .ic-avance-barra { height: 3px; border-radius: 999px; background: color-mix(in srgb, var(--text-main, #09090B) 12%, transparent); overflow: hidden; }
    .ic-avance-fill { height: 100%; background: var(--action, #f05a28); border-radius: inherit; transition: width .3s var(--ease-out, ease); }
    /* «Llevas N» primero: es lo de la persona. El folio entero es del supervisor. */
    .ic-avance-meta { display: flex; gap: .4rem; margin: .3rem 0 0; font-size: var(--fs-xs); color: var(--text-muted, #52525B); }
    .ic-avance-meta b { font-family: var(--font-mono, monospace); font-variant-numeric: tabular-nums; color: var(--text-main, #09090B); font-weight: 700; }
    @media (prefers-reduced-motion: reduce) { .ic-avance-fill { transition: none; } }

    /* Banner de red (offline-first): conteos a salvo en la cola; cero pérdida. */
    .ic-net { display: flex; align-items: center; gap: .4rem; padding: .5rem .8rem; margin-bottom: 1rem; border-radius: var(--r-md, 12px); font-size: .8rem; font-weight: 600; background: var(--warn-soft-bg, #fef3c7); color: var(--warn-soft-fg, #92400e); flex-wrap: wrap; }
    /* [ICR.M40] Reintentar la descarga: 44px, se aprieta de pie. */
    .ic-cat-reintentar { min-height: 44px; flex: none; margin-left: auto; }
    /*
      [ICR.M41] «Tu trabajo esta guardado». En verde cuando todo subio y en ambar cuando
      falta: el color NUNCA va solo, los dos llevan icono y la frase lo dice en palabras.
      Usa los tokens -soft- porque son texto, no relleno.
    */
    .ic-guardado { display: flex; align-items: center; gap: .4rem; padding: .45rem .8rem; margin-bottom: .6rem; border-radius: var(--r-md, 12px); font-size: .8rem; font-weight: 600; background: var(--ok-soft-bg, #dcfce7); color: var(--ok-soft-fg, #166534); }
    .ic-guardado-falta { background: var(--warn-soft-bg, #fef3c7); color: var(--warn-soft-fg, #92400e); }
    .ic-guardado { flex-wrap: wrap; }
    .ic-guardado-ver { min-height: 44px; flex: none; }
    .ic-guardado .ic-discarded-list { flex-basis: 100%; }
    .ic-net-off { background: var(--bad-soft-bg, #fee2e2); color: var(--bad-soft-fg, #991b1b); }
    .ic-net i { font-size: 1rem; }
    /* [ICR.M5] El número de la cola, en mono tabular: se lee de reojo y no baila al cambiar. */
    .ic-net b { font-family: var(--font-mono, monospace); font-variant-numeric: tabular-nums; }
    .ic-net-discarded { flex-direction: column; align-items: flex-start; gap: .35rem; }
    :host ::ng-deep .ic-net-retry { margin-left: auto; }
    /*
      [ICR.M3] El rack vive en la barra de fase; en celular baja a su propio renglón.
      ⚠️ La clase va en el ELEMENTO p-select, no en styleClass: así alcanza al host con el
      encapsulado normal y no hace falta perforar la cascada (misma razon que .ic-unidad).
      La compuerta de cascada pide que esa deuda BAJE, no que crezca.
    */
    /* [ICR.M10] Elegir entre dos productos que comparten código: botones grandes, uno por
       renglón, porque se tocan de pie y equivocarse acá escribe el conteo en el producto que
       no es. Botón nativo con pButton, para estilarlo sin ng-deep. */
    .ic-ambiguo { display: flex; flex-direction: column; gap: .3rem; width: 100%; padding: .4rem 0 .1rem; }
    .ic-ambiguo-cab { font-size: .78rem; font-weight: 600; }
    .ic-ambiguo-sin { font-size: .78rem; font-weight: 500; opacity: .85; }
    .ic-ambiguo-btn { width: 100%; min-height: 44px; justify-content: flex-start; text-align: left; }
    .ic-discarded-list { margin: 0; padding-left: 1.1rem; font-size: .78rem; font-weight: 500; }
    .ic-discarded-list li { margin: .1rem 0; }
    .ic-discarded-list small { opacity: .8; }

    /* Progreso ciego — barra + cifras tabulares (Geist Mono). */
    /* [ICR.M12] .ic-progress / .ic-phase-banner se retiraron: los reemplaza .ic-barra. */

    /* Captura — tarjeta activa (lo que el contador mira en bucle). */
    .ic-capture { display: flex; flex-direction: column; gap: .35rem; margin-bottom: 1.5rem; background: var(--card-bg, #fff); border: 1px solid var(--border-color, #E4E4E7); border-radius: var(--r-lg, 16px); padding: 1rem 1rem 1.15rem; }
    .ic-label { font-size: var(--fs-xs); font-weight: 600; color: var(--text-muted, #52525B); text-transform: uppercase; letter-spacing: .04em; margin-top: .5rem; }
    /*
      [IC.F24] La unidad, pegada al campo de cantidad. Cuando hay una sola no se gasta un
      selector: se dice en una linea. Cuando no hay ninguna se avisa, que es distinto de callar.
    */
    /* [ICR.M12] «cuanto» y «de que» en una fila: el numero manda, la unidad lo acompana. */
    .ic-cantidad-fila { display: flex; gap: .5rem; align-items: stretch; }
    .ic-cantidad-fila .p-inputnumber { flex: 1 1 auto; min-width: 0; }
    /* El chip no es un control: dice la unidad cuando el catalogo declara una sola. */
    .ic-unidad-chip { flex: none; display: inline-flex; align-items: center; gap: .3rem; padding: 0 .7rem; border-radius: var(--r-md, 12px); background: color-mix(in srgb, var(--text-main, #09090B) 6%, transparent); font-family: var(--font-mono, monospace); font-weight: 700; font-size: var(--fs-sm); color: var(--text-main, #09090B); white-space: nowrap; }
    .ic-unidad-falta { color: var(--warn-soft-fg); background: var(--warn-soft-bg, #fef3c7); }
    .ic-unidad-aviso { margin: .35rem 0 0; font-size: var(--fs-xs); color: var(--warn-soft-fg); }
    /*
      [IC.F24] La clase va en el ELEMENTO p-select, no en styleClass: asi la regla alcanza
      al host con el encapsulado normal y no hace falta perforar la cascada, que DESIGN.md §S reserva
      para pelear contra vendor. La compuerta de cascada pide que esa deuda BAJE, no que crezca.
    */
    .ic-unidad { flex: none; min-width: 7rem; }
    .ic-label:first-child { margin-top: 0; }
    .ic-code-row { display: flex; gap: .5rem; align-items: stretch; }
    .ic-code-row .ic-input-code { flex: 1; }
    :host ::ng-deep .ic-input { font-size: 1.25rem; padding: .8rem .85rem; width: 100%; }
    :host ::ng-deep .ic-input-code { font-family: var(--font-mono, monospace); font-variant-numeric: tabular-nums; letter-spacing: .02em; }
    :host ::ng-deep .ic-input-qty { text-align: center; font-family: var(--font-mono, monospace); font-variant-numeric: tabular-nums; font-weight: 700; font-size: 1.5rem; }
    :host ::ng-deep .ic-input:focus-visible { outline: 2px solid var(--action, #f05a28); outline-offset: 1px; }
    :host ::ng-deep .p-inputnumber { width: 100%; }
    /* Steppers neutros y grandes (Fitts) — el ÚNICO naranja es el CTA "Registrar". */
    :host ::ng-deep .p-inputnumber-buttons-horizontal .p-inputnumber-button { min-width: 54px; background: var(--card-bg, #fff); border-color: var(--border-color, #E4E4E7); color: var(--text-main, #09090B); }
    :host ::ng-deep .p-inputnumber-buttons-horizontal .p-inputnumber-button:hover { background: var(--hover-bg, #F4F4F5); color: var(--text-main, #09090B); }
    :host ::ng-deep .ic-scan-btn { min-width: 56px; min-height: 56px; }
    :host ::ng-deep .ic-scan-btn .p-button-icon { font-size: 1.4rem; }

    /* Overlay de cámara — PANTALLA COMPLETA solo mientras escaneás; al cerrar
       devuelve todo el espacio al loop. Es overlay → fixed + safe-area en cancelar. */
    .ic-scan-overlay { position: fixed; inset: 0; z-index: 2000; background: #000; }
    .ic-scan-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
    .ic-scan-mask { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1rem; padding: 0 1rem; pointer-events: none; }
    .ic-scan-frame { width: min(80%, 360px); aspect-ratio: 5 / 3; border: 3px solid rgba(255,255,255,.92); border-radius: var(--r-md, 12px); box-shadow: 0 0 0 9999px rgba(0,0,0,.45); }
    .ic-scan-hint { margin: 0; color: #fff; font-weight: 600; font-size: .95rem; text-shadow: 0 1px 3px rgba(0,0,0,.7); }
    /*
      ⛔⛔ [ICR.M35] EN MODO OSCURO ESTE BOTON ERA INVISIBLE: blanco sobre blanco, 1.07:1
      contra el piso de 4.5. El fondo del boton es blanco FIJO, pero el texto usaba
      --text-main, que en oscuro vale #FAFAFA. La persona abre la camara para escanear y
      queda atrapada en una pantalla completa sin ver como salir -- y la camara se abre
      justamente cuando el codigo esta roto, o sea en el peor momento.
      El overlay es negro SIEMPRE (es video a pantalla completa), asi que sus colores no
      siguen al tema: van fijos. Medido: 17.77:1 en los dos modos.
    */
    :host ::ng-deep .ic-scan-cancel { position: absolute; left: 50%; transform: translateX(-50%); bottom: calc(1.5rem + env(safe-area-inset-bottom, 0px)); min-height: 50px; min-width: 170px; background: rgba(255,255,255,.95); color: #09090B; border: none; box-shadow: 0 4px 16px rgba(0,0,0,.4); }
    :host ::ng-deep .ic-scan-cancel:hover { background: #fff; color: #09090B; }

    /* Producto reconocido — feedback semántico tokenizado (dark-safe). */
    .ic-prod { display: flex; align-items: center; gap: .6rem; padding: .7rem .85rem; border-radius: var(--r-md, 12px); margin-top: .5rem; }
    .ic-prod i { font-size: 1.4rem; flex-shrink: 0; }
    .ic-prod-loading { background: var(--hover-bg, #F4F4F5); color: var(--text-muted, #52525B); }
    .ic-prod-ok { background: var(--ok-soft-bg, #dcfce7); color: var(--ok-soft-fg, #166534); }
    .ic-prod-ok i { color: var(--ok-fg, #16a34a); }
    .ic-prod-bad { background: var(--bad-soft-bg, #fee2e2); color: var(--bad-soft-fg, #991b1b); }
    .ic-prod-bad i { color: var(--bad-fg, #dc2626); }
    .ic-prod-warn { background: var(--warn-soft-bg, #fef3c7); color: var(--warn-soft-fg, #92400e); }
    .ic-prod-warn i { color: var(--warn-fg, #d97706); }
    .ic-prod-info { display: flex; flex-direction: column; min-width: 0; }
    .ic-prod-name { font-weight: 700; font-size: 1.05rem; line-height: 1.2; color: var(--text-main, #09090B); }
    .ic-prod-meta { font-size: .8rem; color: var(--text-muted, #52525B); font-family: var(--font-mono, monospace); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }

    /*
      [ICR.M6] La cuenta de la conversión. NO es una alarma —se dispararía en cada caja y
      dejaría de significar algo—: es el renglón que se coteja contra la caja en la mano.
      Jerarquía: primario el total en la unidad del teórico (lo que se va a escribir),
      secundario la multiplicación, terciario la instrucción de verificar.
    */
    .ic-conversion { display: flex; flex-direction: column; gap: .15rem; margin-top: .6rem; padding: .6rem .75rem; border: 1px solid var(--border-color, #E4E4E7); border-left-width: 3px; border-radius: var(--r-md, 12px); background: var(--hover-bg, #F4F4F5); }
    .ic-conversion-cuenta { font-family: var(--font-mono, monospace); font-variant-numeric: tabular-nums; font-size: var(--fs-sm); color: var(--text-muted, #52525B); }
    .ic-conversion-cuenta b { font-size: 1.15rem; font-weight: 700; color: var(--text-main, #09090B); }
    .ic-conversion-verifica { font-size: var(--fs-xs); color: var(--text-muted, #52525B); line-height: 1.35; }

    /* Submit — CTA grande, zona del pulgar. */
    .ic-submit { margin-top: 1rem; width: 100%; }
    :host ::ng-deep .ic-submit { padding: .9rem; font-size: 1.05rem; min-height: 48px; }

    /* Feed de últimos conteos */
    .ic-feed h3 { font-size: var(--fs-xs); text-transform: uppercase; letter-spacing: .05em; color: var(--text-muted, #52525B); margin: 0 0 .5rem; }
    .ic-feed-row { display: flex; align-items: center; gap: .75rem; padding: .6rem .25rem; border-bottom: 1px solid var(--border-color, #E4E4E7); flex-wrap: wrap; }
    /*
      [ICR.M37] Corregir y Borrar, a 44px de alto porque se aprietan de pie. La fila borrada
      NO se esconde: se atenua y se rotula. Si desapareciera, la persona no tendria forma de
      saber si borro el renglon que queria.
    */
    .ic-feed-accion { min-height: 44px; flex: none; }
    /*
      ⛔ [ICR.M43] Va --text-muted y NO --text-faint: medido, el faint da 2.56:1 en claro,
      bajo el piso de 4.5. Y atenuar esto de mas es contraproducente -- el renglon tachado es
      LA PRUEBA de que se borro el que se queria. Si no se puede leer, la accion destructiva
      deja de tener testigo, que es lo unico que la hacia segura. El tachado ya comunica el
      estado; el color no tiene que hacerlo ademas.
    */
    .ic-feed-borrada .ic-feed-name, .ic-feed-borrada .ic-feed-qty { text-decoration: line-through; color: var(--text-muted, #52525B); }
    .ic-feed-borrada-txt { font-size: var(--fs-xs); color: var(--text-muted, #52525B); font-style: italic; }
    .ic-feed-row:last-child { border-bottom: none; }
    /* [ICR.M50] La marca de corregido es terciaria: no compite con la cantidad. */
    .ic-feed-editada { font-size: var(--fs-xs); color: var(--text-muted, #52525B); font-variant-numeric: tabular-nums; flex: none; }
    /* [ICR.M49] La lista de candidatos ocupa el ancho y cada boton llega a 44px (Fitts, touch). */
    .ic-elegir { flex-direction: column; align-items: stretch; gap: .35rem; }
    .ic-elegir-cab { font-size: .8rem; font-weight: 600; }
    .ic-elegir-mas { font-size: .75rem; opacity: .85; }
    .ic-feed-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .ic-feed-name { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text-main, #09090B); }
    .ic-feed-sku { font-size: var(--fs-xs); color: var(--text-muted, #52525B); font-family: var(--font-mono, monospace); }
    .ic-feed-qty { font-size: 1.15rem; font-weight: 700; font-family: var(--font-mono, monospace); font-variant-numeric: tabular-nums; color: var(--text-main, #09090B); }

  `],
})
export class ComercialInventoryCountComponent {
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly svc = inject(ComercialService);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly focus = inject(CountFocusService);
  /** `[ICR.M22]` Para la única salida que queda cuando la pantalla no lleva marco. */
  private readonly router = inject(Router);
  readonly offline = inject(InventoryOfflineService);

  @ViewChild('codeInput') codeInput?: ElementRef<HTMLInputElement>;
  @ViewChild('qtyInput', { read: ElementRef }) qtyInput?: ElementRef<HTMLElement>;
  @ViewChild('scanVideo') scanVideo?: ElementRef<HTMLVideoElement>;
  @ViewChild('scanCancel', { read: ElementRef }) scanCancel?: ElementRef<HTMLElement>;

  // Escaneo por cámara (ZXing — universal: iOS Safari + Android).
  scanSupported = signal(typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia);
  scanning = signal(false);
  private reader?: BrowserMultiFormatReader;
  private controls?: IScannerControls;

  folios = signal<{ id: string; label: string; warehouse_id: string }[]>([]);
  selectedFolioId = signal<string | null>(null);
  progress = signal<InventoryCounterProgress | null>(null);
  feed = signal<FeedEntry[]>([]);
  submitting = signal(false);
  // Escaneos que el server rechazó (409): visibles para que el contador no crea
  // que sincronizó algo que en realidad nunca llegó al folio.
  discarded = signal<InventoryScanPending[]>([]);
  private flushTimer: ReturnType<typeof setInterval> | null = null;

  // Jornada de conteo: el contador la abre con "Iniciar" y la cierra con
  // "Terminar". Mientras está activa → modo foco (nav oculto, guard al salir).
  sessionActive = signal(false);
  starting = signal(false);
  finishing = signal(false);
  justFinishedPass = signal<number | null>(null);
  currentPass = computed(() => this.progress()?.current_pass ?? 1);

  code = signal<string>('');
  qty = signal<number | null>(null);
  resolved = signal<ProductoResuelto | null>(null);

  /**
   * ⛔⛔ `[IC.F24]` **La unidad en que se cuenta.** Arranca en la del código que viene con el
   * SKU —la nativa, la misma del teórico— y la persona puede cambiarla. `null` cuando el
   * producto no tiene código primario: **no se inventa una**, se declara en pantalla.
   */
  unidad = signal<string | null>(null);

  /**
   * `[ICR.M46]` Lo que de verdad viaja: si la persona eligió «otra unidad», va el nombre que
   * escribió y el factor que declaró; si no, la del catálogo y sin factor (manda el catálogo).
   */
  unidadEnviada(): string | null {
    if (!this.unidadOtra()) return this.unidad();
    const u = this.otraUnidad().trim().toUpperCase();
    return u || null;
  }

  /**
   * ⛔⛔ `[ICR.M55]` **Ya no viaja un factor declarado por quien cuenta.** Devuelve siempre
   * `null`, y el servidor resuelve: si conoce la equivalencia la aplica, y si no, guarda el
   * número en la unidad declarada y marca el renglón.
   *
   * Se deja el método —y no se borra la llamada— para que el contrato de la captura no
   * cambie de forma: `unit_factor` sigue existiendo y lo usa la cola offline que ya está en
   * los teléfonos. Lo que cambia es quién lo llena.
   */
  factorEnviado(): number | null {
    return null;
  }

  /**
   * `[ICR.M55]` ¿La unidad elegida se cuenta sin saber a cuánto equivale? Es lo que la
   * pantalla dice en el momento, en vez de que aparezca al final como un folio trabado.
   */
  sinEquivalencia(): boolean {
    if (this.unidadOtra()) return true;
    const u = this.unidad();
    if (!u) return false;
    const op = (this.resolved()?.units_available ?? []).find((o) => o.unit === u);
    return !!op && op.factor === null;
  }

  /** `[ICR.M46]` El valor reservado de la opción «otra unidad». No puede chocar con una real. */
  static readonly OTRA = '__otra__';

  /** `[ICR.M55]` El nombre de la unidad que declara quien cuenta. La equivalencia NO: ésa es
   *  del catálogo, y si falta se marca el renglón. */
  readonly otraUnidad = signal<string>('');
  readonly unidadOtra = computed(() => this.unidad() === ComercialInventoryCountComponent.OTRA);

  /** `[ICR.M46]` Al salir de «otra unidad» se limpia, para no mandar un factor viejo. */
  alCambiarUnidad() {
    if (!this.unidadOtra()) this.otraUnidad.set('');
  }

  readonly opcionesDeUnidad = computed<OpcionDeUnidad[]>(() => {
    const us = this.resolved()?.units_available ?? [];
    const nativa = us.find((u) => u.es_nativa)?.unit ?? null;
    const base = us.map((u) => ({
      unit: u.unit,
      // La nativa se nombra sola; las demás dicen a cuánto equivalen, que es lo que
      // permite elegir sin tener que acordarse del factor.
      etiqueta:
        u.es_nativa || !nativa
          ? u.unit
          // ⛔ `[ICR.M55]` `factor === null` NO es 1: es «no se sabe», y se dice en la
          //    etiqueta. Antes se publicaba 1 y la opción se veía igual de confiable que
          //    las demás — de ahí salían 10 cajas guardadas como 10 piezas.
          : u.factor === null
            ? `${u.unit} · equivalencia sin declarar`
            : u.factor === 1
              ? u.unit
              : `${u.unit} · 1 = ${u.factor} ${nativa}`,
    }));
    // ⭐ Siempre al final: es la salida para el 83 % de productos que declaran una sola unidad.
    return [...base, { unit: ComercialInventoryCountComponent.OTRA, etiqueta: 'Otra unidad…' }];
  });
  /**
   * ⛔⛔ `[ICR.M6]` **La cuenta que se muestra antes de aceptar, cuando se cuenta en cajas.**
   *
   * Un error de una caja son 24 unidades, y **ninguna base de datos sabe cuántas piezas trae
   * la caja que está en el anaquel**: medido en prod el 2026-11-27 para Yurécuaro, 1,905 de
   * 2,024 artículos tienen factor de caja, y donde además hay código de barras de caja (133
   * productos) el factor del catálogo discrepa del del ERP en **123 de 134** comparaciones
   * contra 11 que coinciden. Por eso la multiplicación no se hace a escondidas: se escribe
   * con el factor suelto, que es lo que la persona puede cotejar contra la caja que tiene
   * en la mano.
   *
   * Devuelve `null` —y la pantalla no afirma nada— en los cuatro casos en que no hay cuenta
   * que mostrar: sin cantidad tecleada, contando en la unidad nativa, con factor 1, o
   * **sin unidad nativa conocida** (15 % de los artículos no tienen código primario). Un
   * relleno ahí sería inventar el factor, que es justo el defecto que esto previene.
   *
   * ⚠️ Los tres signals se leen **antes** de llamar a la cuenta: un `computed()` que corta
   * antes de leerlos queda sin esa dependencia y no vuelve a recalcular.
   *
   * La aritmética y sus cinco casos de `null` viven —y se prueban de verdad— en
   * `conteo-cuenta-de-conversion.ts`: esta pantalla no se puede montar en una prueba.
   */
  readonly conversion = computed<CuentaDeConversion | null>(() => {
    const cantidad = this.qty();
    const elegida = this.unidad();
    const unidades = this.resolved()?.units_available ?? [];
    return cuentaDeConversion(cantidad, elegida, unidades);
  });

  /** `[ICR.M5]` Queda algo que no llegó al folio: sin subir, o rechazado. */
  readonly colaSucia = computed(() =>
    this.offline.pending() > 0 || this.discarded().length > 0 || this.ambiguos().length > 0);

  /**
   * ⭐⭐ `[ICR.M8b]` **El rack que el sistema me entregó.** `null` mientras no tengo ninguno.
   *
   * Edgar, 2026-11-30: *«debemos asignar todo automáticamente para dejar lo menos posible al
   * error humano»*. Hasta hoy esto era un desplegable (`rackElegido`) con los racks del almacén:
   * tres toques por rack, nada que impidiera que dos personas eligieran el mismo, y en Yurécuaro
   * **salía vacío** porque leía `warehouse_aisles` (0 filas) en vez de las ubicaciones reales
   * (56 racks). Ahora la cola del servidor bloquea un rack a mi nombre y me lo entrega.
   *
   * ⛔ Sigue sin ser el rack que el catálogo le asigna al producto: es el lugar físico desde
   * donde se cuenta. Lo que cambió es **quién lo decide**, no qué significa.
   */
  readonly rackActual = signal<RackDeLaCola | null>(null);
  /** El id que viaja en cada captura. Se deriva del rack entregado; ya nadie lo teclea. */
  readonly rackElegido = computed(() => this.rackActual()?.aisle_id ?? null);
  /** Pidiendo rack a la cola: se dice, para que el silencio no parezca «no hay». */
  readonly pidiendoRack = signal(false);
  /** Cerrando el rack y trayendo el siguiente (un solo viaje). */
  readonly cerrandoRack = signal(false);
  /**
   * El motivo por el que la cola no me dio nada, **tal como lo manda el servidor**: «no quedan
   * libres, podés unirte a…» y «no queda nada que te toque» son cosas distintas y se distinguen
   * (regla 11: el hueco se declara, no se dibuja como vacío).
   */
  readonly colaAgotada = signal<string | null>(null);
  /** Racks ocupados a los que me puedo unir cuando la cola no tiene libres (§4.6). */
  readonly puedoUnirme = signal<{ aisle_id: string | null; code: string; holder: string | null }[]>([]);

  /** `[ICR.M13]` Los productos que alguien más ya había contado. Viene del sincronizador. */
  readonly avisos = this.offline.avisosDeCaptura;
  limpiarAvisos() { this.offline.limpiarAvisos(); }

  /** `[ICR.M33]` Cuál aviso está sumando ahora (para no permitir dos toques). */
  readonly sumando = signal<string | null>(null);

  /** `[ICR.M37]` Qué renglón del feed se está borrando (para no permitir dos toques). */
  readonly borrando = signal<string | null>(null);

  /**
   * ⭐⭐ `[ICR.M37]` **Borrar una captura equivocada.** Edgar, contando el 2026-12-01: *«dar la
   * opción de borrar o editar un producto que ya se contó»*.
   *
   * Hasta hoy el feed «Últimos conteos» era un recibo que no se podía deshacer: si alguien
   * tecleaba 300 en vez de 30, o escaneaba el producto de al lado, eso se quedaba en el
   * inventario. La única salida era volver a escanear ese producto de memoria.
   *
   * ⭐ No hace falta un endpoint nuevo: el servidor ya acepta **cantidad 0**, y en la misma
   * identidad `(rack, persona)` una captura **reemplaza** a la anterior. Borrar es capturar 0.
   * Y como queda registrada, el borrado **deja rastro en la bitácora** en vez de evaporarse —
   * que es lo que se quiere de una corrección en un inventario.
   *
   * El renglón NO desaparece de la lista: se marca «borrada». Si desapareciera, la persona no
   * tendría forma de saber si borró el que quería.
   */
  async borrarDelFeed(e: FeedEntry) {
    const clave = e.ts.toISOString();
    if (e.borrada || this.borrando()) return;
    this.borrando.set(clave);
    try {
      await this.offline.queueScan({
        scan_uuid: this.offline.newScanUuid(),
        count_id: e.count_id,
        product_id: e.product_id,
        barcode: e.product_id ? null : e.barcode,
        quantity: 0,
        unit: e.unit,
        aisle_id: e.aisle_id,
        capture_pass: e.capture_pass,
      });
      this.feed.update((f) => f.map((x) => (x.ts === e.ts ? { ...x, qty: 0, borrada: true } : x)));
      const res = await this.offline.flush();
      if (res.synced) this.refreshProgress();
        this.refrescarResumen();
      this.toast.add({ severity: 'success', summary: 'Borrado', detail: e.name || e.sku || undefined });
    } catch {
      this.toast.add({ severity: 'warn', summary: 'No se pudo borrar', detail: 'Queda en la cola y se reintenta.' });
    } finally {
      this.borrando.set(null);
    }
  }

  /**
   * `[ICR.M37]` **Corregir** = volver a dejar el producto en el campo, listo para teclear la
   * cantidad buena. No se inventa un camino nuevo: re-capturar en el mismo rack ya reemplaza,
   * que es exactamente lo que significa corregir. Lo que faltaba era no tener que acordarse
   * del código.
   */
  corregirDelFeed(e: FeedEntry) {
    this.code.set(e.barcode || e.sku || '');
    this.toast.add({
      severity: 'info',
      summary: 'Vuelve a contarlo',
      detail: 'Escribe la cantidad correcta: reemplaza a la anterior.',
    });
    void this.onCodeEnter();
  }

  /**
   * ⭐⭐ `[ICR.M33]` **Recupera las piezas que la re-captura pisó, en un toque.**
   *
   * Un producto que vive en DOS repisas del mismo anaquel se escanea dos veces, y como la
   * identidad de una captura es `(rack, persona)`, la segunda **reemplaza** a la primera: se
   * cuentan 12 en una repisa, 8 en la otra, y el renglón queda en 8. Medido en el folio del
   * 2026-12-02: le pasa a **3 de 61 productos** (SKU 70185 en TD04, 83178 en TD01, 89401 en
   * TE04).
   *
   * ⛔ El servidor no puede decidirlo solo, y por eso no lo decide: *«encontré más»* y *«me
   * equivoqué»* son indistinguibles desde el dato. Lo que sí se puede es **no dejar el daño
   * consumado**: el aviso ya decía «reemplazó tu captura de 12», y ahora ofrece la suma con la
   * cuenta hecha. Un toque, y sólo aparece en el caso ambiguo.
   *
   * Se reenvía como una captura más —mismo rack, misma vuelta, `scan_uuid` nuevo— así que
   * vuelve a caer en la misma identidad y **reemplaza con el total**. No se duplica.
   */
  async sumarAviso(v: AvisoDeCaptura) {
    if (v.previous_own_qty === null || this.sumando()) return;
    this.sumando.set(v.scan_uuid);
    try {
      await this.offline.queueScan({
        scan_uuid: this.offline.newScanUuid(),
        count_id: v.count_id,
        product_id: v.product_id,
        barcode: v.product_id ? null : v.barcode,
        quantity: v.previous_own_qty + v.cantidad,
        unit: v.unit,
        aisle_id: v.aisle_id,
        capture_pass: v.capture_pass,
      });
      // El aviso ya se atendió: se quita para que no se pueda sumar dos veces.
      this.offline.quitarAviso(v.scan_uuid);
      const res = await this.offline.flush();
      if (res.synced) this.refreshProgress();
        this.refrescarResumen();
      this.toast.add({
        severity: 'success',
        summary: `Quedó en ${v.previous_own_qty + v.cantidad}`,
        detail: v.product_name || v.sku || undefined,
      });
    } catch {
      this.toast.add({ severity: 'warn', summary: 'No se pudo sumar', detail: 'Queda en la cola y se reintenta.' });
    } finally {
      this.sumando.set(null);
    }
  }

  /**
   * `[ICR.M22]` Volver al almacén. Sólo existe antes de iniciar la jornada: una vez contando,
   * la salida es «Terminar». El `countFocusGuard` no se dispara acá porque `focus.start()` aún
   * no corrió — y no debe, porque no hay nada que proteger.
   */
  salirDelConteo() {
    this.router.navigateByUrl('/almacen');
  }

  /**
   * ⛔⛔ `[ICR.M14]` **El tope de la cantidad, para que un CÓDIGO no entre como conteo.**
   *
   * El campo no tenía `max` y el servidor sólo exigía `>= 0`. Si el escáner dispara con el foco
   * en la cantidad —pasa: el guard `[IC.F7]` devuelve el foco al código **sólo** cuando el
   * código no se reconoció— el código de barras se registra como la cantidad contada, y además
   * ese producto queda **sin contar**. Lo viví yo mismo el 2026-11-28: un artefacto de tecleo
   * escribió `1212` en un folio de prueba de producción.
   *
   * El número sale de medir, no de la intuición: la cantidad más grande de toda la historia del
   * conteo es **110,844** (p99.9 = 13,304), y **12,805 de 13,026 códigos de barras (98.3 %)
   * tienen 12 a 14 dígitos**, o sea valen 1e11 o más. Un millón deja pasar cualquier conteo real
   * —nueve veces el máximo histórico— y rechaza **todos** los códigos de barras.
   */
  readonly TOPE_CANTIDAD = 1_000_000;

  /** `[ICR.M10]` Escaneos detenidos porque el código casa con más de un producto. */
  readonly ambiguos = signal<InventoryScanPending[]>([]);

  /**
   * `[ICR.M5]` Productos del folio que este dispositivo tiene descargados. `null` mientras no
   * se midió — **no es cero**: un cero dibujado sin medir sería el defecto que esto previene.
   */
  readonly catalogoLocal = signal<number | null>(null);

  /**
   * `[ICR.M41]` Lo guardado en ESTE equipo para el folio elegido. `null` = todavía no se
   * midió; nunca se dibuja un cero inventado.
   */
  readonly resumen = signal<{
    total: number;
    pendientes: number;
    /** `[ICR.M51]` Las que esperan que una PERSONA elija el producto. No suben solas. */
    esperando: number;
    subidas: number;
  } | null>(null);

  /**
   * `[ICR.M43]` Los pendientes, uno por uno. Sale del CRUCE 1 del protocolo de auditoría:
   * una cifra publicada que no se puede recorrer deja a la persona sabiendo que algo falta y
   * sin saber qué — y con eso no puede decidir si espera la señal o va a buscarla.
   */
  readonly pendientesVisibles = signal<{ scan_uuid: string; quantity: number; barcode: string | null; product_id: string | null }[]>([]);

  verPendientes() {
    if (this.pendientesVisibles().length) { this.pendientesVisibles.set([]); return; }
    const id = this.selectedFolioId();
    if (!id) return;
    this.offline.pendingFor(id)
      .then((ps) => this.pendientesVisibles.set(ps.map((p) => ({
        scan_uuid: p.scan_uuid, quantity: p.quantity, barcode: p.barcode ?? null, product_id: p.product_id ?? null,
      }))))
      .catch(() => { /* best-effort: la cifra ya esta, la lista es el desglose */ });
  }

  private refrescarResumen() {
    const id = this.selectedFolioId();
    if (!id) { this.resumen.set(null); return; }
    this.offline.resumenDelFolio(id)
      .then((r) => this.resumen.set(r))
      .catch(() => this.resumen.set(null)); // no se pudo medir → no se afirma nada
  }

  resolving = signal(false);
  notFound = signal(false);
  /** `[ICR.M49]` Los productos que casaron con lo tecleado, cuando fue mas de uno. */
  readonly candidatos = signal<CandidatoDeBusqueda[]>([]);
  /** Cuantos casaron EN TOTAL (el servidor manda los 12 mejores): dice si falta escribir mas. */
  readonly candidatosTotal = signal(0);

  pct = computed(() => {
    const p = this.progress();
    if (!p || !p.total) return 0;
    return Math.round((p.counted / p.total) * 100);
  });

  // Integridad: detecta si el contador sale de la app / bloquea el celular
  // durante un folio activo y lo registra en la bitácora (auditoría).
  private leftAt: number | null = null;
  private appStateHandle?: PluginListenerHandle;

  constructor() {
    this.loadFolios();
    // `[ICR.M5]` Arranca con la pantalla: lo que quedó sin subir de una jornada anterior se
    // drena solo al volver a entrar, sin que nadie tenga que tocar «Reintentar». El primer
    // intento es inmediato — esperar los 15 s del temporizador es esperar de más cuando la
    // persona acaba de abrir la pantalla justamente a ver si ya subió.
    this.startPeriodicFlush();
    this.retrySync();
    /*
      ⭐⭐ `[ICR.M22]` **Esta pantalla no lleva marco.** Entrar basta: elegir un folio tampoco
      necesita doce destinos al lado. Edgar, 2026-11-30: «está viendo demasiada información».
      ⛔ Es `entrar()` y no `start()` a propósito: `start()` enciende además el CanDeactivate, y
      preguntar «¿seguro que querés salir?» a quien sólo se asomó no protege nada y enseña a
      ignorar los diálogos.
    */
    this.focus.entrar();
    // ⛔ `salir()` va SIEMPRE: si el marco no vuelve, la persona se queda sin navegación en
    // cualquier pantalla a la que vaya después.
    this.destroyRef.onDestroy(() => { this.stopScan(); this.focus.stop(); this.focus.salir(); this.stopPeriodicFlush(); });
    this.setupIntegrityMonitor();
    this.vigilarAltoDeLaZonaPegada();
  }

  /**
   * `[ICR.M12]` **Cuánto mide la zona pegada, medido — no supuesto.**
   *
   * La barra con el rack y el producto va `position: sticky`, así que TAPA lo que el navegador
   * desplace debajo de ella — y el navegador desplaza solo, cada vez que se enfoca un campo con
   * el teclado abierto. `scroll-margin-top` es lo que le dice dónde empieza el contenido de
   * verdad, pero su valor **no se puede escribir a mano**: la barra mide distinto según haya
   * producto resuelto o no, y según el selector de rack se pinte o no.
   *
   * Medido el 2026-11-28, celular de 390px con el teclado abierto (~420px de alto): con un
   * valor fijo de 10rem la unidad («Se cuenta en PAQ») quedaba **detrás de la barra**, que en
   * ese estado medía 133px. Con dos estados distintos, cualquier número fijo falla en uno.
   *
   * ⛔ Y la lección del instrumento, que vale más que el arreglo: la primera verificación usó
   * `getBoundingClientRect` y dio «visible» para las cinco piezas. **La captura de pantalla lo
   * desmintió.** Estar dentro del viewport no es verse. Lo que se mide ahora es quién pinta el
   * píxel (`elementFromPoint`).
   */
  private vigilarAltoDeLaZonaPegada(): void {
    if (typeof ResizeObserver === 'undefined') return; // SSR y navegadores viejos: sin esto se degrada al CSS base.
    const anfitrion = this.host.nativeElement;
    const ro = new ResizeObserver((entradas) => {
      for (const e of entradas) {
        const alto = Math.round(e.target.getBoundingClientRect().height);
        if (alto > 0) anfitrion.style.setProperty('--ic-pegado', alto + 'px');
      }
    });
    // La barra aparece y desaparece con la jornada, así que se busca cada vez que cambia el DOM
    // del host en vez de una sola vez al montar.
    const mo = new MutationObserver(() => {
      const barra = anfitrion.querySelector('.ic-barra');
      if (barra && !this.barraObservada) { this.barraObservada = barra; ro.observe(barra); }
      else if (!barra && this.barraObservada) { ro.unobserve(this.barraObservada); this.barraObservada = null; }
    });
    mo.observe(anfitrion, { childList: true, subtree: true });
    this.destroyRef.onDestroy(() => { ro.disconnect(); mo.disconnect(); });
  }

  private barraObservada: Element | null = null;

  private setupIntegrityMonitor() {
    const onHidden = () => { if (this.sessionActive()) this.leftAt ??= Date.now(); };
    const onVisibility = () => { document.hidden ? onHidden() : this.flushInterruption('visibility'); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onHidden); // backstop iOS (freeze sin visibilitychange)

    /*
      ⛔ `[ICR.M5]` **Cerrar la app con la cola sucia pregunta primero.**

      Lo capturado NO se pierde —vive en Dexie y se drena al volver a entrar—, pero quien
      cierra la pestaña a media cuenta se va creyendo que entregó lo que contó, y el supervisor
      cierra el folio sin esas filas. La regla operativa del acta es «nadie se va con la cola
      en rojo», y esto es lo que la vuelve ejecutable en el momento exacto en que se rompe.

      ⚠️ El texto lo pone el navegador: desde 2019 ninguno muestra un mensaje propio. Y en la
      app nativa de Capacitor este evento puede no dispararse — ahí el freno es la tarjeta roja
      de «fase terminada» y el candado de la ruta.
    */
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (this.offline.pending() <= 0) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    // Capacitor nativo: más confiable que la web para background/lock en iOS/Android.
    CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!this.sessionActive()) return;
      if (!isActive) this.leftAt ??= Date.now();
      else this.flushInterruption('appstate');
    }).then((h) => (this.appStateHandle = h)).catch(() => { /* web sin plugin nativo */ });

    this.destroyRef.onDestroy(() => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onHidden);
      window.removeEventListener('beforeunload', onBeforeUnload);
      this.appStateHandle?.remove();
    });
  }

  private flushInterruption(source: 'visibility' | 'appstate') {
    const id = this.selectedFolioId();
    if (!id || this.leftAt == null) return;
    const left = this.leftAt;
    this.leftAt = null;
    const seconds = Math.round((Date.now() - left) / 1000);
    if (seconds < 2) return; // ignorar parpadeos (cambio de foco, teclado)
    this.svc.recordInventoryInterruption(id, {
      left_at: new Date(left).toISOString(),
      returned_at: new Date().toISOString(),
      duration_seconds: seconds,
      source,
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ error: () => { /* best-effort */ } });
    this.toast.add({
      severity: 'info',
      summary: 'Interrupción registrada',
      detail: `Saliste de la app ${seconds}s — queda en la bitácora del folio.`,
    });
  }

  // ───── Escaneo por cámara (ZXing) ─────
  async startScan() {
    if (!this.scanSupported()) {
      this.toast.add({ severity: 'info', summary: 'Sin acceso a cámara', detail: 'Usa un lector o teclea el código.' });
      return;
    }
    this.scanning.set(true);
    // a11y: foco al botón Cancelar (también habilita Escape para cerrar).
    setTimeout(() => this.scanCancel?.nativeElement?.focus(), 150);
    setTimeout(async () => {
      const v = this.scanVideo?.nativeElement;
      if (!v) return;
      const hints = new Map();
      // Solo los formatos reales de retail → menos trabajo por intento.
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
        BarcodeFormat.CODE_128,
      ]);
      // delayBetweenScanAttempts 100ms (default 500) → ~10× más intentos/seg.
      this.reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 100 });
      try {
        this.controls = controlesSiSigueAbierta(await this.reader.decodeFromConstraints(
          { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } },
          v,
          (result) => { if (result) this.onScanned(result.getText()); },
        ), this.scanning());
      } catch {
        this.scanning.set(false);
        this.toast.add({ severity: 'warn', summary: 'No se pudo abrir la cámara', detail: 'Revisa los permisos (requiere HTTPS).' });
      }
    }, 80);
  }

  private onScanned(raw: string) {
    this.code.set(raw.trim());
    if (navigator.vibrate) navigator.vibrate(80);
    this.stopScan();
    this.resolveCode();
    setTimeout(() => {
      const el = this.qtyInput?.nativeElement?.querySelector('input') as HTMLInputElement | null;
      el?.focus(); el?.select();
    }, 60);
  }

  stopScan() {
    this.scanning.set(false);
    detenerLector(this.controls);
    this.controls = undefined;
    this.reader = undefined;
  }

  private loadFolios() {
    // Solo los folios que me tocan: asignado como contador, o folios sin
    // contadores asignados (modo abierto). El backend ya aplica esa regla.
    this.svc.myCountingFolios()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (open: InventoryCount[]) => {
          this.folios.set(open.map((c) => ({
            id: c.id,
            // `[ICR.M3]` Hace falta para traer los racks de ESE almacén.
            warehouse_id: c.warehouse_id,
            label: `${c.folio} · ${c.warehouse_code ?? ''} ${c.warehouse_name ?? ''}`.trim(),
          })));
          if (open.length === 1) {
            this.selectedFolioId.set(open[0].id);
            this.refreshProgress();
            // `[ICR.M5]` Lo rechazado y el catálogo local se miden al ENTRAR, no al iniciar
            // jornada: si quedó algo de la vez pasada, la persona lo ve sin tocar nada.
            this.refreshDiscarded();
            this.refreshCatalogoLocal();
            this.refreshAmbiguos();
            // `[ICR.M8b]` El rack NO se pide acá: entrar a la pantalla no es estar contando, y
            // pedirlo lo bloquearía a nombre de alguien que todavía no empezó — dejando al resto
            // del equipo sin ese rack. Se pide al iniciar la jornada (`startCount`).
          }
        },
        error: () => this.toast.add({ severity: 'error', summary: 'No se pudieron cargar los folios' }),
      });
  }

  onFolioChange() {
    this.feed.set([]);
    this.code.set(''); this.qty.set(null);
    this.resolved.set(null); this.notFound.set(false);
    this.sessionActive.set(false);
    this.justFinishedPass.set(null);
    this.focus.stop();
    // `[ICR.M5]` El temporizador NO se apaga al cambiar de folio: la cola es de todos los
    // folios, y lo que quedó sin subir del anterior tiene que seguir subiendo.
    this.refreshProgress();
    this.refreshDiscarded();
    this.refreshCatalogoLocal();
    this.refreshAmbiguos();
    // `[ICR.M3]` El rack es de ESTE folio: cambiar de folio lo suelta, para que no se cuente en
    // un rack del almacén anterior. `[ICR.M8b]` No se vuelve a pedir acá: la cola entrega al
    // INICIAR la jornada, y pedir un rack sin haber iniciado lo bloquearía a nombre de alguien
    // que todavía no está contando.
    this.rackActual.set(null);
    this.colaAgotada.set(null);
    this.puedoUnirme.set([]);
  }

  startCount() {
    const id = this.selectedFolioId();
    if (!id) return;
    this.starting.set(true);
    this.svc.inventoryStartSession(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.starting.set(false);
          this.sessionActive.set(true);
          this.justFinishedPass.set(null);
          this.focus.start();
          this.refreshProgress();
          this.refreshDiscarded();
          this.prefetchCatalog();
          this.startPeriodicFlush();
          // ⭐ `[ICR.M8b]` El rack llega solo al arrancar. Nadie lo pide, nadie lo elige.
          this.pedirRack();
          this.focusCode();
        },
        error: (e) => {
          this.starting.set(false);
          this.toast.add({ severity: 'warn', summary: 'No se pudo iniciar', detail: e?.error?.message });
        },
      });
  }

  /**
   * ⛔⛔ `[ICR.M5]` **Primero se vacía la cola, después se termina.**
   *
   * El reenvío de un escaneo ya aplicado no duplica (idempotencia por `scan_uuid`), pero una
   * captura **nueva** que sube cuando el folio ya cambió de estado la rechaza el guard de
   * estado con 409 y se descarta: la persona la contó y nunca llegó (E4 del acta del
   * 2026-11-27). Terminar la jornada es exactamente ese cambio de estado, así que la cola se
   * drena **antes** de tocarlo, no después.
   *
   * Si queda algo pendiente —sin red, o el servidor no contesta— **no se niega terminar**:
   * la tarjeta de «fase terminada» lo dice en rojo con su número.
   */
  async finishCount() {
    const id = this.selectedFolioId();
    if (!id) return;
    this.finishing.set(true);
    if (this.offline.pending() > 0 && this.offline.online()) {
      const res = await this.offline.flush();
      if (res.synced) this.refreshProgress();
        this.refrescarResumen();
      if (res.discarded) this.refreshDiscarded();
      if (res.ambiguous) this.refreshAmbiguos();
    }
    this.svc.inventoryFinishSession(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.finishing.set(false);
          this.sessionActive.set(false);
          this.focus.stop();
          this.stopScan();
          // `[ICR.M5]` El drenado sigue corriendo: terminar la jornada no termina la cola.
          this.justFinishedPass.set(r.pass ?? this.currentPass());
          this.refreshDiscarded();
        },
        error: (e) => {
          this.finishing.set(false);
          this.toast.add({ severity: 'warn', summary: 'No se pudo terminar', detail: e?.error?.message });
        },
      });
  }

  private refreshProgress() {
    const id = this.selectedFolioId();
    if (!id) return;
    this.svc.inventoryCountProgress(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (p) => this.progress.set(p) });
  }

  private refreshDiscarded() {
    const id = this.selectedFolioId();
    if (!id) { this.discarded.set([]); return; }
    this.offline.discardedFor(id).then((d) => this.discarded.set(d)).catch(() => { /* best-effort */ });
  }

  /** `[ICR.M10]` Refresca los escaneos que esperan que alguien elija el producto. */
  private refreshAmbiguos() {
    const id = this.selectedFolioId();
    if (!id) { this.ambiguos.set([]); return; }
    this.offline.ambiguousFor(id).then((a) => this.ambiguos.set(a)).catch(() => { /* best-effort */ });
  }

  /**
   * `[ICR.M10]` La persona dijo cuál de los candidatos contó: la captura vuelve a la cola con
   * ese `product_id` y se reenvía. Conserva su `scan_uuid`, así que no puede duplicar.
   */
  elegirCandidato(scanUuid: string, productId: string) {
    this.offline.resolveAmbiguous(scanUuid, productId)
      .then(() => { this.refreshAmbiguos(); return this.offline.flush(); })
      .then((res) => {
        if (res.synced) this.refreshProgress();
        this.refrescarResumen();
        this.refreshAmbiguos();
        if (res.discarded) this.refreshDiscarded();
      })
      .catch(() => { /* best-effort: queda pendiente y el temporizador lo reintenta */ });
  }

  /**
   * ⭐⭐ `[ICR.M8b]` **Pedirle el rack a la cola.** Reemplaza a `loadRacks`, que bajaba la lista
   * entera del almacén para que la persona eligiera.
   *
   * Se llama solo al iniciar la jornada: nadie aprieta «dame un rack». Si la persona ya tenía
   * uno tomado —se le cerró la app, se le acabó la batería— el servidor le devuelve **ése
   * mismo**, así que recuperar el trabajo tampoco cuesta un toque.
   */
  private pedirRack() {
    const id = this.selectedFolioId();
    if (!id) return;
    this.pidiendoRack.set(true);
    this.svc.rackNext(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => { this.pidiendoRack.set(false); this.aplicarRespuestaDeLaCola(r); },
        error: (e) => {
          this.pidiendoRack.set(false);
          this.rackActual.set(null);
          // ⚠️ El hueco se DECLARA: sin rack se puede contar igual (cae en el montón), pero la
          // persona tiene que saber que está contando sin reparto, no creer que es lo normal.
          this.colaAgotada.set('No se pudo pedir tu rack · estás contando sin reparto');
          this.toast.add({ severity: 'warn', summary: 'Sin rack asignado', detail: e?.error?.message });
        },
      });
  }

  /** Lo que la cola contestó, traducido a lo que la pantalla muestra. */
  private aplicarRespuestaDeLaCola(r: TomarSiguienteRackRespuesta) {
    this.puedoUnirme.set(r.puedes_unirte ?? []);
    if (r.rack) {
      this.rackActual.set(r.rack);
      this.colaAgotada.set(null);
      return;
    }
    this.rackActual.set(null);
    this.colaAgotada.set(r.motivo ?? 'No queda rack libre para ti');
  }

  /**
   * ⭐ `[ICR.M8b]` **«Terminé» cierra y trae el siguiente en el mismo viaje.** Un toque por rack,
   * no tres. El servidor decide cuál sigue, en orden de recorrido.
   */
  terminarRack() {
    const id = this.selectedFolioId();
    const actual = this.rackActual();
    if (!id || this.cerrandoRack()) return;
    this.cerrandoRack.set(true);
    this.svc.rackFinish(id, actual?.aisle_id ?? null)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.cerrandoRack.set(false);
          this.aplicarRespuestaDeLaCola(r.siguiente);
          this.refreshProgress();
          const sig = r.siguiente?.rack;
          /*
            ⭐⭐ `[ICR.M20]` **El control de completitud del rack.** El error más caro no es
            escanear mal: es cerrar un rack habiéndose saltado una repisa, porque nadie lo nota
            y en la reconciliación parece robo. Si el catálogo ubica productos ahí que no
            contaste, se dice — **sin cantidades** (el conteo sigue ciego) y **sin bloquear**
            («no negarlo, sólo advertirlo», §4.4): el rack ya quedó cerrado.
            ⛔ `null` significa que no se puede saber (montón «sin rack» o rack sin catálogo):
            ahí no se afirma nada, ni que falte ni que esté completo.
          */
          const faltan = r.cerrado?.faltan_del_catalogo;
          if (typeof faltan === 'number' && faltan > 0) {
            this.toast.add({
              severity: 'warn',
              life: 8000,
              summary: (actual ? actual.code + ': ' : '') + 'faltan ' + faltan + ' producto(s)',
              detail: 'El catálogo los ubica en ese rack y no los contaste. Si ya no están ahí, sigue.',
            });
          } else {
            this.toast.add({
              severity: 'success',
              summary: actual ? 'Listo ' + actual.code : 'Rack cerrado',
              detail: sig ? 'Sigue ' + sig.code : (r.siguiente?.motivo ?? 'No queda rack libre'),
            });
          }
          this.focusCode();
        },
        error: (e) => {
          this.cerrandoRack.set(false);
          this.toast.add({ severity: 'warn', summary: 'No se pudo cerrar el rack', detail: e?.error?.message });
        },
      });
  }

  /** Soltar el rack sin cerrarlo. ⭐ NO borra lo capturado: el servidor dice cuánto conservó. */
  soltarRack() {
    const id = this.selectedFolioId();
    const actual = this.rackActual();
    if (!id || !actual) return;
    this.svc.rackRelease(id, actual.aisle_id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.rackActual.set(null);
          this.colaAgotada.set(null);
          this.toast.add({
            severity: 'info',
            summary: 'Soltaste ' + actual.code,
            detail: 'Se conservaron ' + r.capturas_conservadas + ' capturas',
          });
        },
        error: (e) => this.toast.add({ severity: 'warn', summary: 'No se pudo soltar', detail: e?.error?.message }),
      });
  }

  /** `[ICR.M5]` Mide si este dispositivo trae el catálogo del folio descargado. */
  private refreshCatalogoLocal() {
    const id = this.selectedFolioId();
    if (!id) { this.catalogoLocal.set(null); return; }
    this.offline.catalogCountFor(id)
      .then((n) => { this.catalogoLocal.set(n); this.refrescarResumen(); })
      .catch(() => this.catalogoLocal.set(null)); // no se pudo medir → no se dibuja un cero
  }

  /** Pre-cachea el catálogo del folio (blind-safe) al iniciar la jornada con red,
   *  para que el primer escaneo offline de un SKU del folio se reconozca sin red. */
  /**
   * ⭐⭐ `[ICR.M40]` **La descarga del catálogo DICE en qué va, y no se puede colgar.**
   *
   * Edgar, contando el 2026-12-01: *«el sistema de carga offline falla, se queda cargando»*.
   *
   * Esto era `best-effort` mudo: sin tope de tiempo y sin estado. Si la petición se quedaba
   * colgada —red de sucursal, túnel a medio caer— no había ni error ni fin: la persona se
   * quedaba mirando «cargando» para siempre, sin saber si podía empezar a contar.
   *
   * Ahora: **25 segundos de tope**, un estado que se puede leer, y un reintento a mano. El
   * tope no es decoración: sin él, una petición colgada no falla nunca y el `catch` que
   * supuestamente lo cubría no corre jamás.
   */
  readonly catalogoEstado = signal<'sin_red' | 'bajando' | 'listo' | 'fallo'>('listo');

  reintentarCatalogo() { this.prefetchCatalog(); }

  private prefetchCatalog() {
    const id = this.selectedFolioId();
    // ⛔ `[ICR.M5]` Sin red no hay descarga, y eso **se mide y se dice**: quien llega a la
    // sucursal con el teléfono ya sin señal no puede reconocer ni un código, y hasta hoy se
    // enteraba escaneando. No se fuerza la descarga —no hay cómo—: se declara.
    if (!id) { this.refreshCatalogoLocal(); return; }
    if (!this.offline.online()) { this.catalogoEstado.set('sin_red'); this.refreshCatalogoLocal(); return; }
    this.catalogoEstado.set('bajando');
    this.svc.inventoryCounterCatalog(id)
      .pipe(timeout(25_000), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => this.offline.cacheFolioCatalog(id, rows.map((r) => ({
          barcode: r.barcode ?? '',
          product_id: r.product_id ?? null,
          sku: r.sku ?? null,
          product_name: r.product_name ?? null,
          location: r.location ?? null,
        })))
          .then(() => { this.catalogoEstado.set('listo'); this.refreshCatalogoLocal(); })
          .catch(() => { this.catalogoEstado.set('fallo'); this.refreshCatalogoLocal(); }),
        error: () => { this.catalogoEstado.set('fallo'); this.refreshCatalogoLocal(); },
      });
  }

  /** Reintento manual de la cola (los fallos transitorios no se reintentan solos
   *  sin un nuevo escaneo ni hasta reconectar). */
  retrySync() {
    this.offline.flush().then((res) => {
      if (res.synced) this.refreshProgress();
        this.refrescarResumen();
      if (res.discarded) this.refreshDiscarded();
      if (res.ambiguous) this.refreshAmbiguos();
    });
  }

  /**
   * Drena la cola cada 15s: cubre fallos transitorios (5xx/timeout) que dejarían pendientes
   * sin un nuevo escaneo que dispare el flush.
   *
   * ⛔ `[ICR.M5]` **Mientras la pantalla esté abierta, no mientras dure la jornada.** Corría
   * sólo con `sessionActive()` y se apagaba al terminar, que es justo cuando quedan los
   * pendientes que nadie va a reintentar: la cola se congelaba en rojo y el único camino era
   * que alguien tocara «Reintentar». Ahora el único freno es el de siempre —hay red y hay
   * pendientes—, y el temporizador muere con el componente.
   */
  private startPeriodicFlush() {
    this.stopPeriodicFlush();
    this.flushTimer = setInterval(() => {
      if (this.offline.online() && this.offline.pending() > 0) {
        this.offline.flush().then((res) => {
          if (res.synced) this.refreshProgress();
        this.refrescarResumen();
          if (res.discarded) this.refreshDiscarded();
          if (res.ambiguous) this.refreshAmbiguos();
        });
      }
      // `[ICR.M5]` Si la jornada arrancó sin red, el catálogo quedó en cero y nadie lo iba a
      // descargar nunca. En cuanto vuelve la señal se baja solo, sin pedirle nada a nadie.
      if (this.sessionActive() && this.offline.online() && this.catalogoLocal() === 0) {
        this.prefetchCatalog();
      }
    }, 15000);
  }

  private stopPeriodicFlush() {
    if (this.flushTimer) { clearInterval(this.flushTimer); this.flushTimer = null; }
  }

  onCodeEnter() {
    if (!this.code()) return;
    this.resolveCode();
    // El lector mandó Enter tras el código → saltar a cantidad.
    const el = this.qtyInput?.nativeElement?.querySelector('input') as HTMLInputElement | null;
    el?.focus();
    el?.select();
  }

  /** Resuelve el código a un producto. Online: cachea para offline (lazy).
   *  Offline / falla: cae al cache local. Si no hay nada, igual se puede
   *  registrar por barcode (se resuelve en el server al sincronizar). */
  private resolveCode() {
    const barcode = this.code().trim();
    const id = this.selectedFolioId();
    if (!barcode) { this.resolved.set(null); this.notFound.set(false); this.candidatos.set([]); return; }
    this.resolving.set(true);
    this.notFound.set(false);
    this.resolved.set(null);
    this.candidatos.set([]);
    // `[ICR.M49]` El folio viaja: sin el, el servidor no puede buscar por NOMBRE (ese nivel
    // solo mira los productos del folio) y la pantalla contesta "no reconocido" por algo que
    // al capturar si resuelve.
    this.svc.resolveInventoryProduct(barcode, { countId: id })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          this.resolved.set(p);
          // `[IC.F24]` Por defecto, la del código que trae el SKU.
          this.unidad.set(p?.unit_default ?? null);
          this.resolving.set(false);
          if (id) this.offline.cacheProduct(id, {
            barcode, product_id: p.product_id ?? null, sku: p.sku ?? null,
            product_name: p.product_name ?? null, location: p.location ?? null,
          });
        },
        error: async (err: unknown) => {
          // `[ICR.M49]` Varios productos casaron: se pregunta aqui mismo, no despues.
          const cuerpo = (err as { error?: Record<string, unknown> })?.error ?? {};
          const lista = Array.isArray(cuerpo['candidates']) ? (cuerpo['candidates'] as CandidatoDeBusqueda[]) : [];
          if (cuerpo['code'] === 'CODIGO_AMBIGUO' && lista.length) {
            this.candidatos.set(lista);
            this.candidatosTotal.set(Number(cuerpo['total_candidatos']) || lista.length);
            this.resolving.set(false);
            this.devolverFocoAlCodigo();
            return;
          }
          if (id) {
            const c = await this.offline.resolveLocal(id, barcode);
            if (c) {
              this.resolved.set({ product_id: c.product_id, sku: c.sku, product_name: c.product_name, location: c.location } as ResolvedProduct);
              this.resolving.set(false);
              return;
            }
          }
          this.resolving.set(false);
          this.notFound.set(true);
          this.devolverFocoAlCodigo();
        },
      });
  }

  /**
   * `[ICR.M49]` La persona dijo cual de los candidatos tiene en la mano. Se vuelve a pedir la
   * ficha por `product_id` para traer la unidad y la ubicacion; si eso falla, se queda con lo
   * que ya mando el 409, que alcanza para contar (`submit` manda `product_id`).
   */
  elegirProducto(c: CandidatoDeBusqueda) {
    this.candidatos.set([]);
    this.notFound.set(false);
    const id = this.selectedFolioId();
    const basico = { product_id: c.product_id, sku: c.sku, product_name: c.product_name } as ResolvedProduct;
    if (!c.product_id) { this.resolved.set(basico); this.saltarACantidad(); return; }
    this.resolving.set(true);
    this.svc.resolveInventoryProduct(c.barcode ?? c.sku ?? '', { countId: id, productId: c.product_id })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          this.resolved.set(p);
          this.unidad.set(p?.unit_default ?? null);
          this.resolving.set(false);
          this.saltarACantidad();
        },
        error: () => {
          this.resolved.set(basico);
          this.resolving.set(false);
          this.saltarACantidad();
        },
      });
  }

  /** El foco va a la cantidad: la persona ya dijo QUE es, lo que falta es CUANTO. */
  private saltarACantidad() {
    const el = this.qtyInput?.nativeElement?.querySelector('input') as HTMLInputElement | null;
    el?.focus();
    el?.select();
  }

  /** `[ICR.M50]` La hora de una correccion, en el reloj de la persona (sin pipe: el AOT). */
  hora(d: Date): string {
    try {
      return new Date(d).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  onQtyKey(event: KeyboardEvent) {
    if (event.key === 'Enter') this.submit();
  }

  /**
   * `[IC.F7]` **Si el catálogo no reconoció el código, el foco VUELVE al código.**
   *
   * El gesto manda el foco a Cantidad apenas se escanea, porque eso es lo que sigue el 99 % de
   * las veces. Cuando el código no existe no sigue nada: con una pistola —que manda Enter sola—
   * el siguiente disparo entra **como cantidad**, y el operario mira la tarima, no la pantalla.
   * Medido el 2026-11-26: tras `NOEXISTE12345`, el código `00203` quedó como cantidad **203**.
   *
   * Dos condiciones para no arrebatarle el foco a nadie: sólo si la cantidad **sigue vacía** y
   * sólo si quien lo tiene es el campo de cantidad.
   *
   * ⛔ Y sólo **con red**: sin conexión «no reconocido» significa «todavía no lo sé» —el conteo
   * por código de barras es válido y se identifica al subir—, así que ahí el foco se queda donde
   * está y el gesto sigue.
   */
  private devolverFocoAlCodigo() {
    if (!this.offline.online()) return;
    if (this.qty() !== null && this.qty() !== undefined) return;
    const campo = this.qtyInput?.nativeElement?.querySelector('input');
    if (campo && document.activeElement !== campo) return;
    this.focusCode();
  }

  /** Offline-first: el conteo se PERSISTE local primero (cero pérdida) + feed
   *  optimista; luego se sincroniza best-effort. El motor reintenta al reconectar
   *  e idempotencia server-side (scan_uuid) evita duplicados en el replay. */
  async submit() {
    const id = this.selectedFolioId();
    const barcode = this.code().trim();
    const quantity = this.qty();
    if (!id || !barcode || quantity === null || quantity === undefined) return;

    this.submitting.set(true);
    const r = this.resolved();
    const productId = r?.product_id ?? null;
    // ⛔⛔ `[ICR.M8b]` **La vuelta es la DEL RACK, no la del folio.** Un rack pasa a su segunda
    // vuelta en cuanto cierra la primera, sin esperar a que el folio entero avance (§4.6). Si acá
    // se mandara `currentPass()` —la del folio—, las capturas de la segunda vuelta de un rack
    // caerían en `count_1` y **pisarían la primera**: el doble conteo ciego quedaría en uno solo
    // y nadie lo vería, porque el número resultante es perfectamente plausible.
    const capturePass = this.rackActual()?.pass ?? this.currentPass();
    const scanUuid = this.offline.newScanUuid();

    // 1) Local primero — el escaneo nunca se pierde aunque no haya red.
    await this.offline.queueScan({
      scan_uuid: scanUuid, count_id: id,
      product_id: productId, barcode: productId ? null : barcode,
      // `[IC.F24]` Viaja con el escaneo: un conteo hecho sin red llega con su unidad.
      quantity, unit: this.unidadEnviada(), unit_factor: this.factorEnviado(),
      // `[ICR.M3]` Y con el rack donde está parada la persona, que no es donde el catálogo
      // dice que va el producto. Sin rack elegido va `null`: el montón «sin rack».
      aisle_id: this.rackElegido(),
      capture_pass: capturePass,
    });
    /*
      ⭐⭐ `[ICR.M50]` **Una corrección deja UN renglón, no dos.**

      Edgar, 2026-12-01: *«cuando se corrija un producto únicamente dejar el registro de cuándo
      se editó, porque tiende a confundir al usuario — y dejar el registro de que se editó»*.

      El feed apilaba las dos capturas del mismo producto, y las dos se veían igual de
      vigentes: «ESCOBON 8» arriba de «ESCOBON 9». Pero en el mismo anaquel la segunda
      **reemplazó** a la primera (la identidad de una captura es `(anaquel, persona)`), así
      que la de abajo ya no existe en el folio: el recibo decía dos cosas, una de ellas falsa.

      ⛔ Colapsar **sólo cuando de verdad reemplaza**: mismo producto, mismo anaquel y misma
      vuelta. En anaqueles distintos el servidor SUMA (el producto vive en los dos lados) y
      ahí los dos renglones son ciertos — juntarlos escondería la mitad de lo contado.

      ⭐ No se pierde nada: cada captura queda en la bitácora del servidor
      (`inventory_count_scan_log`, una fila por escaneo). Lo que se quita es el renglón
      caduco de la PANTALLA, y en su lugar queda dicho que hubo corrección y a qué hora.
    */
    const mismaCaptura = (x: FeedEntry) =>
      x.aisle_id === this.rackElegido() &&
      x.capture_pass === capturePass &&
      (productId ? x.product_id === productId : !x.product_id && x.barcode === barcode);
    // 2) Feed optimista (el server confirma el slot real al sincronizar).
    this.feed.update((f) => {
      const previo = f.find(mismaCaptura);
      const renglon: FeedEntry = {
        sku: r?.sku ?? null, name: r?.product_name ?? barcode, qty: quantity,
        slot: `count_${capturePass}`, ts: new Date(),
        count_id: id, product_id: productId, barcode: productId ? null : barcode,
        unit: this.unidadEnviada(), unit_factor: this.factorEnviado(), aisle_id: this.rackElegido(), capture_pass: capturePass,
        editada: !!previo,
        antes: previo ? previo.qty : null,
      };
      return [renglon, ...f.filter((x) => !mismaCaptura(x))].slice(0, 15);
    });
    // 3) Limpiar para el próximo escaneo — no esperamos a la red.
    this.code.set('');
    this.qty.set(null);
    this.resolved.set(null);
    this.unidad.set(null);
    this.notFound.set(false);
    this.candidatos.set([]);
    this.submitting.set(false);
    this.focusCode();
    // 4) Sincronizar best-effort; refresca el avance si subió algo.
    this.offline.flush().then((res) => {
      if (res.synced) this.refreshProgress();
        this.refrescarResumen();
      if (res.discarded) this.refreshDiscarded();
      if (res.ambiguous) this.refreshAmbiguos();
    });
  }

  private focusCode() {
    setTimeout(() => {
      this.codeInput?.nativeElement?.focus();
      this.codeInput?.nativeElement?.select();
    }, 50);
  }

  slotLabel(slot: string): string {
    if (slot === 'count_1') return '1er conteo';
    if (slot === 'count_2') return '2do conteo';
    return 'reconteo';
  }
}
