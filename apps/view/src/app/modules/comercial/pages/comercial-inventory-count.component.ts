import { guardarTecladoDeLaApp, leerTecladoDeLaApp } from './conteo-preferencias';
import { pasoAlEmpezar, type PasoAlEmpezar } from './conteo-catalogo-primero';
import { SkuTecleado } from './conteo-sku';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
/** `[ICR.M40]` `timeout` para que la descarga del catálogo no pueda quedarse colgada. */
import { timeout } from 'rxjs';

import { DecimalPipe } from '@angular/common';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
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
import { bloquearRecargaAutomatica } from '../../../core/services/recarga-segura';
import { CantidadContadaComponent } from '../components/cantidad-contada.component';
import { numeroDeLaCantidad, type UnidadContable } from '../components/cantidad-contada.logic';
import { InventoryOfflineService } from '../../../core/services/inventory-offline.service';
import type { AvisoDeCaptura, CapturaConNombre, CausaDeReintento } from '../../../core/services/inventory-offline.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import type { InventoryCatalogEntry, InventoryScanPending } from '../../../core/services/offline-database.service';
// `[ICR.Z1.19]` La misma normalización del código que el catálogo guardado (el cero que agrega el lector).
import { normalizarCodigoDeBarras } from '../../../core/services/codigo-de-barras-normalizado';
import { cuentaDeConversion, type CuentaDeConversion } from './conteo-cuenta-de-conversion';
import { rotulosDeUnidad as decidirRotulosDeUnidad, type RotuloDeUnidad } from './conteo-rotulo-de-unidad';
import { avancePublicado, type AvancePublicado } from './conteo-avance-publicado';
import { faseDeLaCaptura } from './conteo-fase';
import {
  acumuladoPropio, dobleToque, otraUnidadQueAntes, dondeEstaElAnaquel, esEtiquetaDelAnaquel, mismaIdentidad, ubicadoEnOtroAnaquel,
  type CapturaPropia,
} from './conteo-anaquel';
import {
  avisoAnaquelConCapturaSinEntrar, avisoCapturaSinEntrar, avisoColaSinLeer, avisoPorSubir, capturasSinEntrarDelAnaquel, esRackNoTomado, instruccionDelContador, leerEtiqueta, marcarTodosVacios, nivelInicial, nivelesConCapturaSinEntrar, nivelesSinVisitar, nombreDeVuelta, responderUnNivel, textoConfirmarVacios, todosMarcadosVacios,
  botonesDeUnidad, lineasDeAnotado, palabraDeUnidad, cantidadQueSePregunta, pareceEscaneoEnCantidad, preguntaDelFactor, rotuloDelNivel, textoDelEstado, tiraDeNiveles,
  type Anotado, type NivelDeLaTira, type RespuestaDeNivel,
} from './conteo-niveles';
import { nombreDeUnidad as nombreDeLaUnidad } from './conteo-niveles';
import { otrasUnidades, todasLasUnidades, unidadesDeLaSucursal } from './conteo-otra-unidad';
import { rotuloDeKepler } from '@megadulces/contracts';
import { SENALES, type TipoDeSenal } from './conteo-senal';
// `[ICR.13+13.O5]` (D3) El método del folio: en un 13+13 la captura sólo suma y «Corregir» no se enseña.
import { METODO_13_13 } from '../components/trece-mas-trece.api';
import { guardarAnotadoDelTelefono, leerAnotadoDelTelefono } from './conteo-anotado-del-telefono';
import { textoCodigoDesconocido } from './conteo-codigo-desconocido';
import { esAmbiguoSinNombre, textoDeSinNombre } from './conteo-sin-nombre';
import { productosAnotados, textoDeLlevas } from './conteo-llevas';
import {
  completarLoAnotado, esCodigoDeBarras, faltaIdentificar, historialDelAnaquel, rotuloDelGrupo, tituloDelHistorial,
  type CapturaDelHistorial, type NivelDelHistorial, type ProductoIdentificado,
} from './conteo-historial';
// `[ICR.13+13.FLUIDO]` / `[ICR.13+13.E10]` Sin anaquel en un 13+13, el siguiente paso es recontar.
import { RUTA_RECONTAR, pasoARecontar } from './conteo-a-recontar';
import { loContasteEnElPrimero, textoNoSeAnoto } from './conteo-no-anotado';
// `[ICR.13+13.O6.C3]` La pausa del alto temprano: cuándo volver a pedir anaquel y qué hora decir.
import { esperaDeLaPausa, esperaDelCorte, horaDeLaPausa } from './conteo-pausa';
import { folioAdmiteConteo } from './conteo-folio-vivo';
// `[ICR.UI.18]` Tras un toque, el foco vuelve al campo del lector (el lector es un teclado).
import { debeVolverAlCampo, teclaSinCampo } from './conteo-foco';
// `[ICR.Z1.18]` La hoja «Buscar producto» (agente T): búsqueda en vivo, «En este anaquel» primero, sin señal.
import { BuscadorDeProductoConteoComponent, type ProductoElegidoDelBuscador } from '../components/buscador-de-producto-conteo.component';
// `[ICR.Z1.4]` La captura mixta («3 cajas + 7 piezas»), reglas y textos probados aparte.
import { avisosDelCierre, textoDeConfirmarCierre, type AvisoAlCerrar } from './avisos-del-cierre';
import { admiteDecimales, agregarParte, cuentaDeLaMixta, cuerpoDeLaMixta, siguienteUnidad, textoDePartes, type ParteDeLaMixta } from './conteo-mixta';
// `[ICR.Z1.16]` Ayuda automática por niveles (agente L): textos y reglas probados aparte.
import {
  avisosNuevos, duenoAjenoDelNivel, primerPasoDeAyuda, repartoDeLaAyuda, textoDeAyuda, textoDeMiParte, textoNivelDeOtro,
  type AyudaDeLaCola,
} from './conteo-ayuda';
import { HapticService } from '../../../core/services/haptic.service';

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

/**
 * ⭐⭐ `[ICR.Z1.14]` Un renglón de «Anotado aquí»: UN producto en UN anaquel y vuelta, con lo que
 * esta persona lleva («18 = 12 + 6»). Se DERIVA de las capturas propias con el mismo pliegue que el
 * servidor (`acumuladoPropio`), así que el número que se ve es el que queda en el folio.
 * `[ICR.M37]`/`[ICR.M50]` Una corrección no deja dos renglones; lo deshecho no desaparece: se tacha.
 */
interface FilaDelFeed {
  /** La captura más reciente de la identidad: de ahí salen nombre, rack y vuelta. */
  base: CapturaPropia;
  /** `null` = ya no queda nada vivo (todo deshecho): se tacha, no se pinta 0. */
  total: number | null;
  partes: number[];
  /** La que deshace «Deshacer». */
  ultima: CapturaPropia | null;
  slot: string;
  ts: Date;
  /** Hubo un «Corregir» en esta identidad. */
  corregida: boolean;
  /**
   * ⛔ La unidad en que se contó (todas las partes vivas en la MISMA). `null` con `mezcla` = hay
   * partes en unidades distintas (cajas y piezas): entonces NO se suman en pantalla, se listan.
   */
  unidad: string | null;
  mezcla: boolean;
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
    InputTextModule,
    ToastModule,
    TooltipModule,
    CantidadContadaComponent,
    BuscadorDeProductoConteoComponent,
],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(click)': 'alTocarLaPantalla($event)' },
  template: `
    <div class="surf-page in ic-page" [class.is-counting]="sessionActive()">
      <p-toast position="bottom-center" [life]="2500"></p-toast>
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
            <p class="surf-page-sub">Escanea el código y registra la cantidad física. Cuenta lo que hay; no verás cuánto dice el sistema.</p>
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

      @if (foliosEstado() === 'cargando') {
        <div class="ic-empty" role="status"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i><p>Buscando tus folios…</p></div>
      } @else if (foliosEstado() === 'fallo') {
        <!-- [EA.1.5] (EA-C3) Una lista que no llegó no es una lista vacía: se dice y se reintenta. -->
        <div class="ic-empty" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i><p>Sin señal. Lo que anotaste sigue guardado en este teléfono. Acércate a donde haya señal y toca «Reintentar».</p>
          <button pButton type="button" severity="secondary" (click)="reintentarFolios()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Reintentar</span></button>
        </div>
      } @else if (!folios().length) {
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
        <!--
          [ICR.Z1.3] Contrato §2 fila 11: UN solo chip «Falta que hagas algo (N)» en vez de los avisos
          apilados. Al tocarlo se abre la lista (codigos dudosos, unidades por elegir, capturas que el
          sistema no acepto, avisos de suma). Sin nada pendiente no se ve.
        -->
        @if (faltaAlgo() > 0) {
          <button type="button" class="ic-falta-chip" [attr.aria-expanded]="verFalta()" (click)="verFalta.set(!verFalta())">
            <i class="pi pi-exclamation-circle" aria-hidden="true"></i> Falta que hagas algo ({{ faltaAlgo() }}) · {{ verFalta() ? 'Ocultar' : 'Ver qué' }}
          </button>
        }
        @if (verFalta()) {
        @if (resumen(); as r) {
          @if (r.total > 0) {
            <div class="ic-guardado" [class.ic-guardado-falta]="r.pendientes > 0 || r.esperando > 0 || r.rechazadas > 0" role="status">
              <!--
                  [ICR.M51] Tres estados, no dos: subidas, esperando señal, y esperando que una
                  PERSONA diga cuál producto. El tercero NO sube solo (flush saltea los ambiguos
                  a proposito), y contarlo como "sin subir" prometia una espera que no terminaba.
                  ⛔ [ICR.T0] Y un cuarto: RECHAZADAS por el servidor. Sin esto la linea decia
                  «todo subido» en verde con capturas que no entraron al folio.
              -->
              @if (r.pendientes === 0 && r.esperando === 0 && r.rechazadas === 0 && r.sinNombre === 0 && !r.enServidor) {
                <span><i class="pi pi-check-circle" aria-hidden="true"></i> <b>{{ r.total - r.reemplazadas }}</b> captura(s) de este folio guardadas en este equipo y <b>subidas</b>@if (r.reemplazadas > 0) {; {{ r.reemplazadas }} no se mandaron porque las reemplazó una más nueva}.</span>
              } @else {
                <span><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> <b>{{ r.total }}</b> captura(s) guardadas en este equipo@if (r.pendientes > 0) { · <b>{{ r.pendientes }}</b> sin subir todavía (se suben solas al haber señal@if (r.sinFase > 0) {; {{ r.sinFase }} esperan saber en qué conteo van}) }@if (r.esperando > 0) { · <b>{{ r.esperando }}</b> esperan que digas qué producto o en qué unidad contaste: ésas NO suben solas }@if (r.sinNombre > 0) { · <b>{{ r.sinNombre }}</b> anotada(s) sin nombre: el supervisor les pone nombre }@if (r.rechazadas > 0) { · el sistema no aceptó <b>{{ r.rechazadas }}</b> (abajo, con su motivo) }@if (r.enServidor) { · <b>{{ r.enServidor }}</b> ya están en el servidor: las resuelve tu supervisor }@if (r.reemplazadas > 0) { · <b>{{ r.reemplazadas }}</b> reemplazadas por una más nueva (no se mandan) }.</span>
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
                      <li><b>{{ p.quantity }}</b> · {{ p.nombre || p.barcode || 'producto sin identificar en este equipo' }}</li>
                    }
                  </ul>
                }
              }
            </div>
          }
        }
        }
        <!-- [ICR.FL.E2] Con un producto en la mano y sin señal lo dice el encabezado («Sin señal · N por subir»): repetirlo aquí
             empujaba «Anotar» debajo del teclado del teléfono. -->
        @if ((!offline.online() && !capturandoConEncabezado()) || (offline.online() && offline.pending() > 0)) {
          <div class="ic-net" role="status" [class.ic-net-off]="!offline.online()">
            @if (!offline.online()) {
              <span><i class="pi pi-wifi"></i> Sin conexión · <b>{{ offline.pending() }}</b> sin subir — se guardan aquí y se suben al reconectar.</span>
            } @else {
              <!-- [ICR.Z1.19] Mientras va en camino es «Subiendo N…» (neutro); «sin subir» y [Reintentar] SOLO tras un fallo real. -->
              @if (offline.ultimoEnvioFallo() && !offline.syncing()) {
                <span><i class="pi pi-exclamation-circle" aria-hidden="true"></i> <b>{{ offline.pending() }}</b> sin subir: se reintenta solo</span>
                <button pButton [text]="true" size="small" class="ic-net-retry" (click)="retrySync()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Reintentar</span></button>
              } @else {
                <span class="ic-net-subiendo"><i class="pi pi-cloud-upload" aria-hidden="true"></i> Subiendo <b>{{ offline.pending() }}</b>…</span>
              }
            }
          </div>
        }
        <!-- [ICR.8E.1] Lo que el servidor no aceptó pero guardó: nada se queda sólo en el teléfono y no hay nada que hacer aquí. -->
        @if ((enElServidor().length || descartadasPorSupervisor().length) && !capturandoConEncabezado()) {
          <details class="ic-net ic-en-servidor">
            <summary>
              @if (enElServidor().length) { <b>{{ enElServidor().length }}</b> {{ enElServidor().length === 1 ? 'captura ya está en el servidor: la resuelve' : 'capturas ya están en el servidor: las resuelve' }} tu supervisor. Sigue contando. }
              @if (descartadasPorSupervisor().length) { Se {{ descartadasPorSupervisor().length === 1 ? 'descartó' : 'descartaron' }} <b>{{ descartadasPorSupervisor().length }}</b>. }
            </summary>
            <ul class="ic-discarded-list">
              @for (d of enElServidor(); track d.scan_uuid) {
                <li><b>{{ d.quantity }}</b> · {{ d.nombre || d.barcode || 'producto sin identificar en este equipo' }} <small>{{ d.motivo_descarte }}</small></li>
              }
              @for (d of descartadasPorSupervisor(); track d.scan_uuid) {
                <li><b>{{ d.quantity }}</b> · {{ d.nombre || d.barcode || 'producto sin identificar en este equipo' }} <small>{{ d.motivo_descarte }}</small></li>
              }
            </ul>
          </details>
        }
        <!-- [ICR.R4b] (D37) Capturas de otra persona en este teléfono: esperan a que esa persona vuelva a entrar aquí. -->
        @if (offline.deOtraPersona() > 0) {
          <div class="ic-net" role="status">
            <span><i class="pi pi-user" aria-hidden="true"></i> <b>{{ offline.deOtraPersona() }}</b> {{ offline.deOtraPersona() === 1 ? 'captura' : 'capturas' }} de otra persona en este teléfono: se suben cuando esa persona vuelva a entrar aquí. No borres la app.</span>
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
            <span><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No se pudo descargar el catálogo. Con señal puedes contar igual; sin señal no se van a reconocer los códigos.</span>
            <button pButton size="small" severity="secondary" class="ic-cat-reintentar" (click)="reintentarCatalogo()"><span class="p-button-label">Reintentar</span></button>
            <!-- [ICR.R5c] (D42) La jornada espera el catálogo: con señal, la persona puede seguir sin él. -->
            @if (esperandoCatalogo() && offline.online()) {
              <button pButton size="small" severity="secondary" [text]="true" class="ic-cat-con-senal" (click)="contarConSenalAhora()"><span class="p-button-label">Contar con señal</span></button>
            }
          </div>
        }
        @if (!offline.online() && catalogoLocal() === 0) {
          <div class="ic-net ic-net-off" role="alert">
            <span><i class="pi pi-database"></i> Este dispositivo no tiene descargado el catálogo del folio y no hay conexión: ningún código se va a reconocer. Conéctate una vez antes de empezar.</span>
          </div>
        }
        @if (verFalta()) {
        <!--
          [ICR.M10] El código casa con más de un producto y la captura está DETENIDA, no
          perdida: en el folio de Yurécuaro una cuchara y un tenedor de Reyher comparten
          código. Hasta que alguien diga cuál contó, la captura no entra al folio — por eso
          esto es rojo y pide una acción, no un aviso que se pueda ignorar.
        -->
        @if (ambiguos().length) {
          <div class="ic-net ic-net-off ic-net-discarded" role="alert">
            @if (porElegir().length) {
            <span><i class="pi pi-question-circle"></i> {{ porElegir().length }} escaneo(s) esperan que digas qué producto contaste.</span>
            } @else {
            <span><i class="pi pi-info-circle" aria-hidden="true"></i> {{ textoSinNombre() }}</span>
            }
            @for (a of ambiguos(); track a.scan_uuid) {
              <div class="ic-ambiguo">
                @if (esAmbiguoSinNombre(a)) {
                <span class="ic-ambiguo-cab">Anotaste <b>{{ a.quantity }}</b> sin nombre, con el código {{ a.barcode }}. El supervisor le pone nombre; si sabes cuál es, búscalo.</span>
                } @else {
                <span class="ic-ambiguo-cab">Contaste <b>{{ a.quantity }}</b> con el código {{ a.barcode }}. ¿Cuál era?</span>
                }
                @for (c of a.candidatos ?? []; track c.product_id) {
                  <button pButton type="button" severity="secondary" size="small" class="ic-ambiguo-btn" (click)="elegirCandidato(a.scan_uuid, c.product_id)"><span class="p-button-label">{{ c.product_name || c.sku || 'Producto sin nombre' }}@if (c.sku) { · {{ c.sku }} }</span></button>
                }
                <!--
                  ⭐ [ICR.T0] Sin candidatos = el codigo no casa con NINGUN producto (404 «Sin
                  producto para el codigo»). Antes decia «avisa al supervisor y vuelve a
                  contarlo»; ahora se busca aqui mismo y elegir reenvia ESTA captura (mismo
                  scan_uuid): un toque para abrir, escribir, un toque para elegir.
                -->
                @if (!(a.candidatos ?? []).length) {
                  @if (buscandoPara() === a.scan_uuid) {
                    <div class="ic-ambiguo-busca" data-foco-propio>
                      <input id="ic-busca-ambiguo" pInputText class="ic-input" [ngModel]="busquedaTexto()" (ngModelChange)="busquedaTexto.set($event)"
                             (keydown.enter)="buscarParaAmbiguo()" placeholder="Nombre o SKU" enterkeyhint="search"
                             autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Buscar el producto por nombre o SKU" />
                      <button pButton type="button" size="small" severity="secondary" [loading]="buscandoProducto()" (click)="buscarParaAmbiguo()"><span class="p-button-label">Buscar</span></button>
                    </div>
                    @for (c of busquedaResultados(); track c.product_id) {
                      <button pButton type="button" severity="secondary" size="small" class="ic-ambiguo-btn" (click)="elegirParaAmbiguo(a.scan_uuid, c)"><span class="p-button-label">{{ c.product_name || c.sku || 'Producto sin nombre' }}@if (c.sku) { · {{ c.sku }} }</span></button>
                    }
                    @if (busquedaSinResultado()) {
                      <span class="ic-ambiguo-sin">No encontré ese producto en el folio. Prueba con otra palabra o avisa al supervisor.</span>
                    }
                  } @else {
                    <span class="ic-ambiguo-sin">Ese código no casa con ningún producto.</span>
                    <button pButton type="button" size="small" class="ic-ambiguo-btn" (click)="abrirBusqueda(a.scan_uuid)"><span class="p-button-icon p-button-icon-left pi pi-search" aria-hidden="true"></span><span class="p-button-label">Buscar el producto</span></button>
                  }
                }
              </div>
            }
          </div>
        }
        <!--
          ⭐ [ICR.T0] EL CODIGO ES DE OTRA UNIDAD (409 UNIDAD_NO_DECLARADA): la captura sigue viva y
          falta decir en que unidad se conto. Un toque por unidad; se reenvia con el mismo
          scan_uuid. Antes se reintentaba sola contra el mismo 409, para siempre.
        -->
        @if (faltaUnidad().length) {
          <div class="ic-net ic-net-off ic-net-discarded" role="alert">
            <span><i class="pi pi-question-circle" aria-hidden="true"></i> {{ faltaUnidad().length }} escaneo(s) esperan que digas en qué unidad contaste.</span>
            @for (u of faltaUnidad(); track u.scan_uuid) {
              <div class="ic-ambiguo">
                <span class="ic-ambiguo-cab">Contaste <b>{{ u.quantity }}</b> de {{ u.nombre || u.barcode || 'este producto' }}. ¿En qué unidad?</span>
                @for (op of unidadesPara(u); track op.unit) {
                  <button pButton type="button" severity="secondary" size="small" class="ic-ambiguo-btn" (click)="elegirUnidad(u.scan_uuid, op.unit)"><span class="p-button-label">{{ palabraDeUnidad(op.unit, 2) }}@if (op.factor && op.factor !== 1) { · de {{ op.factor }} }</span></button>
                }
                @if (!unidadesPara(u).length) {
                  <span class="ic-ambiguo-sin">@if (offline.online()) { Buscando las unidades de este producto… } @else { Sin conexión no se pueden leer sus unidades: se piden al volver la señal. }</span>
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
                  <b>{{ v.product_name || v.sku || 'Producto' }}</b>@if (v.capture_mode === 'added') {<span> — se <b>sumó</b> a lo de @for (o of v.other_captures; track $index) {<span class="ic-aviso-donde">{{ o.aisle_code || 'sin anaquel' }}</span>@if (o.counted_by_name) {<span> ({{ o.counted_by_name }})</span>}@if (!$last) {<span>, </span>}}</span>} @else {<span> — <b>reemplazó</b> tu captura@if (v.previous_own_qty !== null) {<span> de {{ v.previous_own_qty }}</span>} en este anaquel</span>}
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
        <!--
          ⭐⭐ [ICR.T0] RECHAZADAS POR EL SERVIDOR, NO PERDIDAS. Permiso, asignacion, rack,
          segregacion por vuelta, unidad sin declarar: causas que cambian. Se reintentan SOLAS
          al recargar sesion o permisos, al cambiar la fase, al tomar un rack y con espera
          creciente (2, 5, 15, 30 min); aqui se VEN con su motivo y se reenvian en un toque.
          El nombre del producto, nunca un UUID.
        -->
        @if (rechazadasDelServidor().length) {
          <div class="ic-net ic-net-off ic-net-discarded" role="alert">
            <span><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ rechazadasDelServidor().length }} captura(s) rechazada(s) por el servidor — todavía no entran al folio.@if (rechazadasAutomaticas() > 0) { Se reintentan solas; si el motivo no cambia, avisa al supervisor. }</span>
            <ul class="ic-discarded-list">
              @for (d of rechazadasDelServidor(); track d.scan_uuid) {
                <li>
                  @if (esDeshacer(d)) {Deshacer de }<b>{{ d.quantity }}</b> · {{ d.nombre || d.barcode || 'producto sin identificar en este equipo' }} <small>{{ d.motivo_descarte }}</small>
                  <button pButton type="button" [text]="true" size="small" class="ic-rechazo-uno" [disabled]="reenviando() || !offline.online()" (click)="reenviar([d.scan_uuid], true)" [attr.aria-label]="'Reenviar la captura de ' + (d.nombre || d.barcode || 'este producto')"><span class="p-button-icon pi pi-send" aria-hidden="true"></span></button>
                </li>
              }
            </ul>
            @if (rechazadasAutomaticas() > 0) {
              <button pButton type="button" size="small" class="ic-rechazo-todas" [loading]="reenviando()" [disabled]="!offline.online()" (click)="reenviar()"><span class="p-button-icon p-button-icon-left pi pi-send" aria-hidden="true"></span><span class="p-button-label">Reenviar {{ rechazadasAutomaticas() === 1 ? 'ahora' : 'las ' + rechazadasAutomaticas() }}</span></button>
            }
          </div>
        }
        <!--
          [ICR.T0] REEMPLAZADAS: una captura mas nueva del mismo producto, mismo rack y misma vuelta
          YA SUBIO, asi que esta no se manda sola ni con «Reenviar las N»: llegaria al ultimo y la
          pisaria. No es un rechazo ni un error: no va en rojo. Sale sola con el «Reenviar» de su
          fila, que dice el riesgo en una linea.
        -->
        @if (reemplazadasLista().length) {
          <div class="ic-net" role="status">
            <span><i class="pi pi-clone" aria-hidden="true"></i> {{ reemplazadasLista().length }} captura(s) no se mandan porque ya subió una más nueva del mismo producto en el mismo rack.</span>
            <ul class="ic-discarded-list">
              @for (d of reemplazadasLista(); track d.scan_uuid) {
                <li>
                  <b>{{ d.quantity }}</b> · {{ d.nombre || d.barcode || 'producto sin identificar en este equipo' }}
                  <small class="ic-rechazo-ojo">Ya subió una más nueva en el mismo anaquel: reenviar ésta la reemplazaría.</small>
                  <button pButton type="button" [text]="true" size="small" class="ic-rechazo-uno" [disabled]="reenviando() || !offline.online()" (click)="reenviar([d.scan_uuid], true)" [attr.aria-label]="'Reenviar de todos modos la captura de ' + (d.nombre || d.barcode || 'este producto')"><span class="p-button-icon pi pi-send" aria-hidden="true"></span></button>
                </li>
              }
            </ul>
          </div>
        }
        <!--
          ⭐ [ICR.T0] LA FASE CAMBIO MIENTRAS ESPERABAN. Se capturaron sin fase cuando la pantalla
          sabia que el folio iba en la vuelta X; la lectura fresca dice Y. Mandarlas solas a
          cualquiera de las dos podria pisar un conteo: decide la persona, en un toque.
        -->
        @for (g of gruposFaseCambio(); track g.vista + '>' + g.nueva) {
          <div class="ic-net ic-net-off ic-net-discarded" role="alert">
            <span><i class="pi pi-question-circle" aria-hidden="true"></i> <b>{{ g.scanUuids.length }}</b> captura(s) se hicieron cuando el folio iba en la vuelta {{ g.vista }}; ahora va en la {{ g.nueva }}.</span>
            <button pButton type="button" size="small" severity="secondary" class="ic-ambiguo-btn" (click)="mandarAVuelta(g.scanUuids, g.vista)"><span class="p-button-label">Mandarlas a la vuelta {{ g.vista }}</span></button>
            <button pButton type="button" size="small" severity="secondary" class="ic-ambiguo-btn" (click)="mandarAVuelta(g.scanUuids, g.nueva)"><span class="p-button-label">A la vuelta {{ g.nueva }}</span></button>
          </div>
        }
        <!-- Escaneos que el servidor ya no puede aceptar: el folio no admite conteos (cerrado,
             cancelado, reconciliado). [ICR.T0] Es el UNICO rechazo terminal. Las capturas
             viejas de este bloque pueden ser de otras causas (antes de T0 aqui caia todo 409):
             por eso tambien se pueden reenviar; si el folio sigue cerrado, el servidor lo repite. -->
        @if (discarded().length) {
          <div class="ic-net ic-net-off ic-net-discarded" role="alert">
            <span><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ discarded().length }} escaneo(s) que el folio ya no acepta — no llegaron al conteo. Avisa al supervisor.</span>
            <ul class="ic-discarded-list">
              @for (d of discarded(); track d.scan_uuid) {
                <li><b>{{ d.quantity }}</b> · {{ d.nombre || d.barcode || 'producto sin identificar en este equipo' }} <small>{{ d.motivo_descarte }}</small></li>
              }
            </ul>
            <button pButton type="button" [text]="true" size="small" class="ic-rechazo-todas" [loading]="reenviando()" [disabled]="!offline.online()" (click)="reenviarDescartadas()"><span class="p-button-icon p-button-icon-left pi pi-send" aria-hidden="true"></span><span class="p-button-label">Reenviar</span></button>
          </div>
        }
        }

        @if (selectedFolioId() && !sessionActive() && justFinishedPass() === null) {
          <!-- Pantalla de inicio: arrancar la jornada de conteo -->
          <div class="ic-start">
            <i class="pi pi-stopwatch"></i>
            <!-- [ICR.T0] Sin lectura la fase es «—»: decir «Fase 1 · Primer conteo» sería inventarla. -->
            <h2>@if (currentPass() !== null) {{{ currentPass() === 1 ? 'Primer conteo' : 'Segundo conteo' }}} @else {Conteo}</h2>
            <p>Al iniciar entras en modo conteo: la app queda fija en esta pantalla hasta que toques <b>Salir del conteo</b>.</p>
            <button pButton class="ic-start-btn" [loading]="starting()" (click)="startCount()"><span class="p-button-icon p-button-icon-left pi pi-play" aria-hidden="true"></span><span class="p-button-label">Iniciar conteo</span></button>
            <!-- [ICR.R5c] (D42) Primero el catálogo: se dice por qué el botón sigue cargando. -->
            @if (esperandoCatalogo() && starting()) {
              <p class="ic-start-espera" role="status">Bajando el catálogo. Tu anaquel llega en cuanto termine.</p>
            }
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
            <h2>{{ justFinishedPass() === 1 ? 'Primer conteo' : 'Segundo conteo' }} terminado</h2>
            @if (faseCambio().length) {
              <p><b>{{ faseCambio().length }}</b> capturas esperan que digas a qué vuelta van. Resuélvelo arriba antes de irte.</p>
            } @else if (faltaUnidad().length) {
              <p><b>{{ faltaUnidad().length }}</b> escaneos esperan que digas en qué unidad contaste. Resuélvelos arriba antes de irte.</p>
            } @else if (porElegir().length) {
              <!-- Va primero: estos SI cuentan como pendientes, pero reintentar no los mueve
                   — lo que falta es que alguien diga qué producto contó, arriba. -->
              <p><b>{{ porElegir().length }}</b> escaneos esperan que digas qué producto contaste. Resuélvelos arriba antes de irte: así como están, no entran al folio.</p>
            } @else if (offline.pending() > 0) {
              <!-- [ICR.M51] Lo que sube solo pide ESPERAR; lo ambiguo pide CONTESTAR. Son dos frases. -->
              <p>Faltan <b>{{ offline.pending() }}</b> escaneos por subir. No cierres la app ni te vayas hasta que llegue a cero.</p>
            } @else if (rechazadasDelServidor().length) {
              <!-- [ICR.T0] Rechazadas: no estan perdidas, pero tampoco en el folio. Se dice cuantas y que hacer. -->
              <p>El sistema no aceptó <b>{{ rechazadasDelServidor().length }}</b> capturas y todavía no entran al folio. Se reintentan solas; si no suben, toca «Reenviar» arriba o avisa al supervisor antes de irte.</p>
            } @else if (discarded().length) {
              <p>Tu conteo subió, pero <b>{{ discarded().length }}</b> escaneos quedaron rechazados y no entraron al folio. Avisa al supervisor antes de irte.</p>
            } @else {
              <!-- [ICR.FL.C14] En un 13+13 no hay «siguiente conteo»: lo que sigue son los recuentos. -->
              <p>Todo lo que contaste ya se subió. {{ esTrece() ? 'Si quedan recuentos, sigue en «Recontar»; si no, espera a que el supervisor cierre el folio.' : 'Espera a que el supervisor abra el siguiente conteo o cierre el folio.' }}</p>
              @if (ambiguosSinNombre().length) { <p>{{ textoSinNombre() }}</p> }
            }
            <button pButton [text]="true" severity="secondary" (click)="startCount()"><span class="p-button-icon p-button-icon-left pi pi-replay" aria-hidden="true"></span><span class="p-button-label">Volver a este conteo</span></button>
          </div>
        }

        @if (sessionActive()) {
          <!--
            ⭐⭐ [ICR.UI.8] EL CAMBIO DE ANAQUEL NUNCA ES EN SILENCIO. Edgar, 2026-12-01: «hacer aun mas
            notorio el cambio de rack: [tu rack ahora es E...] con ventana emergente». La ventana
            bloquea: mientras no se confirma no se registra nada (ni en el anaquel viejo ni en el
            nuevo). Escanear la etiqueta del anaquel confirma sola (un toque menos, y no se puede
            confirmar de lejos); «Ya estoy ahi» es la salida sin etiqueta.
          -->
          <!-- [ICR.Z1.3] Auditoria: dialog NATIVO modal (showModal): pagina inerte, foco contenido; Esc no lo cierra (hay que confirmar). -->
          <dialog #cambioDialog class="ic-cambio ic-cambio-dlg" aria-labelledby="ic-cambio-titulo" aria-describedby="ic-cambio-donde" (cancel)="$event.preventDefault()">
            @if (anaquelPorConfirmar(); as nuevo) {
                <!-- [ICR.Z1.16] Sin anaquel libre la cola da AYUDA por niveles: la misma ventana dice a quien y con que niveles. -->
                <p id="ic-cambio-titulo" class="ic-cambio-titulo">@if (textoAyuda()) {Vas a ayudar en} @else {Tu anaquel ahora es}</p>
                <p class="ic-cambio-codigo">{{ nuevo.code }}</p>
                @if (textoAyuda(); as ta) {<p class="ic-cambio-ayuda">{{ ta }}</p>}
                <p id="ic-cambio-donde" class="ic-cambio-donde">@if (dondeEsta(nuevo); as donde) {<span>{{ donde }}</span><span aria-hidden="true"> · </span>}<span>{{ nombreDeVuelta(nuevo.pass) }}</span></p>
                <label class="ic-label" for="ic-cambio-etiqueta">@if (primerPasoAyuda(); as pp) { {{ pp }} } @else if ((nuevo.niveles ?? []).length) {Escanea la etiqueta del nivel 1 de {{ nuevo.code }}} @else {Escanea la etiqueta del anaquel}</label>
                <input #etiquetaInput id="ic-cambio-etiqueta" pInputText type="text" class="ic-input ic-cambio-input"
                       inputmode="none" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done"
                       [(ngModel)]="etiquetaEscaneada" (keydown.enter)="alEscanearEnLaVentana()" />
                <!-- [ICR.Z1.20] Sin lector, la etiqueta se lee con la CÁMARA del teléfono (Edgar, 2-dic). -->
                @if (scanSupported()) {
                  <button pButton type="button" severity="secondary" [outlined]="true" class="ic-cambio-camara" (click)="etiquetaConCamara()"><span class="p-button-icon p-button-icon-left pi pi-camera" aria-hidden="true"></span><span class="p-button-label">Usar la cámara</span></button>
                }
                @if (etiquetaNoEs(); as otra) {
                  <p class="ic-cambio-no" role="alert">@if (esCodigoDeProducto(otra)) {Eso es un producto. Escanea la etiqueta del anaquel {{ nuevo.code }}.} @else {{{ otra }} no es una etiqueta de {{ nuevo.code }}.}</p>
                }
                @if (etiquetaDeOtro(); as quien) {
                  <p class="ic-cambio-no" role="alert">Ese nivel lo cuenta {{ quien }}. @if (primerPasoAyuda(); as pp) { {{ pp }}. }</p>
                }
                <button pButton class="ic-cambio-ok" (click)="confirmarAnaquel()"><span class="p-button-icon p-button-icon-left pi pi-map-marker" aria-hidden="true"></span><span class="p-button-label">Ya estoy ahí</span></button>
            }
          </dialog>
          <!--
            ⭐⭐ [ICR.Z1.16] AVISO A LA DUEÑA: «Te ayuda Pedro con los niveles 4 y 5». Dialog nativo modal,
            un boton. El lector sigue mandando: lo escaneado aqui cierra el aviso y se atiende como
            siempre (no se pierde un escaneo por una ventana). Esc = Entendido.
          -->
          <dialog #ayudaDialog class="ic-ayuda-dlg" aria-labelledby="ic-ayuda-titulo" (cancel)="$event.preventDefault(); entendiAviso()">
            @if (avisosAyuda().length) {
              <p id="ic-ayuda-titulo" class="ic-ayuda-titulo"><i class="pi pi-users" aria-hidden="true"></i> {{ rackActual()?.code }}</p>
              @for (a of avisosAyuda(); track a.llave) {<p class="ic-ayuda-texto">{{ a.texto }}</p>}
              <p class="ic-ayuda-nota">Sigue con tus niveles; los suyos no los cuentes.</p>
              <label class="ic-label" for="ic-ayuda-escaneo">O escanea y sigue contando</label>
              <input #ayudaEscaneo id="ic-ayuda-escaneo" pInputText type="text" class="ic-input ic-cambio-input"
                     inputmode="none" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done"
                     [(ngModel)]="escaneoEnAviso" (keydown.enter)="entendiAviso()" />
              <button pButton type="button" class="ic-ayuda-ok" (click)="entendiAviso()"><span class="p-button-label">Entendido</span></button>
            }
          </dialog>
          <!--
            ⭐⭐ [ICR.Z1.3] «TERMINE» CON NIVELES SIN CONTAR: una sola ventana, una pregunta por nivel.
            «Vacio» lo declara (con nombre y hora, en el servidor); «Me falta contarlo» te regresa a
            ese nivel. Con todos «Vacio» el anaquel se cierra solo. Dialog nativo modal: la pagina
            queda inerte y Esc es «Volver». El lector tambien manda: escanear la etiqueta de un nivel
            preguntado es «Me falta contarlo».
          -->
          <dialog #nivelesDialog class="ic-niveles-dlg" aria-labelledby="ic-niveles-titulo" (close)="alCerrarVentanaDeNiveles()">
            @if (preguntaNiveles(); as faltan) {
              <p id="ic-niveles-titulo" class="ic-niveles-titulo">{{ rackActual()?.code }}: {{ faltan.length === 1 ? 'un nivel' : faltan.length + ' niveles' }} sin contar</p>
              <!--
                ⛔ [ICR.13+13.O5] (D4) «Todos estan vacios» YA NO CIERRA ni es el boton principal: MARCA cada
                nivel a la vista. Solo sale con mas de un nivel. Se queda en su lugar y se apaga al marcar: un
                doble toque no cae sobre el boton que confirma, que sale ABAJO de la lista.
              -->
              @if (faltan.length > 1) {
                <button pButton type="button" severity="secondary" [outlined]="true" class="ic-niveles-todos" [disabled]="!!textoConfirmar()" (click)="tocarTodosVacios()"><span class="p-button-label">Todos están vacíos</span></button>
              }
              <ul class="ic-niveles-lista">
                @for (n of faltan; track n.bin_id) {
                  <li class="ic-niveles-fila" [class.ic-niveles-fila--vacio]="respuestasNiveles()[n.bin_id] === 'vacio'">
                    <span class="ic-niveles-pregunta">Nivel {{ n.nivel ?? n.code }}: ¿vacío?</span>
                    <span class="ic-niveles-botones">
                      <button pButton type="button" size="small" [outlined]="respuestasNiveles()[n.bin_id] !== 'vacio'"
                              [attr.aria-pressed]="respuestasNiveles()[n.bin_id] === 'vacio'" (click)="responderNivel(n, 'vacio')">
                        @if (respuestasNiveles()[n.bin_id] === 'vacio') {<span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span>}<span class="p-button-label">Vacío</span>
                      </button>
                      <button pButton type="button" size="small" severity="secondary" (click)="responderNivel(n, 'falta')"><span class="p-button-label">Me falta contarlo</span></button>
                    </span>
                  </li>
                }
              </ul>
              <!-- ⛔ [ICR.13+13.O5] (D4) El cierre lo pide ESTE boton, que nombra los niveles que se guardan como vacios. -->
              <div aria-live="polite">
                @if (textoConfirmar(); as t) {
                  <button pButton type="button" class="ic-niveles-confirmar" (click)="confirmarVacios()"><span class="p-button-label">{{ t }}</span></button>
                }
              </div>
              <label class="ic-label" for="ic-niveles-escaneo">O escanea la etiqueta del nivel que te falta</label>
              <input #nivelesEscaneo id="ic-niveles-escaneo" pInputText type="text" class="ic-input ic-cambio-input"
                     inputmode="none" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done"
                     [(ngModel)]="escaneoEnNiveles" (keydown.enter)="alEscanearEnNiveles()" />
              <button pButton type="button" [text]="true" severity="secondary" class="ic-niveles-volver" (click)="cancelarPreguntaNiveles()"><span class="p-button-label">Volver</span></button>
            }
          </dialog>
          <!--
            ⭐ [ICR.8E.13] [ICR.8E.17] El servidor pregunta antes de cerrar: ¿es otra mercancía que la de TA01?, ¿de verdad
            está vacío? Un escaneo no contesta. Esc o «atrás» es «Volver al anaquel»: sigue siendo suyo.
            [ICR.8E.14] Y antes de anotar una cantidad enorme: suele ser una clave tecleada como cantidad.
          -->
          <dialog #cierreDialog class="ic-niveles-dlg" aria-labelledby="ic-cierre-titulo" (close)="alCerrarVentanaDeAntes()">
            @if (preguntaCierre(); as pc) {
              <p id="ic-cierre-titulo" class="ic-niveles-titulo">Antes de cerrar {{ rackActual()?.code }}</p>
              @for (a of pc.avisos; track a.clave) {
                <p class="ic-cierre-texto">{{ a.texto }}</p>
                @if (a.productos?.length) {
                  <ul class="ic-cierre-prods">@for (p of a.productos; track $index) { <li>{{ p }}</li> }</ul>
                }
              }
              @if (escaneoSinContestar()) { <p class="ic-doble-no" role="alert">Primero contesta la pregunta.</p> }
              <button pButton type="button" severity="secondary" [outlined]="true" class="ic-niveles-confirmar" (click)="volverAlAnaquel()"><span class="p-button-label">Volver al anaquel</span></button>
              <button pButton type="button" severity="secondary" [outlined]="true" class="ic-niveles-confirmar" (click)="confirmarElCierre()"><span class="p-button-label">{{ textoDeConfirmarCierre(pc.avisos) }}</span></button>
              <input #cierreEscaneo class="ic-escaneo-oculto" type="text" inputmode="none" autocomplete="off" aria-label="Lector (contesta primero la pregunta)"
                     [(ngModel)]="escaneoEnCierre" (keydown.enter)="alEscanearEnCierre()" />
            } @else if (preguntaCantidad(); as g) {
              <p id="ic-cierre-titulo" class="ic-niveles-titulo">¿Seguro que son {{ g.cantidad | number: '1.0-3' }} {{ palabraDeUnidad(g.unidad, g.cantidad) }}?</p>
              <p class="ic-cierre-texto">Revisa que no sea una clave o un código.</p>
              @if (escaneoSinContestar()) { <p class="ic-doble-no" role="alert">Primero contesta la pregunta.</p> }
              <button pButton type="button" severity="secondary" [outlined]="true" class="ic-niveles-confirmar" (click)="corregirCantidadGrande()"><span class="p-button-label">Corregir</span></button>
              <button pButton type="button" severity="secondary" [outlined]="true" class="ic-niveles-confirmar" (click)="cantidadGrandeBien()"><span class="p-button-label">Sí, son {{ g.cantidad | number: '1.0-3' }}</span></button>
              <input #cierreEscaneo class="ic-escaneo-oculto" type="text" inputmode="none" autocomplete="off" aria-label="Lector (contesta primero la pregunta)"
                     [(ngModel)]="escaneoEnCierre" (keydown.enter)="alEscanearEnCierre()" />
            }
          </dialog>
          <!--
            [ICR.M12] EL AVANCE va FUERA de lo pegado, a proposito.

            «Llevas N» no se consulta mientras se teclea: se mira al levantar la vista. Si
            viaja pegado arriba, roba 24px a lo que SI se mira, que es el producto. Medido el
            2026-11-28: con el progreso adentro, la barra pegada crecia a ~150px y tapaba la
            unidad y la mitad del campo de cantidad — y la captura de pantalla lo desmintio
            despues de que el rect dijera que «se veian».
          -->
          <!--
            ⛔⛔ [ICR.T0] UN FALLO DE LECTURA NO ES CERO. Pintaba «progress()?.mine ?? 0»: si la
            consulta fallaba —o todavia no contestaba— la persona leia «llevas 0 · el folio 0/0»
            (Estandar 1.3). Sin lectura sale «—», la barra no se dibuja, y si fallo se DICE con
            un Reintentar. La regla vive en conteo-avance-publicado.ts, con su prueba.
          -->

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
                <!--
                  ⭐⭐ [ICR.UI.8] EL ANAQUEL ES EL ANCLA. Edgar, 2026-12-01: «hacer notorio el rack que
                  se esta escribiendo». Era un chip chico junto a «Termine»: ahora es lo primero y lo
                  mas grande de la zona pegada, con la vuelta, y se ve mientras se teclea.
                -->
                <div class="ic-anaquel" [class.ic-anaquel--compacto]="!!resolved()" [attr.aria-label]="'Estás contando en el anaquel ' + r.code + (rotuloNivel() ? ', ' + rotuloNivel() : '') + ', ' + nombreDeVuelta(r.pass)">
                  <!-- [ICR.Z1.3] «TC06 · nivel 2 de 5»: donde estoy parado, grande y de un vistazo. -->
                  <span class="ic-anaquel-codigo">{{ r.code }}</span>
                  @if (rotuloNivel(); as rn) {<span class="ic-anaquel-nivel">{{ rn }}</span>}
                  <span class="ic-anaquel-meta">@if (dondeEsta(r); as donde) {<span>{{ donde }}</span><span aria-hidden="true"> · </span>}<span>{{ nombreDeVuelta(r.pass) }}</span></span>
                  <!-- [ICR.Z1.16] Quien ayuda ve a quien ayuda; la dueña ve quien le ayuda (sin cantidades). -->
                  @if (ayudaActual(); as a) {<span class="ic-anaquel-ayuda"><i class="pi pi-users" aria-hidden="true"></i> Ayudas a {{ a.dueno.nombre }}</span>}
                  @else if (conAyudaDe(); as quien) {<span class="ic-anaquel-ayuda"><i class="pi pi-users" aria-hidden="true"></i> Te ayuda {{ quien }}</span>}
                </div>
                @if (porSubir() > 0 || !offline.online()) {
                  <span class="ic-nube" role="status"><i class="pi" [class.pi-cloud-upload]="offline.online()" [class.pi-ban]="!offline.online()" aria-hidden="true"></i> @if (!offline.online()) {Sin señal · }{{ porSubir() }} por subir</span>
                }
              } @else if (pidiendoRack()) {
                <span class="ic-rack-esperando"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Pidiendo tu siguiente anaquel…</span>
              } @else if (aRecontar(); as ar) {
                <!--
                  ⭐⭐ [ICR.13+13.FLUIDO] / [ICR.13+13.E10] Sin anaquel en un 13+13 el siguiente paso es recontar: el cambio
                  se ANUNCIA donde estaba el anaquel (una línea) y el botón principal lleva a «Recontar» con este folio,
                  con el foco. No navega sola. Al recontador, el mismo botón: antes leía el motivo sin cómo ir.
                -->
                <div class="ic-a-recontar" role="status" aria-live="polite">
                  <span id="ic-a-recontar-aviso" class="ic-a-recontar-aviso"><i class="pi pi-flag" aria-hidden="true"></i> {{ ar.aviso }}</span>
                  <!-- Con el foco en el botón, el lector dice también el aviso (aria-describedby): el cambio no pasa en silencio. -->
                  <button #recontarBtn pButton type="button" class="ic-a-recontar-btn" aria-describedby="ic-a-recontar-aviso" [loading]="yendoARecontar()" (click)="irARecontar()"><span class="p-button-label">{{ ar.boton }}</span></button>
                </div>
              } @else if (colaAgotada()) {
                <!--
                  [ICR.M8b] El hueco se DECLARA (regla 11): «no queda nada» y «no te toca nada»
                  son cosas distintas, y el servidor las distingue. El motivo viene de el.
                -->
                <span class="ic-sin-racks"><i class="pi pi-flag" aria-hidden="true"></i> {{ colaAgotada() }}@if (!pedirRackFallo() && horaDeLaPausa(); as h) { El reparto se reanuda a las {{ h }}.}</span>
                <!-- [ICR.Z1.19] Si la red no contestó a tiempo, un toque para volver a pedir (nunca pantalla congelada). -->
                @if (pedirRackFallo()) {
                  <button pButton type="button" size="small" severity="secondary" [outlined]="true" class="ic-rack-reintentar" (click)="reintentarPedirRack()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Reintentar</span></button>
                } @else if (pausa() || esperaElCorte()) {
                  <!-- [ICR.13+13.O6.C3] Terminada la pausa el teléfono pide solo; el botón es para no depender de su reloj.
                       [ICR.PB.4] Lo mismo esperando el corte del preconteo: pide solo cada minuto, y el botón por si ya cortaron. -->
                  <button pButton type="button" size="small" severity="secondary" [outlined]="true" class="ic-rack-reintentar" (click)="reintentarPedirRack()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Pedir anaquel</span></button>
                }
              } @else {
                <span class="ic-sin-racks"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> Sin anaquel asignado: avisa al supervisor</span>
              }
              <!--
                «Terminar» cierra la jornada y es lo unico irreversible de esta pantalla.
                Con el pulgar sobre el teclado no puede compartir fila con lo que se toca
                cien veces por hora, asi que queda al extremo y solo con su icono + rotulo
                accesible (Von Restorff al reves: lo peligroso no se destaca, se aparta).
              -->
            </div>
            <!--
              [ICR.M12] QUE ESTOY CONTANDO, pegado junto a DONDE ESTOY.

              Estaba abajo, dentro de la tarjeta de captura, y al enfocar la cantidad con el
              teclado abierto el navegador lo desplazaba fuera de la vista: la persona tecleaba
              un numero sin el nombre del producto a la vista. Son las dos unicas cosas que no
              pueden perderse mientras se teclea — donde estoy parada y que tengo en la mano —,
              asi que viajan juntas y no se van con el desplazamiento.
            -->
            <!--
              [ICR.Z1.3] LA TIRA DE NIVELES del anaquel (sale del mapa): contado, vacio o pendiente,
              con icono y texto, nunca solo color. Cambiar de nivel es escanear su etiqueta; si no se
              lee, un toque aqui.
            -->
            @if (tira().length && !resolved()) {
              <div class="ic-niveles" role="group" aria-label="Niveles del anaquel">
                @for (n of tira(); track n.bin_id) {
                  <!-- [ICR.Z1.16] El nivel de otra persona se ve (icono de persona + su nombre al leerlo), no se elige. -->
                  <button type="button" class="ic-nivel" [class.ic-nivel--actual]="n.actual"
                          [class.ic-nivel--contado]="n.estado === 'contado' && !n.actual" [class.ic-nivel--vacio]="n.estado === 'vacio'"
                          [class.ic-nivel--otro]="!!deOtro(n)"
                          [attr.aria-pressed]="n.actual" [attr.aria-label]="textoNivel(n)" (click)="elegirNivel(n)">
                    @if (deOtro(n)) {<i class="pi pi-user" aria-hidden="true"></i>}
                    @else if (n.actual) {<!-- [ICR.FL.D5] Aquí estás: la palomita se leía como «nivel terminado». --><i class="pi pi-map-marker" aria-hidden="true"></i>}
                    @else {<i class="pi" [class.pi-check]="n.estado === 'contado'" [class.pi-minus]="n.estado === 'vacio'" [class.pi-circle]="n.estado === 'pendiente'" aria-hidden="true"></i>}
                    <span class="ic-nivel-num">{{ n.nivel ?? n.code }}</span>
                  </button>
                }
              </div>
            }
                <!-- [ICR.Z1.3] Contrato §2 fila 10: «Terminé» sólo sin producto en curso. (auditoria visual, 4) Secundario con contorno neutro y DEBAJO de la tira: no es lo primero que se ve al llegar. -->
                @if (rackActual(); as r) {
                @if (!resolved() && !code().trim()) {
                  <button pButton size="small" severity="secondary" [outlined]="true" class="ic-rack-listo" [loading]="cerrandoRack()"
                          (click)="terminarRack()"
                          [attr.aria-label]="(reparto()?.partido ? 'Terminé mis niveles de ' : 'Terminé el anaquel ') + r.code + ', dame el siguiente'">
                    <span class="p-button-icon pi pi-check" aria-hidden="true"></span>
                    <!-- [ICR.Z1.16] Anaquel compartido: cada quien cierra SUS niveles. -->
                    <span class="ic-rack-listo-txt">@if (reparto()?.partido) {Terminé mis niveles de {{ r.code }}} @else {Terminé el anaquel {{ r.code }}}</span>
                    <!-- [ICR.FL.D4] Con niveles sin contar, el botón lo dice antes de tocarlo: «faltan 4 niveles». -->
                    @if (nivelesSinContar(); as fal) {<span class="ic-rack-listo-faltan">· {{ fal === 1 ? 'falta 1 nivel' : 'faltan ' + fal + ' niveles' }}</span>}
                  </button>
                }
                <!-- ⛔ [ICR.13+13.O5] (D5) El anaquel no se cierra con capturas por subir: se dice cuantas, con texto, y se va solo cuando suben. -->
                @if (avisoAlCerrar(); as ac) {
                  <p class="ic-aviso-cierre" role="alert"><i class="pi pi-cloud-upload" aria-hidden="true"></i> <span>{{ ac }}</span></p>
                }
                }
            <!-- [ICR.Z1.3] Contrato §3: «Anotado» se queda hasta el siguiente escaneo, con Deshacer. -->
            @if (lineasAnotado(); as l) {
              <div class="ic-anotado" role="status" aria-live="polite">
                <p class="ic-anotado-titulo"><i class="pi pi-check-circle" aria-hidden="true"></i> {{ l.titulo }}</p>
                <p class="ic-anotado-linea">{{ l.cuanto }}</p>
                @if (l.llevas) {<p class="ic-anotado-linea">{{ l.llevas }}</p>}
                @if (l.senal) {<p class="ic-anotado-linea"><i class="pi pi-cloud-upload" aria-hidden="true"></i> {{ l.senal }}</p>}
                <button pButton type="button" [text]="true" severity="secondary" class="ic-anotado-deshacer" (click)="deshacerAnotado()"><span class="p-button-label">Deshacer esta captura</span></button>
              </div>
            }
            @if (buscadorAbierto() && selectedFolioId(); as folioId) {
              <app-buscador-de-producto-conteo
                [folioId]="folioId"
                [aisleId]="rackActual()?.aisle_id ?? null"
                [aisleCode]="rackActual()?.code ?? null"
                [textoInicial]="buscadorTexto()"
                [barcodeEscaneado]="codigoCruzado()"
                [productoMarcado]="buscadorMarcado()"
                [productoMarcadoId]="buscadorMarcadoId()"
                (elegido)="alElegirEnElBuscador($event)"
                [puedeSinNombre]="!!codigoParaAnotar()"
                (sinNombre)="anotarSinNombre()"
                (cerrar)="cerrarBuscador()" />
            }
            <!-- [ICR.Z1.17] El supervisor ya le puso nombre a un escaneo sin nombre de este telefono: una linea, sin rojo. -->
            @for (n of offline.nombradasPorElSupervisor(); track n.scan_uuid) {
              <p class="ic-nombrada" role="status"><i class="pi pi-check" aria-hidden="true"></i> El supervisor ya le puso nombre: <b>{{ n.nombre || 'un producto' }}</b></p>
            }
            <!-- (auditoria visual pm-11) «Lo cuenta otro»: NO se anoto. Tarjeta neutral (informacion, no exito ni error), sin aviso efimero. -->
            @if (noAnotado(); as na) {
              <div class="ic-no-anotado" role="status" aria-live="polite">
                <i class="pi pi-info-circle" aria-hidden="true"></i>
                <p class="ic-no-anotado-texto">{{ na }}</p>
              </div>
            }
            <!-- Criterio (1): que hacer ahora, en una linea. -->
            <!-- (auditoria visual, ronda 4) Con producto en curso la linea del producto SUSTITUYE a la instruccion (contrato §2 fila 2): son 24 px que «Anotar» necesita con el teclado abierto. -->
            <!-- [ICR.13+13.SIM] Sin anaquel en un 13+13 ya no hay qué escanear: el motivo de arriba es la única línea. -->
            @if (!resolved() && !sinNombre() && !sinQueEscanear()) {
            <p class="ic-instruccion" role="status" aria-live="polite">{{ instruccion() }}</p>
            }
            @if (codigoCruzado() && !resolved() && !notFound()) {
              <p class="ic-no-es-este-aviso" role="status">Código <b>{{ codigoCruzado() }}</b>: escribe el nombre del producto que tienes en la mano.</p>
            }
            @if (resolving()) {
              <div class="ic-prod ic-prod-loading"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Buscando producto…</div>
            } @else if (resolved()) {
              <!--
                (auditoria visual del PM, ronda 2, pm-41/42) UNA sola linea de producto mientras se anota:
                «Ferrero Rocher 24P · Caja de 24 piezas · Cambiar». Con el teclado abierto (390 x 490) no
                caben la tarjeta de 95 px y ademas la cantidad, la unidad, la cuenta y «Anotar». La marca
                sale de esta linea (no decide nada al contar).
              -->
              <!--
                [ICR.FL.C2] (Edgar, 2026-12-20) La tarjeta verde dice QUÉ producto es, con lo que lo confirma antes de anotar:
                el nombre completo (hasta dos renglones), el SKU y la marca, y la presentación como pregunta que se contesta
                mirando la caja («¿La caja trae 24 piezas?» · No). La cuenta ya no se repite abajo: la dice «Anotar».
                [ICR.FL.C7] Una sola salida, «¿No es este?»: busca el correcto y guarda el código que se escaneó.
              -->
              <div class="ic-prod ic-prod-ok ic-prod-linea" aria-live="polite">
                <i class="pi pi-check-circle" aria-hidden="true"></i>
                <span class="ic-prod-linea-texto"><span class="ic-prod-name">{{ resolved()?.product_name }}</span>@if (fichaDelProducto(); as fi) {<span class="ic-prod-ficha">{{ fi }}</span>}@if (presentacion(); as pr) {<span class="ic-prod-presentacion">@if (preguntaDeLaCaja(); as q) {{{ q }} <button type="button" class="ic-prod-no" (click)="abrirOtraUnidad()" aria-label="No trae eso: elegir otra unidad">No</button>} @else {{{ pr }}}</span>}</span>
                <button pButton type="button" [text]="true" size="small" severity="secondary" class="ic-codigo-cambiar" (click)="noEsEste()" aria-label="¿No es este producto?"><span class="p-button-label">¿No es este?</span></button>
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
                          (click)="elegirProducto(c)"><span class="p-button-label">{{ c.product_name || 'Producto sin nombre' }}</span></button>
                }
                @if (candidatosTotal() > candidatos().length) {
                  <span class="ic-elegir-mas">Si no está aquí, escribe una palabra más (la marca o el tamaño).</span>
                }
              </div>
            } @else if (notFound()) {
              @if (sinNombre() && offline.online()) {
                <!-- [ICR.FL.E2] Ya decidió anotarlo sin nombre: el rojo de «no es de ningún producto» ya no le pide nada. -->
                <div class="ic-prod ic-prod-warn"><i class="pi pi-tag" aria-hidden="true"></i> <span class="ic-prod-texto ic-sin-nombre-unidad">Sin nombre: cuenta en <b>piezas</b>. <small>({{ codigoCruzado() || code() }})</small></span></div>
              } @else if (servidorNoContesto() && offline.online()) {
                <!-- [ICR.Z1.19] La red no contesto en 3 s: se anota por codigo y se identifica al subir (igual que sin senal). -->
                <div class="ic-prod ic-prod-warn"><i class="pi pi-clock" aria-hidden="true"></i> <span class="ic-prod-texto">La red está lenta: anótalo y se identifica al subir.</span></div>
              } @else if (!offline.online()) {
                <div class="ic-prod ic-prod-warn"><i class="pi pi-cloud" aria-hidden="true"></i> <span class="ic-prod-texto">Sin conexión — se registra y se identifica al subir.</span></div>
              } @else {
                <!-- [ICR.Z1.16] Auditoria visual del PM (pm-10): el texto va en UN span; suelto, el flex lo partia en tres columnas. -->
                <!-- [ICR.Z1.29] Primero BUSCAR por nombre (28 «sin nombre» sin resolver el 2-dic, varios eran etiquetas de precio). -->
                <div class="ic-prod ic-prod-bad" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> <span class="ic-prod-texto">{{ textoDesconocido().texto }} <small>({{ codigoCruzado() || code() }})</small></span></div>
                @if (!sinNombre()) {
                  <button pButton type="button" class="ic-buscar-nombre-btn" (click)="buscarPorNombre()"><span class="p-button-icon p-button-icon-left pi pi-search" aria-hidden="true"></span><span class="p-button-label">Buscar el producto por nombre</span></button>
                  <!-- [ICR.Z1.17] Si de verdad no aparece: se anota POR CODIGO y lo nombra el supervisor (lo que no se anota pasaria a cero). -->
                  <button pButton type="button" [text]="true" size="small" severity="secondary" class="ic-sin-nombre-btn" (click)="anotarSinNombre()"><span class="p-button-label">No aparece: anotar sin nombre</span></button>
                }
              }
            }
            <!--
              ⭐ [ICR.Z1.13] AVISO, NO NEGACION (regla de Edgar): el mapa pone este producto en otro
              anaquel. Dice DONDE, nunca cuanto. Se cuenta igual donde la persona esta parada.
            -->
            @if (avisoDelMapa(); as otros) {
              <div class="ic-mapa" role="status">
                <i class="pi pi-map" aria-hidden="true"></i>
                <span>También está en <b>{{ otros.join(', ') }}</b>. ¿Estás en {{ rackActual()?.code }}?</span>
              </div>
            }
            <!--
              ⭐ [ICR.Z1.15] «ESTA VACIO» = 0 A PROPOSITO, no saltado. Solo sin nada anotado aqui y
              sin producto en pantalla. Un toque para preguntar, uno para confirmar.
            -->
            @if (rackActual(); as r) {
              @if (puedeCerrarVacio()) {
                @if (confirmandoVacio()) {
                  <div class="ic-vacio" role="alertdialog" aria-labelledby="ic-vacio-pregunta">
                    <span id="ic-vacio-pregunta" class="ic-vacio-pregunta">¿{{ r.code }} está vacío? Se guarda como 0 a propósito.</span>
                    <div class="ic-vacio-botones">
                      <button pButton size="small" class="ic-vacio-si" [loading]="cerrandoRack()" (click)="confirmarVacio()"><span class="p-button-label">Sí, está vacío</span></button>
                      <button pButton size="small" severity="secondary" [text]="true" (click)="confirmandoVacio.set(false)"><span class="p-button-label">Volver</span></button>
                    </div>
                  </div>
                } @else {
                  <button pButton size="small" severity="secondary" [outlined]="true" class="ic-vacio-btn" (click)="confirmandoVacio.set(true)"><span class="p-button-icon p-button-icon-left pi pi-inbox" aria-hidden="true"></span><span class="p-button-label">El anaquel {{ r.code }} está vacío</span></button>
                }
              }
            }
          </div>

          <div class="ic-work">
          <!-- Captura -->
          <!-- [ICR.FL.M5] Sin nada que escanear (esperando el corte) la tarjeta quedaba como una caja blanca vacía. -->
          <div class="ic-capture" [class.ic-capture--sin-nada]="sinQueEscanear() && !resolved()">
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
            <!--
              (auditoria visual pm-05) CON EL PRODUCTO RECONOCIDO el escaneo se PLIEGA a una linea
              («Ferrero Rocher 24P · Cambiar»): con el teclado abierto (390 x 490) la cantidad, la unidad
              y «Anotar» tienen que caber sin desplazarse. El campo sigue en el DOM (oculto): el lector
              y el foco no dependen de que se vea.
            -->
            <label class="ic-label" for="ic-code" [class.ic-plegado]="!!resolved() || sinNombre() || sinQueEscanear()">Escanea un producto</label>
            <div class="ic-code-row" [class.ic-plegado]="!!resolved() || sinQueEscanear()">
              <input
                #codeInput
                id="ic-code"
                pInputText
                type="text"
                [attr.inputmode]="tecladoNumerico() ? 'numeric' : tecladoEnCodigo() ? 'text' : 'none'"
                (pointerdown)="tecladoEnCodigo.set(true)"
                autocomplete="off"
                autocorrect="off"
                autocapitalize="none"
                spellcheck="false"
                enterkeyhint="send"
                [(ngModel)]="code"
                (input)="skuTecleado.cambio(codeInput.value, tecladoNumerico())"
                (keydown.enter)="onCodeEnter()"
                [placeholder]="tecladoNumerico() ? 'SKU' : 'Nombre o código'"
                class="ic-input ic-input-code"
              />
              <!--
                [ICR.Z1.3] Criterio (4): con lector el teclado en pantalla NO se abre sobre el escaneo
                (inputmode none: el lector teclea igual). «Teclear» lo abre para buscar a mano.
              -->
              <!-- [ICR.Z1.18] La lupa «Buscar» abre la hoja de busqueda (agente T) con lo tecleado; ya no se teclea a ciegas en el campo del lector. -->
              <!-- [ICR.PB.4e] El teclado numérico del teléfono, para teclear el SKU. [ICR.8E.18] También en la tienda, y al quinto número entra solo. -->
                <button pButton type="button" [severity]="tecladoNumerico() ? 'primary' : 'secondary'" [outlined]="!tecladoNumerico()" class="ic-teclado-btn"
                        (click)="abrirTecladoNumerico()" [attr.aria-pressed]="tecladoNumerico()" aria-label="Teclear el SKU con números"><span class="p-button-icon p-button-icon-left pi pi-hashtag" aria-hidden="true"></span><span class="p-button-label">SKU</span></button>
              <button pButton type="button" severity="secondary" [outlined]="true" class="ic-teclado-btn ic-buscar-btn"
                      (click)="abrirBuscador(code())" aria-label="Buscar un producto por nombre"><span class="p-button-icon p-button-icon-left pi pi-search" aria-hidden="true"></span><span class="p-button-label">Buscar</span></button>
              @if (scanSupported()) {
                <button pButton type="button" severity="secondary" [outlined]="true" class="ic-scan-btn" aria-label="Escanear con la cámara" pTooltip="Escanear con la cámara" (click)="startScan()"><span class="p-button-icon p-button-icon-left pi pi-camera" aria-hidden="true"></span></button>
              }
            </div>

            <!-- Overlay de cámara — pantalla completa solo mientras escaneás. -->
            @if (scanning()) {
              <div class="ic-scan-overlay" role="dialog" aria-label="Escanear código de barras" (keydown.escape)="cerrarCamara()">
                <video #scanVideo class="ic-scan-video" playsinline muted></video>
                <div class="ic-scan-mask">
                  <div class="ic-scan-frame"></div>
                  <p class="ic-scan-hint">Apunta al código de barras</p>
                </div>
                <button #scanCancel pButton class="ic-scan-cancel" (click)="cerrarCamara()"><span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span><span class="p-button-label">Cancelar</span></button>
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
            <!-- (auditoria visual pm-04/05) La cantidad y «Anotar» sólo con un producto que anotar; nunca un 0 de antemano. -->
            @if (puedeAnotar()) {
            @if (sinNombre() && !(notFound() && offline.online())) {<p class="ic-sin-nombre-unidad">Sin nombre: cuenta en <b>piezas</b>.</p>}
            <!--
              ⭐⭐ [ICR.R2b] LA CANTIDAD SE CAPTURA EN LA PIEZA DE TODO EL INVENTARIO (app-cantidad-contada, ley 9,
              [MET.PRECEDENTE.4]): el mismo campo, los mismos botones de unidad y la misma cuenta que Recontar.
              Lo que era de aqui y se conserva, ahora dentro de la pieza:
              - [ICR.M59] Medio kilo se teclea: decimales (hasta tres, lo que guarda el servidor) solo en kilos.
              - [ICR.Z1.3] Sin tope en el campo: un codigo de barras en la cantidad no se recorta a 1,000,000; lo
                detecta onQtyKey (la pieza le pasa cada tecla) y submit.
              - F8/F9: al enfocar se selecciona lo escrito, y no hay flechas que cambien el numero.
              - D21: los botones de menos y mas.
              - [ICR.M46]/[ICR.Z1.3] La unidad en BOTONES siempre (83 % de los productos declaran una sola), con las
                usadas antes con este producto primero; «Otra» abre el selector completo.
              - [ICR.M6]/D22 La cuenta antes de aceptar: «3 cajas × 24 = 72 piezas» y la pregunta para cotejar la caja.
              - [ICR.Z1.21] Con el teclado de la app, el del telefono no se abre.
            -->
            <div class="ic-cantidad-fila">
              <app-cantidad-contada
                #qtyInput
                idDelCampo="ic-qty"
                etiqueta="¿Cuántas hay?"
                [unidades]="unidadesDeLaPieza()"
                [usadas]="unidadesUsadas()"
                [conOtra]="!!resolved()"
                [conBotones]="true"
                [avisaNoValido]="true"
                [admiteDecimales]="admiteDecimalesAhora()"
                [tecladoDelSistema]="!tecladoApp()"
                [cuentaAparte]="cuentaMixta()?.texto ?? null"
                [cuentaVisible]="false"
                [nombreCompleto]="true"
                [cantidad]="textoCantidad()"
                (cantidadChange)="cambiarCantidad($event)"
                [unidad]="unidad()"
                [marcarBoton]="!otraUnidadAbierta()"
                (unidadTocada)="tocarUnidad($event)"
                (tecla)="onQtyKey($event)"
                [conNoHay]="!!resolved() && !sinNombre()"
                [noHayDeshabilitado]="submitting() || !!corrigiendo() || partesAnteriores().length > 0"
                (noHay)="anotarNoHay()"
              >
                @if (resolved()) {
                  <button ccOtra type="button" class="ic-unidad-btn ic-unidad-btn--otra" [class.ic-unidad-btn--on]="otraUnidadAbierta()" [class.ic-unidad-btn--chica]="botonesUnidad().botones.length >= 3"
                          [attr.aria-pressed]="otraUnidadAbierta()" aria-label="Otra unidad" (click)="abrirOtraUnidad()"><i class="pi pi-ellipsis-h" aria-hidden="true"></i> Otra</button>
                }
                @if (resolved()) {
                  @if (otraUnidadAbierta()) {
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
                      ⛔⛔ [ICR.M55] AQUI YA NO SE PIDE EL FACTOR. Edgar, 2026-12-01: «si es caja se declara en caja, si es
                      pieza se declara pieza». Se captura «10 CJA» y asi se guarda; la equivalencia la pone despues el
                      supervisor, y hasta entonces el folio no se puede reconciliar (bloqueo sin_equivalencia).
                      [ICR.R1.1] La otra unidad se ELIGE, no se teclea: los botones son las unidades de la sucursal que este
                      producto no trae. Sin catalogo se deja escribir y el servidor revisa contra la escalera de Kepler.
                    -->
                    <div class="ic-otra-unidad">
                      @if (otrasDeLaSucursal().length) {
                        <div class="ic-unidades" role="group" aria-label="¿En qué otra unidad contaste?">
                          @for (o of otrasDeLaSucursal(); track o) {
                            <button type="button" class="ic-unidad-btn" [class.ic-unidad-btn--on]="otraUnidad() === o"
                                    [attr.aria-pressed]="otraUnidad() === o" (click)="otraUnidad.set(o)">{{ nombreDeUnidad(o, 2) }}</button>
                          }
                        </div>
                      } @else {
                        <input pInputText class="ic-input ic-otra-nombre" [(ngModel)]="otraUnidad"
                               autocapitalize="characters" autocorrect="off"
                               spellcheck="false" aria-label="Nombre de la unidad" />
                      }
                      @if (otraUnidad()) {
                        <span class="ic-otra-ayuda">Cuenta en {{ nombreDeUnidad(otraUnidad(), 2) }} y teclea cuántas hay. No necesitas saber cuántas piezas trae.</span>
                      }
                    </div>
                  }
                  <!--
                    ⛔⛔ [ICR.T0] EL ROTULO SOLO CUANDO ES VERDAD: «sin unidad» (de verdad no trae), «unidad sin
                    confirmar» (sin red no se sabe, [ICR.M33]) y «falta equivalencia» ([ICR.M55]). La regla de cada uno vive
                    en conteo-rotulo-de-unidad.ts, con su prueba.
                  -->
                  @for (r of rotulosDeUnidad(); track r.clave) {
                    <span class="ic-unidad-chip ic-unidad-falta" [attr.aria-label]="r.aria">
                      @if (r.clave !== 'falta-equivalencia') {<i class="pi pi-exclamation-triangle" aria-hidden="true"></i>} {{ r.texto }}
                    </span>
                  }
                }
              </app-cantidad-contada>
            </div>
            <!--
              ⛔⛔ [ICR.M33] SIN CONEXION este letrero mentia en el 100% de los escaneos: el catalogo descargado no guarda
              las unidades. Lo que no se pudo medir se DECLARA (regla 11): sin red decimos que no podemos confirmarla, no
              que no existe. ⛔ [ICR.T0] Decide DE DONDE SALIO el producto, no si hay señal ahora.
            -->
            @if (resolved() && !unidad()) {
              @if (!unidadConfirmada()) {
                <p class="ic-unidad-aviso">Sin señal no sé en qué viene este producto: cuenta como venga y elige la unidad.</p>
              } @else {
                <p class="ic-unidad-aviso">Este producto no tiene unidad en el catálogo. Cuenta como venga y avisa al supervisor.</p>
              }
            }

            <!--
              [ICR.M6] El botón dice lo que va a ESCRIBIR, no lo que hace. Lo último que toca
              el pulgar es la cifra que queda en el folio, en la unidad del teórico.
              ⛔ PrimeNG 22: la directiva pButton ignora el atributo label — el texto va en el span, como el resto
              de los botones de esta pantalla.
            -->
            <!--
              ⭐ [ICR.Z1.21] TECLADO DE LA APP. Edgar, prueba de campo 2-dic: «con el lector integrado Eyoyo no
              permite abrir el teclado». El lector es un TECLADO FÍSICO para Android, y Android esconde el de la
              pantalla. Este teclado no depende del sistema: 1-9, 0, Borrar (y el punto sólo en kilos).
            -->
            @if (tecladoApp() && resolved()) {
              <div class="ic-teclado" role="group" aria-label="Teclado para escribir la cantidad">
                @for (t of teclasDelTeclado(); track $index) {
                  @if (t) {
                    <button type="button" class="ic-tecla" [class.ic-tecla--borrar]="t === 'borrar'" (click)="tecla(t)" [attr.aria-label]="t === 'borrar' ? 'Borrar el último número' : t === '.' ? 'Punto decimal' : t">
                      @if (t === 'borrar') { <i class="pi pi-delete-left" aria-hidden="true"></i> } @else { {{ t }} }
                    </button>
                  } @else { <span aria-hidden="true"></span> }
                }
              </div>
            }
            <!-- ⛔ [ICR.13+13.O5] (T2) La base del telefono no guardo la captura: se dice, y «Anotar» queda listo para otro intento. -->
            @if (noSeGuardo()) {
              <p class="ic-no-guardado" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> <span>No se guardó. Toca «Anotar» otra vez; si vuelve a salir, avisa a tu supervisor.</span></p>
            }
            <button pButton class="ic-submit" [loading]="submitting()" [disabled]="!codigoParaAnotar() || (!partesAnteriores().length && (qty() === null || qty() === undefined || (qty() === 0 && !corrigiendo())))" (click)="submit()"><span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">@if (qty() === 0 && !corrigiendo() && !partesAnteriores().length) { Anotar } @else if (partesConLaActual().length > 1) { Anotar {{ textoDePartes(partesConLaActual()) }} } @else if (conversion(); as c) { Anotar {{ c.cantidad | number: '1.0-3' }} {{ palabraDeUnidad(c.unidad, c.cantidad) }} = {{ c.total | number: '1.0-3' }} {{ palabraDeUnidad(c.nativa, c.total) }} } @else { Anotar@if (qty() !== null && qty() !== undefined) { {{ qty() }} {{ palabraDeUnidad(unidadEnviada(), qty()) }}} }</span></button>
            <!--
              [ICR.Z1.4] CAPTURA MIXTA: «3 cajas + 2 paquetes + 7 piezas» en UNA anotacion. Lo ya puesto se lee en
              la cuenta de arriba. Las acciones van DEBAJO de «Anotar» (auditoria visual, ronda 4: arriba lo
              empujaban 32 px bajo el teclado).
            -->
            @if (resolved() && !corrigiendo()) {
              <div class="ic-mixta-acciones">
                <!-- [ICR.Z1.17] «¿No es este producto?» vive en la tarjeta verde desde [ICR.FL.C7]. -->
                <!-- [ICR.Z1.21] Se recuerda en este teléfono: con lector, se activa una vez y ya. -->
                <button pButton type="button" [text]="true" size="small" severity="secondary" class="ic-teclado-toggle" (click)="alternarTecladoApp()"><span class="p-button-icon p-button-icon-left pi pi-th-large" aria-hidden="true"></span><span class="p-button-label">{{ tecladoApp() ? 'Usar el teclado del teléfono' : '¿No sale el teclado? Usa el de la app' }}</span></button>
                @if ((qty() ?? 0) > 0 && !unidadOtra()) {
                  <button pButton type="button" [text]="true" size="small" severity="secondary" class="ic-mixta-agregar" (click)="agregarOtraUnidad()"><span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span><span class="p-button-label">Agregar otra unidad</span></button>
                }
                @if (partesAnteriores().length) {
                  <button pButton type="button" [text]="true" size="small" severity="secondary" class="ic-mixta-quitar" (click)="quitarUltimaParte()"><span class="p-button-label">Quitar {{ textoDePartes(partesAnteriores().slice(-1)) }}</span></button>
                }
              </div>
            }
            }
            <!--
              ⛔ [ICR.T0] Sin la fase del folio (sin rack y sin lectura fresca del avance) la
              captura SE GUARDA igual, con sus datos congelados, y espera en la cola: sube sola en
              cuanto se lea la fase. No bloquea: la persona sigue escaneando. «Recargar» es para
              no esperar los 15 s del temporizador.
            -->
            <!--
              ⛔ [ICR.Z1.14] EL CANDADO DE DOBLE TOQUE. Medido en prod: de 48 recapturas del mismo
              producto en el mismo anaquel, 21 traian la MISMA cantidad (casi todas a menos de 30 s).
              Sumar a ciegas las volveria conteo de mas: se pregunta.
            -->
            <!--
              [ICR.Z1.3] Auditoria de diseno: la pregunta es un dialog MODAL arriba (pagina inerte), con
              su propia senal; un escaneo mientras esta abierta NO la contesta: suena error y lo dice.
            -->
            <dialog #dobleDialog class="ic-doble-dlg" aria-labelledby="ic-doble-pregunta" (cancel)="$event.preventDefault()">
              @if (preguntaDobleToque(); as q) {
                <p id="ic-doble-pregunta" class="ic-doble-pregunta">¿Otra vez {{ q.cantidad }} {{ palabraDeUnidad(q.previa.unit, q.cantidad) }}@if (q.previa.nombre) { de {{ q.previa.nombre }}}?</p>
                <p class="ic-doble-meta">Ya anotaste {{ q.cantidad }} {{ palabraDeUnidad(q.previa.unit, q.cantidad) }} aquí hace {{ q.segundos }} s</p>
                @if (dobleEscaneoNo()) {
                  <p class="ic-doble-no" role="alert">Primero contesta: ¿sumar o era el mismo?</p>
                }
                <div class="ic-doble-botones">
                  <!-- (auditoria visual pm-09) Los dos con el MISMO peso: lo mas probable, medido, es un doble toque. -->
                  <button pButton severity="secondary" [outlined]="true" (click)="sumarDobleToque()"><span class="p-button-label">Sumar</span></button>
                  <button pButton severity="secondary" [outlined]="true" (click)="eraElMismo()"><span class="p-button-label">Era el mismo</span></button>
                </div>
                <input #dobleEscaneo class="ic-escaneo-oculto" type="text" inputmode="none" autocomplete="off" aria-label="Lector (contesta primero la pregunta)"
                       [(ngModel)]="escaneoEnDoble" (keydown.enter)="alEscanearEnDoble()" />
              } @else if (preguntaUnidad(); as u) {
                <!-- [ICR.R2d] D18: el mismo producto, en este nivel, ya va en otra unidad. Un toque, sin explicacion. -->
                <p id="ic-doble-pregunta" class="ic-doble-pregunta">¿{{ u.cantidad }} {{ nombreDeUnidad(u.unidad, u.cantidad) }}?</p>
                <p class="ic-doble-meta">Aquí ya anotaste {{ u.previa.cantidad }} {{ nombreDeUnidad(u.previa.unit, u.previa.cantidad) }}</p>
                @if (dobleEscaneoNo()) {
                  <p class="ic-doble-no" role="alert">Primero contesta: ¿en qué unidad?</p>
                }
                <div class="ic-doble-botones">
                  <button pButton severity="secondary" [outlined]="true" (click)="anotarEnLaNueva()"><span class="p-button-label">Sí, {{ u.cantidad }} {{ nombreDeUnidad(u.unidad, u.cantidad) }}</span></button>
                  <button pButton severity="secondary" [outlined]="true" (click)="anotarEnLaDeAntes()"><span class="p-button-label">No, {{ u.cantidad }} {{ nombreDeUnidad(u.previa.unit, u.cantidad) }}</span></button>
                </div>
                <input #dobleEscaneo class="ic-escaneo-oculto" type="text" inputmode="none" autocomplete="off" aria-label="Lector (contesta primero la pregunta)"
                       [(ngModel)]="escaneoEnDoble" (keydown.enter)="alEscanearEnDoble()" />
              }
            </dialog>
            @if (corrigiendo(); as c) {
              <p class="ic-corrigiendo" role="status">
                <i class="pi pi-pencil" aria-hidden="true"></i>
                <span>Corrigiendo: reemplaza a {{ c.total }}</span>
                <button pButton [text]="true" size="small" severity="secondary" (click)="corrigiendo.set(null)"><span class="p-button-label">Cancelar</span></button>
              </p>
            }
            <!--
              ⭐ [ICR.Z1.14] LO QUE LLEVAS, con «Deshacer» de la ultima. Es TU numero (no rompe la
              ceguera) y sale del mismo pliegue que el servidor: lo que se ve es lo que quedo.
            -->
            <!-- (auditoria visual, 6) Sin la fila «Llevas 9 PZA de … · Deshacer»: repetia la tarjeta «Anotado» (que ya dice lo que llevas y tiene Deshacer) y usaba siglas. -->
            @if (offline.esperandoFase() > 0) {
              <p class="ic-avance-fallo" role="status">
                <i class="pi pi-clock" aria-hidden="true"></i>
                <span>@for (a of avisosDeFase(); track a.id) {<b>{{ a.n }}</b> de {{ a.folio || 'otro folio' }}@if (!$last) {, }} esperan saber en qué conteo van: suben solas en cuanto se sepa.</span>
                <button pButton [text]="true" size="small" severity="secondary" class="ic-avance-reintentar" (click)="reintentarAvance()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Recargar</span></button>
              </p>
            }
          </div>

          <div class="ic-avance" [class.ic-plegado]="!!resolved()">
            <p class="ic-avance-meta">
              <!-- [ICR.Z1.3] Auditoria del PM: abajo, junto a lo anotado; la vuelta ya la dice el ancla. -->
              <!-- [EA.1.5] (EA-C4) De lo anotado en este teléfono: el «mine» del servidor era donde fuiste el último en capturar, y bajaba. -->
              <!-- [ICR.FL.D2] Sólo con capturas por subir: con todo arriba repetía el conteo del encabezado de la lista. -->
              @if (porSubir() > 0) {<span>{{ textoLlevas() }}</span>}
            </p>
          </div>

          <!-- Feed de últimos conteos -->
          <!--
            ⭐⭐ [ICR.Z1.14] UN renglon por producto y anaquel, con lo que llevas y sus partes.
            [ICR.M37] Corregir (reemplaza) y Deshacer (la ultima). Lo deshecho se TACHA, no se pinta 0:
            borrar no es contar cero.
          -->
          <!--
            ⛔⛔ [EA.1.7] (Edgar, 2026-12-07) TODO lo anotado en ESTE anaquel, partido por nivel y dicho: antes salía
            de una lista del folio cortada en 15, se filtraba al anaquel y se pintaban los últimos 5, sumando los
            niveles sin decirlo. El nivel donde estás va abierto; los demás, plegados con su cuenta.
          -->
          @if (historial().renglones) {
            <div class="ic-feed">
              <h3>{{ tituloHistorial() }}</h3>
              <!-- [ICR.13+13.E11] Sin anaquel, «Lo anotado en este folio» agrupa por anaquel y nivel («TE04 · nivel 3»): nunca «Nivel ?». La llave es la del grupo: dos anaqueles pueden tener lo suyo «sin nivel». -->
              @for (g of historial().niveles; track g.clave) {
                @if (g.actual) {
                  <!-- [ICR.FL.D2] Con un solo nivel, su cuenta es la del título: no se dice dos veces. -->
                  <p class="ic-feed-nivel ic-feed-nivel-actual">{{ historial().niveles.length === 1 ? g.rotulo + ' · aquí estás' : rotuloDelGrupo(g) }}</p>
                } @else if (!g.sinEncabezado) {
                  <button type="button" class="ic-feed-nivel" [attr.aria-expanded]="g.actual || nivelAbierto(g)"
                          (click)="alternarNivel(g.clave)">
                    <span>{{ rotuloDelGrupo(g) }}</span>
                    <span class="ic-feed-nivel-ver">{{ nivelAbierto(g) ? 'Ocultar' : 'Ver' }}</span>
                  </button>
                }
                @if (g.actual || nivelAbierto(g)) {
              @for (e of g.renglones; track e.base.scan_uuid) {
                <!-- [ICR.FL.D1] La recién anotada se deshace en su tarjeta: aquí se marca, sin un segundo «Deshacer» de la misma captura. -->
                <div class="ic-feed-row" [class.ic-feed-borrada]="e.total === null" [class.ic-feed-recien]="esLaRecien(e)">
                  <!-- [ICR.13+13.E4] El producto por su nombre y su SKU; el código, sólo si no hay más, y dicho «Código». -->
                  <!-- [ICR.UI.F1] Dos renglones en rejilla: arriba el nombre y la cantidad, alineados a su línea base; abajo el SKU
                       y la acción. El nombre gana el ancho que antes se comían la cifra monoespaciada y el botón a su lado. -->
                  <span class="ic-feed-name">{{ e.producto.principal }}</span>
                  @if (e.total !== null) {
                    @if (e.noHay) {
                      <span class="ic-feed-qty ic-feed-nohay">No hay</span>
                    } @else if (e.mezcla) {
                      <span class="ic-feed-qty">{{ partesTexto(e) }}</span>
                    } @else {
                      <span class="ic-feed-qty">{{ e.total | number: '1.0-3' }} {{ palabraDeUnidad(e.unidad, e.total) }}</span>
                    }
                  } @else {
                    <span class="ic-feed-borrada-txt">deshecho</span>
                  }
                  <span class="ic-feed-det">
                    @if (e.producto.detalle) {<span class="ic-feed-sku">{{ e.producto.detalle }}</span>}
                    @if (e.total !== null && !e.noHay && !e.mezcla && e.partes.length > 1) { <span class="ic-feed-editada">{{ partesTexto(e) }}</span> }
                    @if (e.total !== null && e.corregida) { <span class="ic-feed-editada">corregido {{ hora(e.ts) }}</span> }
                  </span>
                  @if (e.total !== null) {
                    <span class="ic-feed-acciones">
                    <!-- ⛔ [ICR.13+13.O5] (D3) En un 13+13 la captura solo SUMA. [EA.1.7] Y un producto repartido en dos niveles no se corrige desde uno: «Corregir» reemplaza el anaquel entero. Ahi se deshace y se anota otra vez. -->
                    @if (!esTrece() && !e.enOtrosNiveles) {
                    <button pButton [text]="true" size="small" severity="secondary" class="ic-feed-accion"
                            [attr.aria-label]="'Corregir ' + e.producto.principal"
                            (click)="corregirDelFeed(e)"><span class="p-button-label">Corregir</span></button>
                    }
                    @if (esLaRecien(e)) {
                    <span class="ic-feed-recien-txt">Recién anotado</span>
                    } @else {
                    <button pButton [text]="true" size="small" severity="danger" class="ic-feed-accion"
                            [disabled]="!!deshaciendo()"
                            [attr.aria-label]="'Deshacer la última captura de ' + e.producto.principal"
                            (click)="deshacerUltima(e)"><span class="p-button-label">Deshacer</span></button>
                    }
                    </span>
                  }
                </div>
              }
                }
              }
            </div>
          }
          </div>
          <!--
            [ICR.Z1.3] Auditoria de diseno: salir del conteo es lo unico irreversible de la pantalla. Va
            FUERA de la barra, con texto visible, sin verde y con confirmacion.
          -->
          <div class="ic-salir">
            @if (confirmandoSalida()) {
              <div class="ic-vacio" role="alertdialog" aria-labelledby="ic-salir-pregunta">
                <span id="ic-salir-pregunta" class="ic-vacio-pregunta">¿Ya terminaste por hoy? Lo que no subió se sigue subiendo.</span>
                <div class="ic-vacio-botones">
                  <button pButton severity="secondary" [loading]="finishing()" (click)="confirmandoSalida.set(false); finishCount()"><span class="p-button-label">Sí, salir</span></button>
                  <button pButton severity="secondary" [text]="true" (click)="confirmandoSalida.set(false)"><span class="p-button-label">Volver</span></button>
                </div>
              </div>
            } @else {
              <button pButton severity="secondary" [outlined]="true" class="ic-salir-btn" (click)="confirmandoSalida.set(true)"><span class="p-button-icon p-button-icon-left pi pi-sign-out" aria-hidden="true"></span><span class="p-button-label">Salir del conteo</span></button>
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
    /* [ICR.Z1.3] Contrato §1: tableta = la MISMA columna centrada de 560px; sólo en HORIZONTAL lo
       secundario (lo anotado) se va al costado. En vertical, aunque mida 1024px, una columna. */
    @media (min-width: 56.25rem) and (orientation: landscape) {
      .ic-page.is-counting { max-width: 1120px; }
      .ic-page.is-counting .ic-work { display: grid; grid-template-columns: minmax(0, 560px) 1fr; gap: 1.5rem; align-items: start; }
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
    .ic-start-btn { padding: .9rem 2rem; font-size: 1.05rem; min-height: 48px; }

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
    .ic-barra { position: sticky; top: 0; z-index: 5; margin-bottom: .75rem; padding: .4rem .45rem .5rem; border-radius: var(--r-md, 12px); background: var(--card-bg, #fff); border: 1px solid var(--border-color); } /* [ICR.FL.D10] neutro: el color de acción es del botón principal */
    /*
      ⛔ Una barra pegada TAPA lo que el navegador desplaza debajo de ella, y el desplazamiento
      lo hace solo al enfocar un campo con el teclado abierto. Medido el 2026-11-28: sin esto,
      al tocar «Cantidad física» el nombre del producto y la unidad quedaban DETRÁS de la barra
      — el rect decía «dentro del viewport» y la captura mostraba que no se veían.
      scroll-margin-top le dice al navegador donde empieza de verdad el contenido.
      ⛔ SIN ACENTOS GRAVES en este bloque: es un template literal de JS y uno solo lo CIERRA.
      Ya paso tres veces (TS1010 «Failed to resolve styles at position 1 to a string»).
    */
    /* [ICR.R2b] El campo vive en app-cantidad-contada: el margen le llega por --cc-margen-arriba (se hereda). */
    .ic-capture { --cc-margen-arriba: calc(var(--ic-pegado, 10rem) + 5.5rem); }
    .ic-capture, .ic-capture input, .ic-submit {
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
    .ic-rack-listo { flex: none; min-height: 48px; margin-top: var(--sp-2, .5rem); }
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
    /*
      [ICR.13+13.FLUIDO] Sin anaquel en un 13+13: la linea (neutra: no es un error) y el boton principal a todo el
      ancho, a 48px. Ocupa el lugar del anaquel en la zona pegada: el cambio se lee donde se leia el anaquel.
    */
    .ic-a-recontar { flex: 1 1 100%; min-width: 0; display: flex; flex-direction: column; align-items: stretch; gap: var(--sp-2, .5rem); }
    .ic-a-recontar-aviso { font-size: var(--fs-sm); font-weight: 600; color: var(--text-main, #09090B); display: flex; align-items: center; gap: .35rem; }
    .ic-a-recontar-btn { min-height: 48px; justify-content: center; }
    /* El avance, FUERA de lo pegado: se mira al levantar la vista, no mientras se teclea. */
    .ic-avance { margin: 0 .1rem .6rem; }
    .ic-avance-barra { height: 3px; border-radius: 999px; background: color-mix(in srgb, var(--text-main, #09090B) 12%, transparent); overflow: hidden; }
    .ic-avance-fill { height: 100%; background: var(--action, #f05a28); border-radius: inherit; transition: width .3s var(--ease-out, ease); }
    /* «Llevas N» primero: es lo de la persona. El folio entero es del supervisor. */
    .ic-avance-meta { display: flex; gap: .4rem; margin: .3rem 0 0; font-size: var(--fs-xs); color: var(--text-muted, #52525B); }
    .ic-avance-meta b { font-family: var(--font-mono, monospace); font-variant-numeric: tabular-nums; color: var(--text-main, #09090B); font-weight: 700; }
    /* [ICR.T0] El avance que no se pudo leer se DICE, en el mismo renglon y con su reintento. */
    .ic-avance-fallo { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem; margin: .3rem 0 0; font-size: var(--fs-xs); color: var(--warn-soft-fg); }
    .ic-avance-reintentar { min-height: 44px; }
    @media (prefers-reduced-motion: reduce) { .ic-avance-fill { transition: none; } }

    /* Banner de red (offline-first): conteos a salvo en la cola; cero pérdida. */
    .ic-net.ic-en-servidor { display: block; background: var(--overlay-hover); color: var(--text-main); }
    .ic-en-servidor summary { min-height: 44px; display: flex; align-items: center; flex-wrap: wrap; gap: .3rem; cursor: pointer; }
    .ic-net { display: flex; align-items: center; gap: .4rem; padding: .5rem .8rem; margin-bottom: 1rem; border-radius: var(--r-md, 12px); font-size: .8rem; font-weight: 600; background: var(--warn-soft-bg, #fef3c7); color: var(--warn-soft-fg, #92400e); flex-wrap: wrap; }
    /* [ICR.M40] Reintentar la descarga: 44px, se aprieta de pie. */
    .ic-cat-reintentar { min-height: 44px; flex: none; margin-left: auto; }
    /* [ICR.R5c] «Contar con señal»: la salida secundaria cuando el catálogo no bajó; también del alto de un dedo. */
    .ic-cat-con-senal { min-height: 44px; flex: none; }
    .ic-start .ic-start-espera { margin: .75rem auto 0; font-size: var(--fs-sm); }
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
    .ic-net-retry { margin-left: auto; }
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
    /* [ICR.T0] Buscar el producto de una captura cuyo codigo no caso con ninguno. */
    .ic-ambiguo-busca { display: flex; gap: .4rem; align-items: center; width: 100%; }
    .ic-ambiguo-busca .ic-input { flex: 1; min-width: 0; min-height: 44px; }
    /* [ICR.T0] Reenviar una rechazada (icono, 44 px) o todas (boton con rotulo). */
    .ic-rechazo-uno { min-width: 44px; min-height: 44px; vertical-align: middle; }
    .ic-rechazo-todas { min-height: 44px; }
    .ic-rechazo-ojo { display: block; color: var(--warn-soft-fg); }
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
    :host ::ng-deep .ic-input { font-size: 1.25rem; padding: .8rem .85rem; width: 100%; border-color: var(--fg-2, #52525B); }
    .ic-input-code { font-family: var(--font-mono, monospace); font-variant-numeric: tabular-nums; letter-spacing: .02em; }
    :host ::ng-deep .ic-input:focus-visible { outline: 2px solid var(--action, #f05a28); outline-offset: 1px; }
    .ic-scan-btn { min-width: 56px; min-height: 56px; }
    .ic-scan-btn .p-button-icon { font-size: 1.4rem; }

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
    .ic-scan-cancel { position: absolute; left: 50%; transform: translateX(-50%); bottom: calc(1.5rem + env(safe-area-inset-bottom, 0px)); min-height: 50px; min-width: 170px; background: rgba(255,255,255,.95); color: #09090B; border: none; box-shadow: 0 4px 16px rgba(0,0,0,.4); }
    .ic-scan-cancel:hover { background: #fff; color: #09090B; }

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

    /* Submit — CTA grande, zona del pulgar. */
    .ic-submit { margin-top: 1rem; width: 100%; }
    /* [ICR.Z1.21] Teclado de la app: teclas de 56 px (dedo y guante), números grandes, sin depender de Android. */
    .ic-teclado { display: grid; grid-template-columns: repeat(3, 1fr); gap: .5rem; margin-top: .75rem; }
    .ic-tecla { min-height: 56px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface-card);
      color: var(--fg-1); font-size: 1.5rem; font-weight: 700; font-variant-numeric: tabular-nums; cursor: pointer; touch-action: manipulation; }
    .ic-tecla:active { background: var(--surface-hover-bg); }
    .ic-tecla:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ic-tecla--borrar { font-size: 1.25rem; }
    .ic-submit { padding: .9rem; font-size: 1.05rem; min-height: 48px; }

    /* Feed de últimos conteos */
    /* (auditoria visual, 10) En oracion normal y legible, no en mayusculas chicas. */
    .ic-feed h3 { font-size: var(--fs-body, 1rem); font-weight: var(--fw-bold, 700); color: var(--text-main, #09090B); margin: 0 0 .5rem; }
    /* [ICR.UI.F1] Rejilla de dos columnas: nombre | cantidad, y debajo SKU | acción. Con flex, la cifra y el botón se comían el ancho y el nombre partía en dos. */
    .ic-feed-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: var(--sp-3, .75rem); row-gap: var(--sp-1, .25rem);
      align-items: baseline; padding: var(--sp-3, .75rem) 0; border-bottom: 1px solid var(--border-color, #E4E4E7); }
    .ic-feed-row > .ic-feed-qty, .ic-feed-row > .ic-feed-borrada-txt { justify-self: end; white-space: nowrap; }
    .ic-feed-det { display: flex; flex-wrap: wrap; column-gap: var(--sp-2, .5rem); align-items: baseline; align-self: center; min-width: 0; }
    /* La acción a 44px de alto (se toca de pie), pero sin inflar el renglón: el margen negativo deja el área táctil sobre el aire de la fila. */
    .ic-feed-acciones { justify-self: end; align-self: center; display: flex; gap: var(--sp-1, .25rem); margin: calc(-1 * var(--sp-2, .5rem)) calc(-1 * var(--sp-2, .5rem)) calc(-1 * var(--sp-2, .5rem)) 0; }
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
    /* [EA.1.7] El encabezado de cada nivel: dice cuál es y cuántos productos lleva; los plegados se abren con un toque. */
    .ic-feed-nivel { display: flex; align-items: center; justify-content: space-between; gap: .75rem; width: 100%; min-height: 44px;
      margin: .5rem 0 0; padding: .25rem; border: 0; border-bottom: 1px solid var(--border-color, #E4E4E7); background: none;
      font: inherit; font-size: var(--fs-sm, .875rem); font-weight: 600; color: var(--text-main, #09090B); text-align: left; }
    button.ic-feed-nivel { cursor: pointer; }
    .ic-feed-nivel-ver { color: var(--action, #C2410C); font-weight: 600; flex: none; }
    /* [ICR.M50] La marca de corregido es terciaria: no compite con la cantidad. */
    .ic-feed-editada { font-size: var(--fs-xs); color: var(--text-muted, #52525B); font-variant-numeric: tabular-nums; flex: none; }
    /* [ICR.M49] La lista de candidatos ocupa el ancho y cada boton llega a 44px (Fitts, touch). */
    .ic-elegir { flex-direction: column; align-items: stretch; gap: .35rem; }
    .ic-elegir-cab { font-size: .8rem; font-weight: 600; }
    .ic-elegir-mas { font-size: .75rem; opacity: .85; }
    /* [ICR.13+13.E4] El nombre completo, sin cortar: es lo que la persona reconoce de su historial (regla 6). */
    .ic-feed-name { font-weight: 600; overflow-wrap: anywhere; color: var(--text-main, #09090B); }
    .ic-feed-sku { font-size: var(--fs-xs); color: var(--text-muted, #52525B); font-variant-numeric: tabular-nums; }
    /* [ICR.UI.F1] La cantidad con la letra del texto y cifras tabulares, un punto más grande que el nombre: es el dato que se revisa. */
    .ic-feed-qty { font-size: var(--fs-lg, 1.125rem); font-weight: 700; font-variant-numeric: tabular-nums; color: var(--text-main, #09090B); }
    /* [ICR.R2d] «No hay» es una palabra, no una cifra: con la letra del texto, no la de los números. */
    .ic-feed-qty.ic-feed-nohay { font-family: var(--font-body, system-ui, sans-serif); font-variant-numeric: normal; }

    /*
      [ICR.UI.8] EL ANAQUEL ES EL ANCLA: primario de la pantalla por tamano y peso (Q.5), no por
      color. El codigo a --fs-h2 bold, la zona y la vuelta debajo en --fs-sm. Se come el ancho
      sobrante de la fila; «Termine» y «Terminar» quedan al extremo.
    */
    .ic-anaquel { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; line-height: 1.1; padding: .15rem .35rem; }
    .ic-anaquel-codigo { font-size: var(--fs-h2, 1.5rem); font-weight: var(--fw-bold, 700); letter-spacing: .03em; font-variant-numeric: tabular-nums; color: var(--text-main, #09090B); white-space: nowrap; }
    .ic-anaquel-meta { font-size: var(--fs-sm, .875rem); color: var(--fg-2, #52525B); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    /* [ICR.Z1.3] Auditoria: el anaquel a 30px en su linea, el nivel en la suya (--fs-lg), sin recortar. */
    /* [ICR.FL.D7] El mismo tamaño y el mismo renglón al escanear y al anotar: el salto movía toda la pantalla. */
    .ic-anaquel { flex-flow: row wrap; align-items: baseline; column-gap: var(--sp-2, .5rem); }
    .ic-anaquel-meta, .ic-anaquel-ayuda { flex-basis: 100%; }
    .ic-anaquel-codigo { font-size: var(--fs-h2, 1.5rem); line-height: 1.1; white-space: normal; overflow-wrap: anywhere; }
    .ic-anaquel-nivel { font-size: var(--fs-lg, 1.125rem); font-weight: var(--fw-bold, 700); color: var(--text-main, #09090B); }
    .ic-anaquel-meta { white-space: normal; }
    .ic-cambio-dlg:not([open]) { display: none; }
    .ic-cambio-dlg { width: min(100% - 2rem, 24rem); max-height: calc(100dvh - 2rem); }
    .ic-cambio-dlg::backdrop { background: rgba(0, 0, 0, 0.65); }
    .ic-doble-dlg .ic-doble-meta { font-size: var(--fs-body, 1rem); }
    .ic-escaneo-oculto { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
    .ic-doble-dlg { width: min(100% - 2rem, 24rem); padding: var(--sp-5, 1.25rem); border-radius: var(--r-lg, 16px); border: 2px solid var(--warn-border, #f59e0b); background: var(--card-bg, #fff); color: var(--text-main, #09090B); }
    .ic-doble-dlg::backdrop { background: rgba(0, 0, 0, 0.65); }
    .ic-doble-dlg p { margin: 0 0 var(--sp-2, .5rem); }
    .ic-doble-no { font-size: var(--fs-body, 1rem); font-weight: var(--fw-bold, 700); color: var(--bad-fg, #dc2626); }
    .ic-doble-botones .p-button { flex: 1 1 0; min-height: 48px; justify-content: center; }
    .ic-salir { margin-top: var(--sp-6, 1.5rem); display: flex; justify-content: center; }
    .ic-salir-btn { min-height: 48px; }

    /*
      [ICR.Z1.3] LA TIRA DE NIVELES: secundario de la zona pegada (Q.5), legible en claro y oscuro con
      tokens que se voltean por tema. El estado va en icono + texto accesible, nunca solo en color; el
      nivel actual se marca con borde de accion (2px) y aria-pressed. Objetivos de 48px (una mano).
    */
    .ic-niveles { display: flex; flex-wrap: wrap; gap: var(--sp-2, .5rem); margin-top: var(--sp-2, .5rem); }
    .ic-nivel { min-width: 48px; min-height: 48px; display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-1, .25rem); padding: 0 var(--sp-3, .75rem); border-radius: var(--r-md, 12px); border: 1px solid var(--border-color, #d4d4d8); background: var(--card-bg, #fff); color: var(--text-main, #09090B); font-size: var(--fs-body, 1rem); font-weight: var(--fw-bold, 700); font-variant-numeric: tabular-nums; cursor: pointer; }
    .ic-nivel:focus-visible { outline: 2px solid var(--action, #f05a28); outline-offset: 2px; }
    .ic-nivel--contado { background: var(--ok-soft-bg, #dcfce7); color: var(--ok-soft-fg, #166534); border-color: var(--ok-border, #86efac); }
    .ic-nivel--vacio { background: var(--overlay-selected, rgba(0, 0, 0, .06)); color: var(--fg-2, #52525B); }
    .ic-nivel--actual { border: 2px solid var(--action, #f05a28); }
    .ic-anotado { margin-top: var(--sp-2, .5rem); padding: var(--sp-2, .5rem) var(--sp-3, .75rem); border-radius: var(--r-md, 12px); background: var(--ok-soft-bg, #dcfce7); color: var(--ok-soft-fg, #166534); border: 1px solid var(--ok-border, #86efac); }
    .ic-anotado p { margin: 0; }
    .ic-anotado-titulo { font-size: var(--fs-body, 1rem); font-weight: var(--fw-bold, 700); }
    .ic-anotado-linea { font-size: var(--fs-body, 1rem); }
    .ic-anotado-deshacer { min-height: 48px; padding-left: 0; }
    /* [ICR.FL.C11] El verde lleva su aire: sin él, el texto pegaba al borde y «Recién anotado» se salía 8 px del renglón. */
    .ic-feed-recien { background: var(--ok-soft-bg, #dcfce7); padding-inline: var(--sp-2, .5rem); border-radius: var(--r-sm, 6px); }
    .ic-feed-recien .ic-feed-acciones { margin-right: 0; }
    .ic-feed-recien-txt { font-size: var(--fs-sm, .875rem); font-weight: var(--fw-bold, 700); color: var(--ok-soft-fg, #166534); }
    /* (auditoria visual, 15, pm-08) En oscuro el gris del boton de texto no llegaba a 4.5:1 sobre el verde: usa el texto de la tarjeta (claro #166534 sobre #DCFCE7 = 6.5:1; oscuro #86EFAC sobre el verde al 15 % = 10:1) y se subraya para que se lea como accion. */
    .ic-anotado-deshacer, .ic-anotado-deshacer .p-button-label { color: var(--ok-soft-fg, #166534); text-decoration: underline; }
    .ic-barra-fila { flex-wrap: wrap; }
    .ic-nube { flex: none; display: inline-flex; align-items: center; gap: var(--sp-1, .25rem); font-size: var(--fs-body, 1rem); font-weight: var(--fw-bold, 700); color: var(--fg-2, #52525B); }
    .ic-falta-chip { display: inline-flex; align-items: center; gap: var(--sp-2, .5rem); min-height: 48px; margin-bottom: var(--sp-2, .5rem); padding: 0 var(--sp-4, 1rem); border-radius: var(--r-pill, 999px); border: 1px solid var(--warn-border, #f59e0b); background: var(--warn-soft-bg, #fef3c7); color: var(--warn-soft-fg, #92400e); font-size: var(--fs-body, 1rem); font-weight: var(--fw-bold, 700); cursor: pointer; }
    .ic-falta-chip:focus-visible { outline: 2px solid var(--action, #f05a28); outline-offset: 2px; }
    .ic-prod-presentacion { display: block; font-size: var(--fs-body, 1rem); font-weight: var(--fw-bold, 700); color: var(--text-main, #09090B); }
    .ic-unidades { display: flex; flex-wrap: wrap; gap: var(--sp-2, .5rem); }

    /*
      (auditoria visual del PM, pm-05) CON EL TECLADO ABIERTO (390 x 490) TIENE QUE CABER: el escaneo
      plegado a una linea, la cantidad a todo lo ancho, la unidad en UNA fila debajo y «Anotar». Antes
      la cantidad y la unidad iban lado a lado y la unidad (3 botones apilados) estiraba el campo a
      160px: «Anotar» y las unidades quedaban debajo del teclado.
    */
    .ic-code-row.ic-plegado, .ic-label.ic-plegado { display: none; }
    .ic-capture--sin-nada { padding: 0; border: 0; background: none; margin-bottom: 0; }
    /* Ronda 2 (pm-41/42): el producto en UNA linea y el ancla en UNA linea mientras se anota. */
    .ic-prod-linea { padding: .25rem .25rem .25rem .6rem; min-height: 44px; margin-top: .35rem; }
    .ic-prod-linea i { font-size: 1.1rem; }
    /* Ronda 3: el NOMBRE corta con «…»; la PRESENTACION («Caja de 24 piezas») se ve SIEMPRE completa, en su renglon. */
    .ic-prod-linea-texto { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; line-height: 1.2; font-size: var(--fs-body, 1rem); }
    /* [ICR.FL.C2] El nombre completo, sin cortar (los renglones que necesite); el SKU y la marca debajo, en su tono. */
    .ic-prod-linea .ic-prod-name { font-weight: var(--fw-bold, 700); overflow-wrap: anywhere; }
    .ic-prod-ficha { display: block; font-size: var(--fs-sm, .875rem); font-family: var(--font-mono, monospace); font-variant-numeric: tabular-nums; color: var(--ok-soft-fg, #166534); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ic-prod-no { margin-left: var(--sp-1, .25rem); min-height: 32px; padding: 0 var(--sp-3, .75rem); border: 1px solid var(--ok-soft-fg, #166534); border-radius: var(--r-pill, 999px); background: transparent; color: var(--ok-soft-fg, #166534); font: inherit; font-weight: var(--fw-bold, 700); cursor: pointer; }
    .ic-prod-no:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    @media (pointer: coarse) { .ic-prod-no { min-height: 44px; } }
    .ic-avance.ic-plegado { display: none; }
    .ic-prod-linea .ic-prod-presentacion { display: block; font-size: var(--fs-sm, .875rem); font-weight: var(--fw-medium, 500); white-space: normal; }
    .ic-prod-linea .ic-prod-presentacion:has(.ic-prod-no) { display: flex; align-items: center; } /* [ICR.FL.C13] «No» junto a su pregunta: con «El paquete trae…» caía solo al renglón de abajo */
    .ic-prod-presentacion .ic-prod-no { flex: none; }
    /* (auditoria visual, ronda 4) Con producto en curso, menos aire entre el ancla y la captura. */
    .ic-barra:has(.ic-prod-linea) { margin-bottom: var(--sp-1, .25rem); }
    /* [ICR.FL.E3] Con el teclado abierto (unos 400 px en la PDA), menos aire arriba de la cantidad: «Anotar» se cortaba 11 px. */
    @media (max-height: 30rem) { .ic-capture { padding-top: var(--sp-2, .5rem); gap: var(--sp-1, .25rem); } }
    /*
      [ICR.8E.18] CON EL TECLADO ABIERTO «ANOTAR» SE VE SIEMPRE. Medido el 2026-12-28 a 393 x 407: con un nombre de tres
      renglones «Anotar» terminaba 4 px abajo de lo visible, y a 360 x 380 se veía la mitad. El nombre usa todo el ancho,
      «¿No es este?» baja junto al SKU, y si aun así no cabe «Anotar» se queda pegado abajo (dice la cantidad y la unidad).
    */
    @media (max-height: 30rem) {
      .ic-barra:has(.ic-prod-linea) + .ic-work { margin-top: calc(-1 * var(--sp-3, .75rem)); }
      .ic-prod-linea { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 var(--sp-2, .5rem); }
      .ic-prod-linea > i { display: none; }
      .ic-prod-linea-texto { display: contents; }
      .ic-prod-linea .ic-prod-name { grid-column: 1 / -1; line-height: 1.2; }
      .ic-prod-linea .ic-prod-ficha, .ic-prod-linea .ic-prod-presentacion { grid-column: 1; line-height: 1.2; }
      .ic-prod-linea .ic-codigo-cambiar { grid-column: 2; grid-row: 2 / span 2; }
      .ic-submit:not(:disabled) { position: sticky; bottom: var(--sp-2, .5rem); z-index: 2; }
      .ic-buscar-btn .p-button-label { display: none; }
    }
    /* [ICR.8E.18] Sin el teclado, el campo va a todo lo ancho y los botones abajo: con la cámara quedaban 91 px para escribir. */
    @media (max-width: 30rem) and (min-height: 30.01rem) {
      .ic-code-row { flex-wrap: wrap; }
      .ic-code-row .ic-input-code { flex: 1 1 100%; }
      .ic-code-row .ic-teclado-btn { flex: 1 1 0; }
    }
    .ic-no-es-este-aviso, .ic-sin-nombre-unidad { margin: var(--sp-2, .5rem) 0 0; font-size: var(--fs-body, 1rem); color: var(--text-main, #09090B); }
    .ic-sin-nombre-btn { width: 100%; min-height: 48px; justify-content: center; margin-top: var(--sp-2, .5rem); }
    .ic-buscar-nombre-btn { width: 100%; min-height: 56px; justify-content: center; margin-top: var(--sp-2, .5rem); font-weight: var(--fw-bold, 700); }
    .ic-nombrada { margin: var(--sp-2, .5rem) 0 0; font-size: var(--fs-body, 1rem); color: var(--text-main, #09090B); }
    .ic-mixta-acciones { display: flex; flex-wrap: wrap; gap: var(--sp-2, .5rem); margin-top: var(--sp-1, .25rem); }
    .ic-mixta-acciones .p-button { min-height: 44px; }
    .ic-cantidad-fila .ic-unidad-btn { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    /* Con cuatro botones (tres unidades + «Otra») la letra baja a --fs-sm y el relleno a 4px: «Paquetes» entra entero en 390 px. */
    .ic-cantidad-fila .ic-unidades:has(> :nth-child(4)) .ic-unidad-btn { padding: 0 var(--sp-1, .25rem); font-size: var(--fs-sm, .875rem); }
    .ic-anaquel--compacto { flex-direction: row; align-items: baseline; gap: var(--sp-2, .5rem); }
    .ic-anaquel--compacto .ic-anaquel-codigo { font-size: var(--fs-h2, 1.5rem); }
    .ic-anaquel--compacto .ic-anaquel-meta, .ic-anaquel--compacto .ic-anaquel-ayuda { display: none; }
    .ic-codigo-cambiar { flex: none; min-height: 44px; }
    .ic-cantidad-fila { flex-direction: column; }
    .ic-cantidad-fila .ic-unidades { flex-wrap: nowrap; }
    .ic-cantidad-fila .ic-unidad-btn { flex: 1 1 0; min-width: 0; padding: 0 var(--sp-2, .5rem); line-height: 1.15; }
    /* [ICR.R2b] «Otra», en la fila de unidades de la pieza: a su ancho, y con relleno chico si ya hay tres unidades (cabe en 390 px). */
    .ic-cantidad-fila .ic-unidad-btn--otra { flex: 0 0 auto; padding: 0 var(--sp-2, .5rem); font-size: var(--fs-sm, .875rem); font-weight: var(--fw-medium, 500); white-space: nowrap; }
    .ic-cantidad-fila .ic-unidad-btn--otra.ic-unidad-btn--chica { padding: 0 var(--sp-1, .25rem); }
    .ic-submit { margin-top: var(--sp-3, .75rem); }
    /* (auditoria visual pm-10) El texto del aviso va en un solo bloque: el flex ya no lo parte. */
    .ic-prod-texto { flex: 1 1 auto; min-width: 0; }
    .ic-prod-texto.ic-sin-nombre-unidad { margin: 0; color: inherit; }
    /* (auditoria visual pm-11) «No se anotó»: informacion neutral (azul suave), no exito ni error. */
    .ic-no-anotado { display: flex; align-items: flex-start; gap: var(--sp-2, .5rem); margin-top: var(--sp-2, .5rem); padding: var(--sp-2, .5rem) var(--sp-3, .75rem); border-radius: var(--r-md, 12px); background: var(--info-soft-bg, #dbeafe); color: var(--info-soft-fg, #1e3a8a); border: 1px solid var(--info-border, #93c5fd); }
    .ic-no-anotado i { margin-top: .15rem; }
    .ic-no-anotado-texto { margin: 0; font-size: var(--fs-body, 1rem); font-weight: var(--fw-bold, 700); }
    /* (auditoria visual, 10) Los rotulos en oracion normal y legibles, no en mayusculas chicas. */
    .ic-label { font-size: var(--fs-body, 1rem); font-weight: var(--fw-bold, 700); color: var(--text-main, #09090B); text-transform: none; letter-spacing: normal; }
    .ic-unidad-btn { flex: 1 1 auto; min-height: 48px; padding: 0 var(--sp-3, .75rem); border-radius: var(--r-md, 12px); border: 1px solid var(--fg-2, #52525B); background: var(--card-bg, #fff); color: var(--text-main, #09090B); font-size: var(--fs-body, 1rem); font-weight: var(--fw-bold, 700); cursor: pointer; }
    .ic-unidad-btn--on { border: 2px solid var(--action, #f05a28); background: var(--overlay-selected, rgba(0, 0, 0, .06)); }
    .ic-unidad-btn:focus-visible { outline: 2px solid var(--action, #f05a28); outline-offset: 2px; }
    .ic-instruccion { margin: var(--sp-2, .5rem) 0 0; font-size: var(--fs-h3, 1.15rem); line-height: 1.25; font-weight: var(--fw-bold, 700); color: var(--text-main, #09090B); } /* [ICR.FL.D3] el siguiente paso se lee primero */
    .ic-rack-listo-faltan { margin-left: var(--sp-1, .25rem); font-weight: var(--fw-medium, 500); }

    /* [ICR.Z1.3] La ventana de niveles sin contar: dialog nativo, cabe en 390px, objetivos de 48px. */
    .ic-niveles-dlg { width: min(100% - 2rem, 26rem); max-height: calc(100dvh - 2rem); padding: var(--sp-5, 1.25rem); border-radius: var(--r-lg, 16px); border: 2px solid var(--action, #f05a28); background: var(--card-bg, #fff); color: var(--text-main, #09090B); overscroll-behavior: contain; }
    .ic-niveles-dlg::backdrop { background: rgba(0, 0, 0, 0.65); }

    /*
      [ICR.Z1.16] AYUDA POR NIVELES. El aviso a la duena: dialog nativo modal (sin role ni aria-modal:
      los da el navegador), cabe en 390px, objetivos de 48px, el scroll no se escapa a la pagina. El
      nivel de otra persona en la tira: borde punteado + icono de persona (nunca solo color).
    */
    .ic-ayuda-dlg { width: min(100% - 2rem, 24rem); max-height: calc(100dvh - 2rem); padding: var(--sp-5, 1.25rem); border-radius: var(--r-lg, 16px); border: 2px solid var(--action, #f05a28); background: var(--card-bg, #fff); color: var(--text-main, #09090B); overscroll-behavior: contain; }
    .ic-ayuda-dlg::backdrop { background: rgba(0, 0, 0, 0.65); overflow: hidden; overscroll-behavior: contain; }
    .ic-ayuda-dlg p { margin: 0 0 var(--sp-2, .5rem); }
    .ic-ayuda-titulo { font-size: var(--fs-h2, 1.5rem); font-weight: var(--fw-bold, 700); }
    .ic-ayuda-texto { font-size: var(--fs-lg, 1.125rem); font-weight: var(--fw-bold, 700); }
    .ic-ayuda-nota { font-size: var(--fs-body, 1rem); color: var(--fg-2, #52525B); }
    .ic-ayuda-ok { width: 100%; min-height: 48px; justify-content: center; margin-top: var(--sp-3, .75rem); }
    .ic-cambio-ayuda { font-size: var(--fs-lg, 1.125rem); font-weight: var(--fw-bold, 700); color: var(--text-main, #09090B); }
    .ic-anaquel-ayuda { display: inline-flex; align-items: center; gap: var(--sp-1, .25rem); font-size: var(--fs-sm, .875rem); font-weight: var(--fw-bold, 700); color: var(--text-main, #09090B); }
    .ic-nivel--otro { border-style: dashed; background: transparent; color: var(--fg-2, #52525B); }
    .ic-niveles-titulo { margin: 0 0 var(--sp-3, .75rem); font-size: var(--fs-lg, 1.125rem); font-weight: var(--fw-bold, 700); }
    .ic-niveles-lista { list-style: none; margin: 0 0 var(--sp-3, .75rem); padding: 0; display: flex; flex-direction: column; gap: var(--sp-3, .75rem); }
    .ic-niveles-fila { display: flex; flex-direction: column; gap: var(--sp-2, .5rem); }
    .ic-niveles-pregunta { font-size: var(--fs-body, 1rem); font-weight: var(--fw-bold, 700); }
    .ic-niveles-botones { display: flex; gap: var(--sp-2, .5rem); }
    .ic-niveles-botones .p-button { flex: 1 1 0; min-height: 48px; justify-content: center; }
    .ic-niveles-todos { width: 100%; min-height: 48px; justify-content: center; margin-bottom: var(--sp-3, .75rem); }
    /* [ICR.13+13.O5] (D4) El boton que confirma los vacios nombra los niveles: su texto puede ocupar dos lineas. */
    .ic-cierre-texto { margin: 0 0 var(--sp-2, .5rem); font-size: var(--fs-body, 1rem); }
    .ic-cierre-prods { margin: 0 0 var(--sp-3, .75rem); padding-left: var(--sp-5, 1.25rem); }
    .ic-niveles-confirmar { width: 100%; min-height: 48px; justify-content: center; margin-top: var(--sp-3, .75rem); }
    .ic-niveles-confirmar .p-button-label { white-space: normal; }
    /* [ICR.13+13.O5] Avisos que detienen: (D5) faltan capturas por subir, (T2) la captura no se guardo. Con texto, no solo color. */
    .ic-aviso-cierre, .ic-no-guardado { display: flex; align-items: flex-start; gap: var(--sp-2, .5rem); margin: var(--sp-2, .5rem) 0 0; padding: var(--sp-2, .5rem) var(--sp-3, .75rem); border-radius: var(--r-md, 12px); font-size: var(--fs-body, 1rem); font-weight: var(--fw-bold, 700); }
    .ic-aviso-cierre { background: var(--warn-soft-bg, #fef3c7); color: var(--warn-soft-fg, #92400e); }
    .ic-no-guardado { margin-bottom: var(--sp-2, .5rem); background: var(--bad-soft-bg, #fee2e2); color: var(--bad-soft-fg, #991b1b); }
    .ic-aviso-cierre i, .ic-no-guardado i { margin-top: .15rem; }
    .ic-niveles-volver { width: 100%; min-height: 48px; justify-content: center; margin-top: var(--sp-2, .5rem); }
    .ic-teclado-btn { flex: none; min-width: 48px; min-height: 48px; }

    /*
      [ICR.UI.8] LA VENTANA DE CAMBIO: bloquea toda la pantalla y el codigo
      nuevo es lo mas grande que hay. El velo es el mismo de los dialogos de la suite (tokens.css,
      negro al 65 % en los dos temas). Cabe en 390 px y respeta el indicador del iPhone.
    */
    .ic-cambio-fondo { position: fixed; inset: 0; z-index: 1500; display: flex; align-items: center; justify-content: center; padding: 1rem 1rem calc(1rem + env(safe-area-inset-bottom)); background: rgba(0, 0, 0, 0.65); overscroll-behavior: contain; }
    .ic-cambio { width: 100%; max-width: 24rem; display: flex; flex-direction: column; gap: .6rem; padding: 1.25rem; border-radius: var(--r-lg, 16px); background: var(--card-bg, #fff); border: 2px solid var(--action, #f05a28); text-align: center; }
    .ic-cambio p { margin: 0; }
    .ic-cambio-titulo { font-size: var(--fs-body, 1rem); color: var(--fg-2, #52525B); }
    .ic-cambio-codigo { font-size: var(--fs-display, 2.5rem); font-weight: var(--fw-black, 900); letter-spacing: .04em; line-height: 1; color: var(--text-main, #09090B); }
    .ic-cambio-donde { font-size: var(--fs-lg, 1.125rem); font-weight: var(--fw-medium, 500); color: var(--text-main, #09090B); }
    .ic-cambio .ic-label { margin-top: .4rem; text-align: left; }
    .ic-cambio-input { width: 100%; min-height: 48px; border: 1px solid var(--fg-2, #52525B); }
    .ic-cambio-no { font-size: var(--fs-sm, .875rem); font-weight: 600; color: var(--bad-fg, #dc2626); }
    .ic-cambio-ok { width: 100%; min-height: 48px; justify-content: center; }
    .ic-cambio-camara { width: 100%; min-height: 44px; justify-content: center; }

    /* [ICR.Z1.13] Aviso, no negacion: ambar suave, sin boton (no hay nada que arreglar). */
    .ic-mapa { display: flex; align-items: center; gap: .45rem; margin-top: .4rem; padding: .45rem .7rem; border-radius: var(--r-md, 12px); font-size: var(--fs-sm, .875rem); background: var(--warn-soft-bg, #fef3c7); color: var(--warn-soft-fg, #92400e); }

    /* [ICR.Z1.15] Esta vacio: secundario, y su confirmacion con 8px entre «Si» y «Volver». */
    .ic-vacio-btn { margin-top: .45rem; min-height: 44px; }
    .ic-vacio { display: flex; flex-direction: column; gap: .45rem; margin-top: .45rem; padding: .55rem .7rem; border-radius: var(--r-md, 12px); background: var(--card-bg, #fff); border: 1px solid var(--fg-2, #52525B); }
    .ic-vacio-pregunta { font-size: var(--fs-sm, .875rem); font-weight: 600; color: var(--text-main, #09090B); }
    .ic-vacio-botones { display: flex; gap: .5rem; }
    .ic-vacio-botones .p-button { min-height: 44px; }

    /* [ICR.Z1.14] El candado de doble toque: la pregunta es lo primario del bloque. */
    .ic-doble { display: flex; flex-direction: column; gap: .4rem; margin-top: .75rem; padding: .7rem .8rem; border-radius: var(--r-md, 12px); background: var(--warn-soft-bg, #fef3c7); color: var(--warn-soft-fg, #92400e); }
    .ic-doble-pregunta { font-size: var(--fs-lg, 1.125rem); font-weight: var(--fw-bold, 700); }
    .ic-doble-meta { font-size: var(--fs-xs, .75rem); }
    .ic-doble-botones { display: flex; gap: .5rem; }
    .ic-doble-botones .p-button { flex: 1 1 0; min-height: 44px; justify-content: center; }
    .ic-corrigiendo { display: flex; align-items: center; gap: .4rem; margin: .6rem 0 0; font-size: var(--fs-sm, .875rem); font-weight: 600; color: var(--info-soft-fg, #1e3a8a); }

    /* [ICR.Z1.14] «Llevas 18 (12 + 6)»: confirma sin ruido, con «Deshacer» al alcance del pulgar. */
    .ic-llevas { display: flex; align-items: center; justify-content: space-between; gap: .5rem; margin: .6rem 0 0; font-size: var(--fs-sm, .875rem); color: var(--fg-2, #52525B); }
    .ic-llevas-txt { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ic-llevas-txt b { font-size: var(--fs-lg, 1.125rem); color: var(--text-main, #09090B); font-variant-numeric: tabular-nums; }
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
  /** `[ICR.T0]` Sólo para saber cuándo se recargó la sesión o los permisos (reintento de rechazadas). */
  private readonly auth = inject(AuthService);
  private readonly permisos = inject(PermissionsService);

  @ViewChild('codeInput') codeInput?: ElementRef<HTMLInputElement>;
  @ViewChild('qtyInput', { read: ElementRef }) qtyInput?: ElementRef<HTMLElement>;
  @ViewChild('scanVideo') scanVideo?: ElementRef<HTMLVideoElement>;
  @ViewChild('scanCancel', { read: ElementRef }) scanCancel?: ElementRef<HTMLElement>;

  // Escaneo por cámara (ZXing — universal: iOS Safari + Android).
  scanSupported = signal(typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia);
  scanning = signal(false);
  private reader?: BrowserMultiFormatReader;
  private controls?: IScannerControls;
  /** `[ICR.UI.8]` El campo de la ventana de cambio de anaquel (el escáner teclea ahí). */
  @ViewChild('etiquetaInput') etiquetaInput?: ElementRef<HTMLInputElement>;
  @ViewChild('cambioDialog') cambioDialog?: ElementRef<HTMLDialogElement>;
  /** [ICR.Z1.3] La ventana de cambio de anaquel como dialog nativo modal; el foco va al campo del lector. */
  private readonly abrirCambioDeAnaquel = effect(() => {
    const abierta = !!this.anaquelPorConfirmar();
    untracked(() => setTimeout(() => {
      const d = this.cambioDialog?.nativeElement;
      if (!d) return;
      if (abierta && !d.open) { try { d.showModal(); } catch { /* sin soporte */ } this.etiquetaInput?.nativeElement?.focus(); }
      if (!abierta && d.open) d.close();
    }, 0));
  });
  /** [ICR.Z1.3] Un código de puros dígitos (6 a 14) es de un producto, no una etiqueta de anaquel. */
  esCodigoDeProducto(codigo: string): boolean { return /^\d{6,14}$/.test(String(codigo ?? '').trim()); }

  folios = signal<{ id: string; folio: string; label: string; warehouse_id: string; method: string | null; status?: string | null }[]>([]);
  selectedFolioId = signal<string | null>(null);
  /**
   * ⛔ `[ICR.13+13.O5]` (D3) **El folio elegido es un 13+13: la captura sólo SUMA.** «Corregir» reemplaza todo lo
   * que la persona anotó de ese producto en el anaquel, sin mirar el nivel (corregir el nivel 4 borra lo del 2), y
   * el servidor lo rechaza (`SOLO_SUMA_EN_13_13`). Aquí no se ofrece: se deshace la captura y se anota otra vez.
   * Sin el método (una lista de folios que no lo trae) vale lo de siempre: quien se niega es el servidor.
   */
  readonly esTrece = computed(() => this.folios().find((f) => f.id === this.selectedFolioId())?.method === METODO_13_13);
  progress = signal<InventoryCounterProgress | null>(null);
  /** `[ICR.T0]` La última lectura del avance falló. Un fallo no es cero: se dice y se reintenta. */
  readonly progresoFallo = signal(false);
  /** `[ICR.T0]` Lo que se publica del avance: «—» sin lectura, nunca 0/0. */
  readonly avance = computed<AvancePublicado>(() => avancePublicado(this.progress(), this.progresoFallo()));
  /**
   * ⭐⭐ `[ICR.Z1.14]` Lo que ESTA persona capturó en este teléfono (en memoria, como el feed de
   * siempre). De aquí salen «llevas 18 (12 + 6)», el candado de doble toque y «Deshacer».
   */
  readonly capturasPropias = signal<CapturaDelHistorial[]>([]);
  /** `[EA.1.5]` (EA-C4) «Llevas N productos anotados en este teléfono». */
  readonly textoLlevas = computed(() => textoDeLlevas(productosAnotados(this.capturasPropias())));

  /** `[ICR.Z1.14]` Un renglón por producto y anaquel, el más reciente arriba (15 como máximo). */
  readonly feed = computed<FilaDelFeed[]>(() => {
    const cs = this.capturasPropias();
    const filas: FilaDelFeed[] = [];
    const vistas: CapturaPropia[] = [];
    for (const c of [...cs].sort((a, b) => b.ts - a.ts)) {
      if (vistas.some((v) => mismaIdentidad(v, c))) continue;
      vistas.push(c);
      const ac = acumuladoPropio(cs, c);
      filas.push({
        base: c,
        total: ac ? ac.total : null,
        partes: ac ? ac.partes : [],
        ultima: ac ? ac.vivas[ac.vivas.length - 1] : null,
        slot: c.capture_pass === null ? 'sin_fase' : `count_${c.capture_pass}`,
        ts: new Date(c.ts),
        corregida: cs.some((x) => mismaIdentidad(x, c) && x.tipo === 'replace' && !x.deshecha),
        unidad: ac && new Set(ac.vivas.map((v) => v.unit ?? '')).size === 1 ? ac.vivas[0].unit : null,
        mezcla: !!ac && new Set(ac.vivas.map((v) => v.unit ?? '')).size > 1,
      });
      if (filas.length >= 15) break;
    }
    return filas;
  });

  /** `[ICR.Z1.14]` La identidad de la última captura: es la que se confirma bajo «Registrar». */
  readonly ultimaFila = computed<FilaDelFeed | null>(() => this.feed()[0] ?? null);

  /** «12 + 6». */
  partesTexto(f: FilaDelFeed): string {
    // Con unidades mezcladas cada parte dice la suya: «3 CJA + 7 PZA», nunca «10».
    if (f.mezcla && f.ultima) {
      const vivas = acumuladoPropio(this.capturasPropias(), f.ultima)?.vivas ?? [];
      return vivas.map((v) => String(+v.cantidad.toFixed(3)) + (v.unit ? ' ' + v.unit : '')).join(' + ');
    }
    return f.partes.map((x) => String(+x.toFixed(3))).join(' + ');
  }
  submitting = signal(false);
  // Escaneos que el server rechazó (409): visibles para que el contador no crea
  // que sincronizó algo que en realidad nunca llegó al folio.
  // `[ICR.T0]` Sólo el folio cerrado (terminal). Con el nombre del producto, no el UUID.
  discarded = signal<CapturaConNombre[]>([]);
  /**
   * `[ICR.T0]` Las que el servidor rechazó por una causa que puede cambiar (permiso, asignación,
   * rack, segregación…). Se reintentan solas; aquí se VEN, con su motivo, y se reenvían en un toque.
   */
  readonly rechazadas = signal<CapturaConNombre[]>([]);
  readonly reenviando = signal(false);
  /** `[ICR.T0]` Las rechazadas que se reintentan solas (las `solo_manual` sólo salen a mano). */
  readonly rechazadasAutomaticas = computed(() => this.rechazadas().filter((r) => !r.solo_manual && !r.guardada_para_supervisor).length);
  /** `[ICR.T0]` Lo que de verdad rechazó el servidor (sin las reemplazadas, que no son rechazo). */
  readonly rechazadasDelServidor = computed(() => this.rechazadas().filter((r) => r.solo_manual !== 'reemplazada' && !r.guardada_para_supervisor));
  /** `[ICR.8E.1]` Las que el servidor no aceptó pero SÍ guardó: las resuelve el supervisor; aquí no hay nada que hacer. */
  readonly enElServidor = computed(() => this.rechazadas().filter((r) => r.solo_manual !== 'reemplazada' && !!r.guardada_para_supervisor));
  /** `[ICR.8E.1]` Las que el supervisor descartó: resueltas, con su motivo. */
  readonly descartadasPorSupervisor = signal<CapturaConNombre[]>([]);
  /** `[ICR.13+13.O5]` (cuarta revisión a ciegas) La fila es un «Deshacer» que el servidor no ha aplicado, no una captura. */
  esDeshacer(d: unknown): boolean {
    return !!(d as { undo_of?: string | null } | null)?.undo_of;
  }
  /** `[ICR.T0]` Las que no se mandan porque hay una más nueva del mismo producto: visibles, no rojas. */
  readonly reemplazadasLista = computed(() => this.rechazadas().filter((r) => r.solo_manual === 'reemplazada'));
  private flushTimer: ReturnType<typeof setInterval> | null = null;

  // Jornada de conteo: el contador la abre con "Iniciar" y la cierra con
  // "Terminar". Mientras está activa → modo foco (nav oculto, guard al salir).
  sessionActive = signal(false);
  starting = signal(false);
  finishing = signal(false);
  justFinishedPass = signal<number | null>(null);
  /**
   * ⛔ `[ICR.T0]` La fase LEÍDA del folio, o `null`. Era `?? 1`: sin lectura decía «Fase 1» y la
   * captura viajaba en la vuelta 1 aunque el folio fuera en la 2 — pisando el primer conteo.
   */
  currentPass = computed<number | null>(() => this.progress()?.current_pass ?? null);
  /** `[ICR.T0]` Cuándo llegó la última lectura buena del avance (epoch ms); `null` = nunca. */
  private progresoLeidoEn: number | null = null;

  /**
   * ⛔ `[ICR.T0]` La vuelta con que se GUARDA la captura: la del rack, o la de una lectura FRESCA
   * del avance. `null` = no se sabe: la captura se guarda igual y espera en la cola a que llegue
   * una lectura fresca (`asignarFase`). Nunca una fase supuesta ni guardada (sólo podría estar
   * atrasada). Es un método y no un `computed` porque la frescura depende del reloj.
   */
  faseParaCapturar(): number | null {
    return faseDeLaCaptura({
      delRack: this.rackActual()?.pass ?? null,
      leida: this.currentPass(),
      leidaHaceMs: this.progresoLeidoEn === null ? null : Date.now() - this.progresoLeidoEn,
      falloLaUltima: this.progresoFallo(),
    });
  }

  code = signal<string>('');
  /**
   * ⭐⭐ [ICR.R2b] (auditoría) La cantidad es el NÚMERO de lo tecleado, derivado: una sola fuente (textoCantidad). Antes
   * eran dos señales sincronizadas a mano, y por los caminos que cambian la unidad sin pasar por la sincronización el
   * campo decía «Sólo números enteros» mientras «Anotar 2.5 cja» seguía activo. Limpiar la cantidad es vaciar el texto.
   */
  readonly qty = computed(() => numeroDeLaCantidad(this.textoCantidad(), this.admiteDecimalesAhora()));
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
    // `[ICR.R1.1]` En el rótulo de Kepler («caja» escrita a mano viaja como CJA).
    return rotuloDeKepler(this.otraUnidad());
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
  /** `[ICR.R1.1]` Las unidades de la sucursal, del catálogo descargado (vacía = sin catálogo: quedan las de la tabla). */
  readonly unidadesSucursal = signal<string[]>([]);
  /** `[ICR.R1.1]` «Otra unidad» se elige: las que este producto no trae; `[ICR.UM.2]` primero las de la sucursal, luego las demás. */
  readonly otrasDeLaSucursal = computed(() =>
    otrasUnidades(todasLasUnidades(this.unidadesSucursal()), (this.resolved()?.units_available ?? []).map((u) => u.unit)));

  /** [ICR.Z1.3]/[ICR.Z1.23] «Cja de 24 pza» · «Pza» · «Cja (no sé cuánto trae)». */
  /** [ICR.FL.C2] «SKU 12345 · Ferrero»: lo que confirma el producto antes de anotar. */
  readonly fichaDelProducto = computed<string | null>(() => {
    const r = this.resolved();
    if (!r) return null;
    const partes = [r.sku ? 'SKU ' + r.sku : null, r.brand_name?.trim() || null].filter(Boolean);
    return partes.length ? partes.join(' · ') : null;
  });
  /** [ICR.FL.C6] «¿La caja trae 24 piezas?»: la presentación como pregunta, sólo si la unidad trae más de una pieza. */
  readonly preguntaDeLaCaja = computed<string | null>(() => {
    const us = this.resolved()?.units_available ?? [];
    const op = us.find((o) => o.unit === this.unidad());
    if (!op || op.es_nativa || op.factor == null || op.factor === 1) return null;
    const nativa = us.find((o) => o.es_nativa)?.unit ?? null;
    const una = nombreDeLaUnidad(op.unit, 1);
    const articulo = ['caja', 'bolsa', 'pieza'].includes(una) ? 'La' : 'El';
    const n = Number.isInteger(op.factor) ? String(op.factor) : String(+op.factor.toFixed(3));
    const de = nativa ? ' ' + nombreDeLaUnidad(nativa, op.factor) : '';
    return `¿${articulo} ${una} trae ${n}${de}?`;
  });
  readonly presentacion = computed<string | null>(() => {
    const us = this.resolved()?.units_available ?? [];
    const u = this.unidad();
    const op = us.find((o) => o.unit === u);
    if (!op) return null;
    const nativa = us.find((o) => o.es_nativa)?.unit ?? null;
    const una = palabraDeUnidad(op.unit, 1);
    const Una = una.charAt(0).toUpperCase() + una.slice(1);
    if (op.es_nativa || op.factor === 1) return Una;
    return op.factor != null ? `${Una} de ${op.factor} ${palabraDeUnidad(nativa, op.factor)}` : `${Una} (no sé cuánto trae)`;
  });

  /**
   * ⛔⛔ `[EA.1.7]` Lo anotado en el anaquel y la vuelta actuales, TODO, por nivel (`conteo-historial.ts`). Antes:
   * 15 del folio, filtrados, los últimos 5, sin nivel: se perdía lo contado y no se sabía de qué nivel era.
   */
  readonly historial = computed(() => historialDelAnaquel(this.capturasPropias(), this.rackActual(), this.nivelActual()));
  readonly tituloHistorial = computed(() => tituloDelHistorial(this.rackActual()?.code ?? null, this.historial().productos));
  readonly rotuloDelGrupo = rotuloDelGrupo;
  /** Los grupos (anaquel y nivel) que la persona abrió, por su llave (el nivel donde está siempre va abierto). */
  readonly nivelesAbiertos = signal<readonly string[]>([]);
  nivelAbierto(g: Pick<NivelDelHistorial, 'clave' | 'sinEncabezado'>): boolean {
    // [EA.1.7] (re-captura) Un nivel que no es el tuyo se abre con un toque, aunque sea el único: si no, «Ocultar» no
    // ocultaba nada. Sólo el montón sin nivel de un anaquel sin mapa va siempre abierto (no lleva encabezado).
    // [ICR.13+13.E11] Por la llave del grupo: en el folio, dos anaqueles pueden tener su grupo «sin nivel».
    return g.sinEncabezado || this.nivelesAbiertos().includes(g.clave);
  }
  alternarNivel(clave: string): void {
    this.nivelesAbiertos.update((l) => (l.includes(clave) ? l.filter((x) => x !== clave) : [...l, clave]));
  }

  /** [ICR.Z1.3] Contrato §2 fila 11: cuántas cosas esperan una acción de la persona, y si la lista está abierta. */
  readonly faltaAlgo = computed(() =>
    this.porElegir().length + this.faltaUnidad().length + this.avisos().length + this.rechazadasDelServidor().length
    + this.reemplazadasLista().length + this.gruposFaseCambio().length + this.discarded().length);
  readonly verFalta = signal(false);

  /** [ICR.Z1.3] «Otra» abre el selector completo. */
  readonly otraUnidadAbierta = signal(false);
  /** [ICR.Z1.3] Las unidades usadas con el producto en pantalla en este teléfono, la más reciente primero. */
  readonly unidadesUsadas = computed(() => {
    const r = this.resolved();
    return this.capturasPropias()
      .filter((c) => !!r?.product_id && c.product_id === r.product_id && !!c.unit)
      .sort((a, b) => b.ts - a.ts)
      .map((c) => c.unit as string);
  });
  /** [ICR.Z1.3] Los botones de unidad del producto en pantalla (los mismos que pinta la pieza: la mixta elige el siguiente). */
  readonly botonesUnidad = computed(() => botonesDeUnidad(this.resolved()?.units_available ?? [], this.unidadesUsadas()));
  /** ⭐ [ICR.R2b] Las unidades del producto, para la pieza de cantidad: el factor que se aplica y cuál es la nativa. */
  readonly unidadesDeLaPieza = computed<UnidadContable[]>(() =>
    (this.resolved()?.units_available ?? []).map((u) => ({ unidad: u.unit, factor: u.factor, nativa: !!u.es_nativa })));
  /** El valor reservado de «Otra», para la plantilla. */
  readonly OTRA = ComercialInventoryCountComponent.OTRA;
  tocarUnidad(u: string) {
    if (!u) return;
    this.unidad.set(u);
    this.otraUnidadAbierta.set(false);
    this.alCambiarUnidad();
    this.saltarACantidad();
  }
  abrirOtraUnidad() {
    this.otraUnidadAbierta.set(true);
  }
  /** [ICR.Z1.3] La última unidad usada con ESTE producto en este teléfono, si el producto la ofrece. */
  /**
   * ⭐ `[ICR.PB.4d]` (Edgar, 2026-12-08, precaptura de bodega en La Piedad Abastos) **En la precaptura la unidad por
   * defecto es la más grande** que se conoce (la bodega se cuenta por caja). Sólo entre las de factor CONOCIDO: un
   * factor `null` no se sabe y no se elige solo. Sin ninguna conocida, la de siempre. Un 13+13 abierto ('open') es
   * un preconteo: el corte lo pasa a 'counting'.
   */
  readonly precapturando = computed(() => {
    const f = this.folios().find((x) => x.id === this.selectedFolioId());
    return f?.method === METODO_13_13 && f?.status === 'open';
  });
  private unidadPorDefecto(p: { product_id?: string | null; unit_default?: string | null; units_available?: readonly { unit: string; factor: number | null }[] } | null | undefined): string | null {
    const ofrecidas = p?.units_available ?? [];
    const ultima = this.ultimaUnidadUsada(p?.product_id, ofrecidas);
    if (ultima) return ultima;
    if (this.precapturando()) {
      const grande = [...ofrecidas].filter((u) => u.factor != null && u.factor > 0).sort((a, b) => (b.factor as number) - (a.factor as number))[0];
      if (grande) return grande.unit;
    }
    return p?.unit_default ?? null;
  }

  private ultimaUnidadUsada(productId: string | null | undefined, ofrecidas: readonly { unit: string }[]): string | null {
    if (!productId) return null;
    const ultima = [...this.capturasPropias()].filter((c) => c.product_id === productId && !!c.unit).sort((a, b) => b.ts - a.ts)[0];
    return ultima?.unit && ofrecidas.some((o) => o.unit === ultima.unit) ? ultima.unit : null;
  }

  /** `[ICR.M46]` Al salir de «otra unidad» se limpia, para no mandar un factor viejo. */
  alCambiarUnidad() {
    if (!this.unidadOtra()) this.otraUnidad.set('');
  }

  /**
   * `[ICR.T0]` Los avisos junto al selector de unidad. Se leen las tres señales SIEMPRE (sin
   * cortocircuito antes de leerlas), para que el `computed` no quede sin dependencias.
   */
  readonly rotulosDeUnidad = computed<RotuloDeUnidad[]>(() => {
    const unidad = this.unidad();
    const sinEquivalencia = this.sinEquivalencia();
    const confirmadaPorElServidor = this.unidadConfirmada();
    return decidirRotulosDeUnidad({ unidad, sinEquivalencia, confirmadaPorElServidor });
  });

  /**
   * ⛔ `[ICR.T0]` **De dónde salió el producto en pantalla**: `true` sólo si lo contestó el
   * servidor en ESTA búsqueda. Si salió del catálogo descargado (sin red, o porque la consulta
   * falló) la unidad no se sabe. No mira `online()`: al volver la señal, sin una lectura nueva,
   * «no se pudo confirmar» no se vuelve «no tiene».
   */
  readonly unidadConfirmada = signal(false);

  readonly opcionesDeUnidad = computed<OpcionDeUnidad[]>(() => {
    const us = this.resolved()?.units_available ?? [];
    const nativa = us.find((u) => u.es_nativa)?.unit ?? null;
    const base = us.map((u) => ({
      unit: u.unit,
      // La nativa se nombra sola; las demás dicen a cuánto equivalen, que es lo que
      // permite elegir sin tener que acordarse del factor.
      etiqueta:
        u.es_nativa || !nativa
          ? palabraDeUnidad(u.unit, 1)
          // ⛔ `[ICR.M55]` `factor === null` NO es 1: es «no se sabe», y se dice en la
          //    etiqueta. Antes se publicaba 1 y la opción se veía igual de confiable que
          //    las demás — de ahí salían 10 cajas guardadas como 10 piezas.
          : u.factor === null
            ? `${palabraDeUnidad(u.unit, 1)} · no sé cuánto trae`
            : u.factor === 1
              ? palabraDeUnidad(u.unit, 1)
              : `${palabraDeUnidad(u.unit, 1)} · 1 = ${u.factor} ${palabraDeUnidad(nativa, u.factor)}`,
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
    this.offline.pending() > 0 || this.discarded().length > 0 || this.porElegir().length > 0
    || this.rechazadasDelServidor().length > 0 || this.faltaUnidad().length > 0 || this.faseCambio().length > 0);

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
  /** `[ICR.13+13.SIM]` La cola contestó «terminado» (no un error de red ni una pausa). */
  readonly colaTermino = signal(false);
  /** `[ICR.13+13.E10]` Lo que contestó la cola sin anaquel (`null` = no contestó: error de red o aún no se pide). */
  readonly colaEstado = signal<TomarSiguienteRackRespuesta['estado'] | null>(null);
  /**
   * ⛔ `[ICR.13+13.SIM]` En un 13+13, quien ya no tiene anaquel no tiene qué escanear: el simulacro mostró «Escanea un
   * producto» dos veces debajo de «No quedó anaquel». Se pliegan el campo y la instrucción; queda el motivo.
   * Un error de red NO pliega: ahí sí se puede contar sin reparto.
   * ⛔ `[ICR.13+13.E10]` Lo mismo al recontador: la cola le dice que no cuenta anaqueles y debajo seguía «Escanea un producto».
   */
  readonly sinTrabajo13 = computed(() => this.esTrece() && !this.rackActual() && !!this.colaAgotada() && (this.colaTermino() || this.colaEstado() === 'recontador'));
  /**
   * ⭐⭐ `[ICR.13+13.FLUIDO]` / `[ICR.13+13.E10]` Sin anaquel en un 13+13, el siguiente paso es recontar: una línea y un
   * botón principal que lleva a «Recontar» en ESTE folio (`conteo-a-recontar.ts`). `null` = no aplica.
   */
  readonly aRecontar = computed(() => (this.sinTrabajo13() ? pasoARecontar(this.esTrece(), this.colaEstado(), this.colaAgotada()) : null));
  /** `[ICR.13+13.FLUIDO]` El toque ya va en camino (sube lo pendiente y cambia de pantalla). */
  readonly yendoARecontar = signal(false);
  @ViewChild('recontarBtn', { read: ElementRef }) recontarBtn?: ElementRef<HTMLElement>;
  /**
   * ⛔ `[ICR.UI.18]` Sin nada que escanear se pliegan el campo y la instrucción. Además del 13+13 terminado: esperando el
   * corte del preconteo, sin anaquel, el servidor rechaza toda captura (`exigirNivelDeLaReserva`, 400/403) y la
   * tarjeta decía «Anotado». Queda el motivo de la barra y «Pedir anaquel».
   */
  readonly sinQueEscanear = computed(() => this.sinTrabajo13() || (this.esperaElCorte() && !this.rackActual()));
  /**
   * ⭐ `[ICR.13+13.O6.C3]` La pausa del alto temprano (D-F10), tal como la manda la cola. Mientras exista, el teléfono
   * vuelve a pedir anaquel SOLO cuando termina, y ofrece «Pedir anaquel»: antes mostraba el motivo y la persona no
   * tenía cómo seguir sin salir y volver a entrar.
   */
  readonly pausa = signal<{ hasta: string; motivo: string | null } | null>(null);
  readonly horaDeLaPausa = computed(() => horaDeLaPausa(this.pausa()));
  private pausaTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly soltarPausaAlSalir = this.destroyRef.onDestroy(() => { if (this.pausaTimer) clearTimeout(this.pausaTimer); });
  /** Guarda la pausa y (re)arma la vuelta a pedir. Con `null` la quita. */
  private ponerPausa(p: { hasta: string; motivo: string | null } | null) {
    this.pausa.set(p);
    if (this.pausaTimer) { clearTimeout(this.pausaTimer); this.pausaTimer = null; }
    const espera = esperaDeLaPausa(p, Date.now());
    if (espera === null) return;
    this.pausaTimer = setTimeout(() => {
      this.pausaTimer = null;
      // Sólo si sigue en pausa y nadie pidió mientras tanto (el botón, o un anaquel que llegó por otro lado).
      if (this.pausa() && !this.rackActual() && !this.pidiendoRack() && this.sessionActive()) this.pedirRack();
    }, espera);
  }
  /** `[ICR.PB.4]` La cola dijo «preconteo»: no tengo la bodega reservada y cuento después del corte. */
  readonly esperaElCorte = signal(false);
  private corteTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly soltarCorteAlSalir = this.destroyRef.onDestroy(() => { if (this.corteTimer) clearTimeout(this.corteTimer); });
  /** Guarda si espero el corte y (re)arma la vuelta a pedir. */
  private esperarElCorte(estado: string | null) {
    if (this.corteTimer) { clearTimeout(this.corteTimer); this.corteTimer = null; }
    const espera = esperaDelCorte(estado);
    this.esperaElCorte.set(espera !== null);
    if (espera === null) return;
    this.corteTimer = setTimeout(() => {
      this.corteTimer = null;
      if (this.esperaElCorte() && !this.rackActual() && !this.pidiendoRack() && this.sessionActive()) this.pedirRack();
    }, espera);
  }
  /** Racks ocupados a los que me puedo unir cuando la cola no tiene libres (§4.6). */
  readonly puedoUnirme = signal<{ aisle_id: string | null; code: string; holder: string | null }[]>([]);

  // ── ⭐⭐ `[ICR.Z1.16]` AYUDA AUTOMÁTICA POR NIVELES (decisión 22) ─────────────────────────────────
  //
  // Sin anaquel libre, la cola le da sola a quien quedó libre la mitad superior de los niveles
  // pendientes de un anaquel tomado. Quien ayuda cuenta con la misma pantalla: su «anaquel» es el de
  // la ayuda, y la tira marca de quién es cada nivel. A la dueña se le avisa con una ventana.

  /** La ayuda que estoy dando (`null` = cuento mi propio anaquel o no tengo nada). */
  readonly ayudaActual = signal<AyudaDeLaCola | null>(null);
  /** El reparto del anaquel actual: mis niveles y los de los demás. `null` = sin partir. */
  readonly reparto = computed(() => this.rackActual()?.reparto ?? null);
  /** La tira sin los niveles de otra persona: lo que YO cuento y lo que «Terminé» me pregunta. */
  readonly tiraMia = computed(() => this.tira().filter((n) => !duenoAjenoDelNivel(n.bin_id, this.reparto())));
  /** [ICR.FL.D4] Mis niveles de este anaquel que siguen sin contar (ni producto ni «vacío»). */
  readonly nivelesSinContar = computed(() => this.tiraMia().filter((n) => n.estado === 'pendiente').length);
  /** Quién(es) siguen contando en mi anaquel («Pedro», «Pedro y Ana»); `null` = nadie. */
  readonly conAyudaDe = computed(() => {
    const nombres = (this.reparto()?.otros ?? []).filter((o) => !o.cerrado).map((o) => o.nombre);
    return nombres.length ? nombres.join(' y ') : null;
  });
  /** «Ayuda en TC06: niveles 4 y 5 (Laura cuenta del 1 al 3)», para la ventana y el ancla. */
  readonly textoAyuda = computed(() => { const a = this.ayudaActual(); return a ? textoDeAyuda(a) : null; });
  readonly primerPasoAyuda = computed(() => { const a = this.ayudaActual(); return a ? primerPasoDeAyuda(a) : null; });
  /** De quién es el nivel que se acaba de escanear en la ventana, si no es mío. */
  readonly etiquetaDeOtro = signal<string | null>(null);
  /**
   * Los avisos «Te ayuda Pedro con…» ya cerrados en esta sesión. En memoria a propósito: esta pantalla
   * no guarda estado en el equipo (`[ICR.T0]`); al recargar, el aviso vigente se vuelve a mostrar una vez.
   */
  private readonly avisosVistos = signal<ReadonlySet<string>>(new Set());
  /** Los avisos a la dueña que faltan por mostrar. */
  readonly avisosAyuda = computed(() => (this.anaquelPorConfirmar() ? [] : avisosNuevos(this.rackActual(), this.avisosVistos())));
  readonly escaneoEnAviso = signal('');

  /** «Entendido» (o un escaneo) cierra el aviso; un escaneo además se atiende como siempre. */
  entendiAviso() {
    const llaves = this.avisosAyuda().map((a) => a.llave);
    const vistos = new Set([...this.avisosVistos(), ...llaves]);
    this.avisosVistos.set(vistos);
    const leido = this.escaneoEnAviso().trim();
    this.escaneoEnAviso.set('');
    if (leido) { this.code.set(leido); void this.onCodeEnter(); return; }
    this.focusCode();
  }

  @ViewChild('ayudaDialog') ayudaDialog?: ElementRef<HTMLDialogElement>;
  @ViewChild('ayudaEscaneo') ayudaEscaneo?: ElementRef<HTMLInputElement>;
  /** El aviso a la dueña como dialog nativo modal; el lector sigue mandando (su campo tiene el foco). */
  private readonly abrirAvisoDeAyuda = effect(() => {
    const abierta = this.avisosAyuda().length > 0;
    untracked(() => setTimeout(() => {
      const d = this.ayudaDialog?.nativeElement;
      if (!d) return;
      if (abierta && !d.open) { try { d.showModal(); } catch { /* sin soporte */ } this.ayudaEscaneo?.nativeElement?.focus(); }
      if (!abierta && d.open) d.close();
    }, 0));
  });

  /**
   * Cada 20 s, sin tocar la cola, el teléfono pregunta si alguien le ayuda (dueña) o si el anaquel ya
   * pasó a su nombre (quien ayuda, cuando la dueña terminó primero). Sólo con anaquel y con señal.
   */
  private readonly vigilarReparto = (() => {
    const t = setInterval(() => {
      const id = this.selectedFolioId();
      const r = this.rackActual();
      if (!id || !r?.aisle_id || !this.sessionActive() || !this.offline.online() || this.anaquelPorConfirmar()) return;
      this.svc.rackReparto(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (x) => {
          const ahora = this.rackActual();
          if (!x.lista || !ahora || ahora.aisle_id !== r.aisle_id || ahora.pass !== r.pass) return;
          if (x.rack && x.rack.aisle_id === ahora.aisle_id && x.rack.pass === ahora.pass) {
            // Es mío (o pasó a mi nombre): conservo la tira que ya tenía, con el reparto nuevo.
            this.ayudaActual.set(null);
            this.rackActual.set({ ...ahora, reparto: x.reparto ?? undefined });
          } else if (x.ayuda && x.ayuda.aisle_id === ahora.aisle_id && x.ayuda.pass === ahora.pass) {
            this.ayudaActual.set(x.ayuda);
            this.rackActual.set({ ...ahora, reparto: repartoDeLaAyuda(x.ayuda) });
          }
        },
        error: () => { /* best-effort: el siguiente intento vuelve a preguntar */ },
      });
    }, 20_000);
    this.destroyRef.onDestroy(() => clearInterval(t));
    return t;
  })();

  /** `[ICR.M13]` Los productos que alguien más ya había contado. Viene del sincronizador. */
  readonly avisos = this.offline.avisosDeCaptura;
  limpiarAvisos() { this.offline.limpiarAvisos(); }

  /** `[ICR.M33]` Cuál aviso está sumando ahora (para no permitir dos toques). */
  readonly sumando = signal<string | null>(null);

  /** `[ICR.Z1.14]` Qué captura se está deshaciendo (para no permitir dos toques). */
  readonly deshaciendo = signal<string | null>(null);

  /**
   * ⭐⭐ `[ICR.Z1.14]` **Deshacer la última captura de un renglón.** Reemplaza al «Borrar» de
   * `[ICR.M37]`, que capturaba 0: con la suma por defecto, un 0 ya no borra nada, y además
   * borrar no es contar cero. Si la captura no ha subido, se quita de la cola (nunca existió para
   * el folio); si ya subió, se encola un `undo_of` y el servidor la saca de la suma (append-only).
   */
  async deshacerUltima(f: FilaDelFeed) {
    const ultima = f.ultima;
    if (!ultima || this.deshaciendo()) return;
    this.deshaciendo.set(ultima.scan_uuid);
    try {
      const quitada = await this.offline.quitarSiNoSubio(ultima.scan_uuid);
      if (!quitada) {
        await this.offline.queueScan({
          scan_uuid: this.offline.newScanUuid(),
          count_id: ultima.count_id,
          product_id: ultima.product_id,
          barcode: ultima.product_id ? null : ultima.barcode,
          quantity: ultima.cantidad,
          unit: ultima.unit,
          aisle_id: ultima.aisle_id,
          capture_pass: ultima.capture_pass,
          undo_of: ultima.scan_uuid,
        });
      }
      this.capturasPropias.update((cs) => cs.map((c) => (c.scan_uuid === ultima.scan_uuid ? { ...c, deshecha: true } : c)));
      this.toast.add({ severity: 'info', summary: `Deshecho: ${ultima.cantidad} ${palabraDeUnidad(ultima.unit, ultima.cantidad)}`.trim(), detail: ultima.nombre || ultima.sku || undefined });
      // ⛔ `[ICR.PB.4]` (segunda auditoría) El foco vuelve ANTES de subir: con mala señal el `flush` tarda, y mientras
      // tanto el siguiente escaneo caía en el botón. Lo deshecho ya está en la cola del equipo; subirlo no lo cambia.
      this.focusCode();
      if (!quitada) {
        const res = await this.offline.flush();
        if (res.synced) this.refreshProgress();
        if (res.discarded || res.rejected) this.refreshDiscarded();
      }
      this.refrescarResumen();
      // (tercera revisión a ciegas, 6) Lo deshecho sale de «Falta que hagas algo» en el momento: la bandeja seguía
      // preguntando «¿Cuál era?» por una fila que ya no estaba, o que la persona acababa de deshacer.
      this.refreshAmbiguos();
      this.refreshDiscarded();
    } catch {
      this.toast.add({ severity: 'warn', summary: 'No se pudo deshacer', detail: 'Inténtalo de nuevo.' });
    } finally {
      this.deshaciendo.set(null);
      // ⛔ `[ICR.MOVIL.1]` El foco vuelve al campo del lector: el botón «Deshacer» se lo llevaba y el SIGUIENTE escaneo
      // se perdía sin aviso (medido en Playwright a 360-844 px; el lector es un teclado y el campo tiene inputmode=none).
      this.focusCode();
    }
  }

  /**
   * `[ICR.Z1.14]` La identidad que se está corrigiendo: la siguiente captura manda `replace` y
   * deja el renglón en ESE número. `null` = lo normal: la captura suma.
   */
  readonly corrigiendo = signal<FilaDelFeed | null>(null);

  /**
   * `[ICR.M37]` **Corregir** = volver a dejar el producto en el campo, listo para teclear la
   * cantidad buena. ⭐ `[ICR.Z1.14]` Desde que la captura suma, corregir es EXPLÍCITO: la
   * siguiente captura viaja como `replace` y reemplaza lo que llevabas en ese anaquel.
   */
  corregirDelFeed(e: FilaDelFeed) {
    // ⛔ `[ICR.13+13.O5]` (D3) En un 13+13 no se corrige (el botón no se pinta; esto es por si llega por otro lado).
    if (this.esTrece()) return;
    this.corrigiendo.set(e);
    this.preguntaDobleToque.set(null);
    this.preguntaCantidad.set(null);
    this.code.set(e.base.barcode || e.base.sku || '');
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
        // `[ICR.Z1.14]` Manda el TOTAL: tiene que reemplazar, no sumarse (12 + 6 + 18 = 36).
        capture_kind: 'replace',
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
    this.router.navigate(['/almacen']);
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
   * ⛔ `[EA.1.5]` Lo anotado «sin nombre» ya lo guardó el servidor y lo nombra el supervisor: no es algo que falte que
   * haga el contador. Antes contaba en «Falta que hagas algo», en «NO suben solas» y en «así como están, no entran
   * al folio». Se separa: lo que pide elegir entre candidatos sigue pidiéndolo; lo sin nombre se dice en una línea.
   */
  readonly esAmbiguoSinNombre = esAmbiguoSinNombre;
  readonly ambiguosSinNombre = computed(() => this.ambiguos().filter((a) => esAmbiguoSinNombre(a)));
  readonly porElegir = computed(() => this.ambiguos().filter((a) => !esAmbiguoSinNombre(a)));
  readonly textoSinNombre = computed(() => textoDeSinNombre(this.ambiguosSinNombre().length));
  /** `[ICR.T0]` Escaneos detenidos porque el código es de otra unidad (409 `UNIDAD_NO_DECLARADA`). */
  readonly faltaUnidad = signal<CapturaConNombre[]>([]);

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
    /** `[EA.1.5]` Anotadas sin nombre: ya las guardó el servidor y las nombra el supervisor (no esperan al contador). */
    sinNombre: number;
    /** `[ICR.T0]` De las pendientes, las guardadas sin fase: suben en cuanto se lea la fase. */
    sinFase: number;
    /** `[ICR.T0]` Las que el servidor rechazó. Ni «subidas» ni «se suben solas». */
    rechazadas: number;
    enServidor?: number;
    /** `[ICR.T0]` No se mandan: hay una más nueva del mismo producto. */
    reemplazadas: number;
    subidas: number;
  } | null>(null);

  /**
   * `[ICR.M43]` Los pendientes, uno por uno. Sale del CRUCE 1 del protocolo de auditoría:
   * una cifra publicada que no se puede recorrer deja a la persona sabiendo que algo falta y
   * sin saber qué — y con eso no puede decidir si espera la señal o va a buscarla.
   */
  readonly pendientesVisibles = signal<{ scan_uuid: string; quantity: number; barcode: string | null; product_id: string | null; nombre: string | null }[]>([]);

  verPendientes() {
    if (this.pendientesVisibles().length) { this.pendientesVisibles.set([]); return; }
    const id = this.selectedFolioId();
    if (!id) return;
    this.offline.pendingFor(id)
      .then((ps) => this.pendientesVisibles.set(ps.map((p) => ({
        scan_uuid: p.scan_uuid, quantity: p.quantity, barcode: p.barcode ?? null, product_id: p.product_id ?? null,
        // [ICR.Z1.3] Nunca un UUID en pantalla: el nombre que este teléfono conoce de esa captura.
        nombre: this.capturasPropias().find((c) => c.scan_uuid === p.scan_uuid)?.nombre ?? null,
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
    // `[ICR.Z1.25]` Cada cambio de lo anotado se guarda en el teléfono (sólo del folio ya cargado).
    effect(() => {
      const id = this.selectedFolioId();
      const cs = this.capturasPropias();
      if (id && this.anotadoCargadoDe === id) guardarAnotadoDelTelefono(id, untracked(() => this.auth.user()?.sub ?? null), cs);
    });
    /*
      ⭐ `[ICR.T0]` **Al recargar la sesión o los permisos, las rechazadas se reintentan solas.**
      Un 403 «no estás asignado» o «sesión sin usuario» se arregla del lado del servidor; cuando
      el token o el mapa de permisos cambian es justo el momento en que la causa pudo irse. La
      primera corrida sólo registra el estado de partida (no es un cambio).
    */
    let primera = true;
    effect(() => {
      this.auth.token();
      this.permisos.estado();
      this.permisos.hasExplicit(Permission.COMMERCIAL_INVENTORY_CONTAR);
      untracked(() => {
        if (primera) { primera = false; return; }
        void this.reintentarRechazadas('sesion');
      });
    });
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
    // `[ICR.Z1.33]` Mientras esta pantalla está abierta, la app NO se recarga sola para tomar una versión
    // nueva: en el teléfono «oculta» es bloquear la pantalla o abrir la cámara, y el 2-dic en Yurécuaro
    // cada despliegue recargaba a todos los contadores a media cuenta. La versión llega al salir del conteo.
    const soltarRecarga = bloquearRecargaAutomatica('conteo-de-inventario');
    // ⛔ `salir()` va SIEMPRE: si el marco no vuelve, la persona se queda sin navegación en
    // cualquier pantalla a la que vaya después.
    this.destroyRef.onDestroy(() => { soltarRecarga(); this.stopScan(); this.focus.stop(); this.focus.salir(); this.stopPeriodicFlush(); });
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
    const onVisibility = () => {
      if (document.hidden) { onHidden(); return; }
      this.flushInterruption('visibility');
      // ⭐ [ICR.FL.6] Al volver, la pantalla se vuelve a mantener encendida (el sistema suelta el
      // candado al ocultarse) y el cursor vuelve a donde se estaba: la cantidad si había producto, si no el escaneo.
      if (this.sessionActive()) { void this.mantenerPantalla(); this.volverAlPaso(); }
    };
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
      this.soltarPantalla();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onHidden);
      window.removeEventListener('beforeunload', onBeforeUnload);
      this.appStateHandle?.remove();
    });
  }

  /**
   * ⭐ [ICR.FL.6] Mientras se cuenta, la pantalla no se apaga sola (Screen Wake Lock). En La Piedad
   * (8-dic) casi la mitad de las pausas de 2 a 10 min tenían dentro una pantalla apagada o una salida
   * de la app. Sin soporte o sin permiso, no pasa nada: se cuenta igual.
   */
  /** `[ICR.FL.S7]` El aviso «TC06 · nivel 2 de 5» sale abajo: con el producto ya en la mano tapaba «Anotar». Se quita solo. */
  private avisoDeNivelPuesto = false;
  private readonly quitarAvisoDeNivel = effect(() => {
    if (!this.resolved() || !this.avisoDeNivelPuesto) return;
    this.avisoDeNivelPuesto = false;
    untracked(() => this.toast.clear());
  });
  private readonly pantallaEncendida = effect(() => {
    if (this.sessionActive()) untracked(() => void this.mantenerPantalla());
    else untracked(() => this.soltarPantalla());
  });
  private candadoPantalla: { release(): Promise<void>; addEventListener?(t: string, f: () => void): void } | null = null;
  private async mantenerPantalla(): Promise<void> {
    try {
      type Candado = { release(): Promise<void>; addEventListener?(t: string, f: () => void): void };
      const wl = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<Candado> } }).wakeLock;
      if (!wl || document.visibilityState !== 'visible' || this.candadoPantalla) return;
      const c = await wl.request('screen');
      this.candadoPantalla = c;
      c.addEventListener?.('release', () => { if (this.candadoPantalla === c) this.candadoPantalla = null; });
    } catch { /* sin soporte o sin permiso */ }
  }
  private soltarPantalla(): void {
    const c = this.candadoPantalla;
    this.candadoPantalla = null;
    try { void c?.release(); } catch { /* ya suelto */ }
  }
  /** [ICR.FL.6] Al volver a la app, el cursor regresa al paso en que estaba la persona. */
  private volverAlPaso(): void {
    if (this.scanning() || this.anaquelPorConfirmar() || this.submitting()) return;
    if (this.resolved()) {
      setTimeout(() => { const el = this.qtyInput?.nativeElement?.querySelector('input') as HTMLInputElement | null; el?.focus(); }, 50);
      return;
    }
    this.focusCode();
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

  /**
   * ⭐ `[ICR.Z1.20]` La etiqueta del anaquel con la CÁMARA (sin lector). La ventana modal deja la
   * página inerte, así que se cierra mientras la cámara lee; lo leído se valida como si lo hubiera
   * tecleado el lector, y si no confirma (o se cancela) la ventana vuelve a abrirse con su aviso.
   */
  readonly camaraParaEtiqueta = signal(false);
  etiquetaConCamara() {
    this.camaraParaEtiqueta.set(true);
    this.cambioDialog?.nativeElement?.close();
    void this.startScan();
  }
  private reabrirVentanaDeAnaquel() {
    const d = this.cambioDialog?.nativeElement;
    if (this.anaquelPorConfirmar() && d && !d.open) {
      try { d.showModal(); } catch { /* sin soporte */ }
      this.etiquetaInput?.nativeElement?.focus();
    }
  }

  private onScanned(raw: string) {
    if (this.camaraParaEtiqueta()) {
      this.camaraParaEtiqueta.set(false);
      this.stopScan();
      this.etiquetaEscaneada.set(raw.trim());
      this.reabrirVentanaDeAnaquel();
      this.alEscanearEnLaVentana();
      return;
    }
    this.code.set(raw.trim());
    this.stopScan();
    // ⛔ [ICR.Z1.3] La etiqueta de un nivel cambia de nivel: nunca se busca como producto.
    if (this.atenderEtiqueta(raw)) return;
    // [ICR.FL.2] Se leyó un PRODUCTO con la cámara: al anotarlo, la cámara se abre sola para el siguiente.
    this.camaraSeguida = true;
    this.resolveCode();
    setTimeout(() => {
      const el = this.qtyInput?.nativeElement?.querySelector('input') as HTMLInputElement | null;
      el?.focus(); el?.select();
    }, 60);
  }

  /** [ICR.FL.2] Lo leído con la cámara abre la cámara para el siguiente producto, hasta que la persona la cierra. */
  private camaraSeguida = false;
  /** [ICR.FL.2] «Cancelar» (o Esc) en la cámara: la persona la cierra, y deja de abrirse sola. */
  cerrarCamara() {
    const eraEtiqueta = this.camaraParaEtiqueta();
    this.camaraSeguida = false;
    this.stopScan();
    if (!eraEtiqueta) this.focusCode();
  }

  stopScan() {
    this.scanning.set(false);
    detenerLector(this.controls);
    this.controls = undefined;
    this.reader = undefined;
    // `[ICR.Z1.20]` Cancelar la cámara de la etiqueta regresa a la ventana del anaquel.
    if (this.camaraParaEtiqueta()) { this.camaraParaEtiqueta.set(false); this.reabrirVentanaDeAnaquel(); }
  }

  /** `[EA.1.5]` (EA-C3) Si la lista de folios llegó: mientras no, «No tienes folios» sería afirmar lo que no se sabe. */
  readonly foliosEstado = signal<'cargando' | 'listo' | 'fallo'>('cargando');
  reintentarFolios() { this.loadFolios(); }
  private loadFolios() {
    this.foliosEstado.set('cargando');
    // Solo los folios que me tocan: asignado como contador, o folios sin
    // contadores asignados (modo abierto). El backend ya aplica esa regla.
    this.svc.myCountingFolios()
      .pipe(timeout(10_000), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (open: InventoryCount[]) => {
          this.foliosEstado.set('listo');
          // `[ICR.T0]` La cola sabe qué folios siguen abiertos para la persona: una rechazada de un
          // folio que salió de esta lista se descarta antes de reintentarse sola.
          this.offline.declararFoliosAbiertos(open.map((c) => c.id));
          this.folios.set(open.map((c) => ({
            id: c.id,
            // `[ICR.T0]` El folio por su nombre, para el aviso de capturas que esperan su fase.
            folio: c.folio,
            // `[ICR.M3]` Hace falta para traer los racks de ESE almacén.
            warehouse_id: c.warehouse_id,
            // `[ICR.13+13.O5]` (D3) El método del folio: decide si se enseña «Corregir».
            method: c.method ?? null,
            // `[ICR.PB.4d]` Un 13+13 abierto ('open') está en preconteo: decide la unidad por defecto.
            status: (c as { status?: string | null }).status ?? null,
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
            // `[ICR.Z1.25]` Lo anotado en este teléfono y, si la jornada seguía activa, retomarla.
            this.retomarFolio(open[0].id);
            // `[ICR.M8b]` El rack NO se pide acá: entrar a la pantalla no es estar contando, y
            // pedirlo lo bloquearía a nombre de alguien que todavía no empezó — dejando al resto
            // del equipo sin ese rack. Se pide al iniciar la jornada (`startCount`).
          }
        },
        error: () => this.foliosEstado.set('fallo'),
      });
  }

  onFolioChange() {
    this.capturasPropias.set([]);
    // ⛔ `[ICR.UI.18]` Esperar el corte es de ESE folio: arrastrado, plegaba el campo en otro donde sí se cuenta.
    this.esperarElCorte(null);
    // `[ICR.UI.8][ICR.Z1.14]` Lo pendiente de ESTE folio no se arrastra al siguiente.
    this.anaquelPorConfirmar.set(null);
    // `[ICR.Z1.3]` El nivel y la ventana de niveles son del anaquel de ESTE folio.
    this.nivelActual.set(null);
    this.preguntaNiveles.set(null);
    this.noSeGuardo.set(false);
    this.avisoAlCerrar.set(null);
    this.corrigiendo.set(null);
    this.preguntaDobleToque.set(null);
    this.preguntaCantidad.set(null);
    this.preguntaCierre.set(null);
    this.confirmandoVacio.set(false);
    this.vaciarCodigo(); this.textoCantidad.set('');
    this.resolved.set(null); this.notFound.set(false);
    // `[ICR.R5c]` La espera del catálogo es de ESE folio.
    this.esperandoCatalogo.set(false);
    this.contarConSenal.set(false);
    this.sessionActive.set(false);
    this.justFinishedPass.set(null);
    this.focus.stop();
    // `[ICR.M5]` El temporizador NO se apaga al cambiar de folio: la cola es de todos los
    // folios, y lo que quedó sin subir del anterior tiene que seguir subiendo.
    // `[ICR.T0]` El avance del folio anterior no es el de éste: se suelta hasta que llegue
    // la lectura nueva («—»), en vez de mostrar cifras ajenas.
    this.progress.set(null);
    this.progresoFallo.set(false);
    // `[ICR.T0]` La fase leída del folio anterior no sirve para éste.
    this.progresoLeidoEn = null;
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
    const id = this.selectedFolioId();
    if (id) this.retomarFolio(id);
  }

  /**
   * ⭐⭐ `[ICR.Z1.25]` Edgar, prueba de campo 2-dic: *«se cierra y muchas veces regresa a "iniciar
   * conteo"»*. Al entrar a un folio: (1) se recarga la lista de lo anotado en ESTE teléfono por esta
   * persona; (2) si el SERVIDOR dice que su jornada sigue activa en la vuelta actual, se retoma sola
   * (`startCount` es idempotente y la cola le devuelve el anaquel que ya tenía). La fase y el
   * anaquel siguen saliendo del servidor (`[ICR.T0]`); el teléfono sólo guarda la lista.
   */
  private anotadoCargadoDe: string | null = null;
  private retomarFolio(id: string): void {
    const uid = this.auth.user()?.sub ?? null;
    this.capturasPropias.set(leerAnotadoDelTelefono(id, uid));
    this.anotadoCargadoDe = id;
    // ⭐ `[ICR.13+13.E4]` Lo guardado de antes pudo quedar con el código como nombre: se completa en cuanto se pueda.
    this.identificarLoAnotado(true);
    // ⛔ `[ICR.Z1.31]` `GET :id/sessions` exige SUPERVISAR: al contador le daba 403 (Yurécuaro 2-dic) y nunca
    //    retomaba. La señal es del teléfono: si ESTA persona ya anotó en este folio aquí, estaba contando.
    //    `startCount` es idempotente (el servidor reabre su jornada y la cola le devuelve su anaquel).
    if (!uid || !this.offline.online()) return;
    if (this.capturasPropias().length > 0 && this.selectedFolioId() === id && !this.sessionActive() && !this.starting()) this.startCount();
  }

  startCount() {
    const id = this.selectedFolioId();
    if (!id) return;
    // ⭐ `[ICR.R5c]` (D42) Sin señal y sin catálogo no se empieza: no se reconocería ni un código.
    if (this.pasoAlEmpezarAhora() === 'no_empezar') {
      this.toast.add({ severity: 'warn', summary: 'Sin señal y sin catálogo', detail: 'Conéctate para bajar el catálogo antes de empezar.' });
      return;
    }
    this.starting.set(true);
    this.contarConSenal.set(false);
    this.svc.inventoryStartSession(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          // ⭐ `[ICR.R5c]` (D42, Edgar 2026-12-16) Primero el catálogo: la jornada y su anaquel llegan cuando está listo.
          //    Antes salían a la vez y se podía contar sin catálogo; si después se iba la señal, nada se reconocía
          //    (Yurécuaro §1b-2). Lo que ya está en el teléfono sirve desde ya.
          this.esperandoCatalogo.set(true);
          this.prefetchCatalog();
          this.avanzarAlEmpezar();
        },
        error: (e) => {
          this.starting.set(false);
          this.toast.add({ severity: 'warn', summary: 'No se pudo iniciar', detail: e?.error?.message });
        },
      });
  }

  /** `[ICR.R5c]` La jornada empezó en el servidor y se espera el catálogo para entrar (D42). */
  readonly esperandoCatalogo = signal(false);
  /** `[ICR.R5c]` La persona eligió «Contar con señal» después de una descarga fallida. */
  readonly contarConSenal = signal(false);

  private pasoAlEmpezarAhora(): PasoAlEmpezar {
    return pasoAlEmpezar({
      online: this.offline.online(), catalogoLocal: this.catalogoLocal(),
      estado: this.catalogoEstado(), contarConSenal: this.contarConSenal(),
    });
  }

  /** `[ICR.R5c]` Obedece la regla: entra sólo con catálogo (o con «Contar con señal»); si no, dice qué falta. */
  private avanzarAlEmpezar() {
    if (!this.esperandoCatalogo()) return;
    const paso = this.pasoAlEmpezarAhora();
    if (paso === 'esperar') return;
    if (paso === 'no_empezar') {
      // Se fue la señal a media descarga: no se queda esperando algo que no va a llegar. «Iniciar» vuelve a intentarlo.
      this.esperandoCatalogo.set(false);
      this.starting.set(false);
      this.toast.add({ severity: 'warn', summary: 'Sin señal y sin catálogo', detail: 'Conéctate y toca «Iniciar conteo» otra vez.' });
      return;
    }
    if (paso === 'elegir') { this.starting.set(false); return; }
    this.esperandoCatalogo.set(false);
    this.entrarAContar();
  }

  /** `[ICR.R5c]` «Contar con señal»: la descarga falló y la persona sigue; con señal el servidor reconoce los códigos. */
  contarConSenalAhora() {
    this.contarConSenal.set(true);
    this.starting.set(true);
    this.avanzarAlEmpezar();
  }

  /** `[ICR.R5c]` Cada cambio de la descarga (o de lo medido en el teléfono) se vuelve a decidir mientras se espera. */
  private readonly alCambiarElCatalogo = effect(() => {
    const esperando = this.esperandoCatalogo();
    this.catalogoEstado();
    this.catalogoLocal();
    this.offline.online();
    if (esperando) untracked(() => this.avanzarAlEmpezar());
  });

  private entrarAContar() {
    this.starting.set(false);
    this.sessionActive.set(true);
    this.justFinishedPass.set(null);
    this.focus.start();
    this.refreshProgress();
    this.refreshDiscarded();
    this.startPeriodicFlush();
    // ⭐ `[ICR.M8b]` El rack llega solo al arrancar. Nadie lo pide, nadie lo elige.
    this.pedirRack();
    this.focusCode();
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
  /** [ICR.Z1.3] Confirmación de «Salir del conteo». */
  readonly confirmandoSalida = signal(false);

  async finishCount() {
    const id = this.selectedFolioId();
    if (!id) return;
    this.finishing.set(true);
    if (this.offline.pending() > 0 && this.offline.online()) {
      const res = await this.offline.flush();
      if (res.synced) this.refreshProgress();
        this.refrescarResumen();
      if (res.discarded || res.rejected) this.refreshDiscarded();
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

  /**
   * ⛔ `[ICR.T0]` **El error se maneja.** Antes no había rama `error` y la plantilla caía al
   * `?? 0`: un fallo de lectura se publicaba «0/0». Ahora el fallo se marca, la última lectura
   * buena se conserva (el aviso dice que no está al día) y el temporizador de 15 s la vuelve a
   * pedir sola mientras siga fallando — «Reintentar» queda sólo para quien no quiere esperar.
   * ⚠️ Una respuesta de OTRO folio (la persona cambió mientras viajaba) no se publica.
   */
  private refreshProgress() {
    const id = this.selectedFolioId();
    if (!id) return;
    this.svc.inventoryCountProgress(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          if (this.selectedFolioId() !== id) return;
          const antes = this.currentPass();
          this.progress.set(p);
          this.progresoFallo.set(false);
          this.progresoLeidoEn = Date.now();
          // `[ICR.T0]` Si el avance dice que el folio ya no admite conteos, la cola lo sabe: sus
          // rechazadas se descartan antes de reintentarse (el servidor contesta 403, no 409).
          const estado = String(p?.status ?? '');
          if (estado && !folioAdmiteConteo(estado)) this.offline.marcarFolioInactivo(id, estado);
          // ⭐ `[ICR.T0]` Lectura FRESCA: las capturas guardadas sin fase la toman ahora, y en el
          // feed dejan de decir «esperando la fase».
          const pass = p?.current_pass ?? null;
          const cambio = antes !== null && pass !== null && pass !== antes;
          void this.offline.asignarFase(id, pass).then((r) => {
            if (r.asignadas && pass !== null) this.feedTomaLaFase(id, pass);
            // `[ICR.T0]` La fase cambió mientras esperaban: la persona elige la vuelta (bandeja).
            if (r.cambio) this.refreshAmbiguos();
            if (r.descartadas) this.refreshDiscarded();
            // `[ICR.T0]` Una lectura buena es un disparador: si te agregaron al folio (no cambia
            // token ni permisos) el avance ya contesta. Cambió la fase: la segregación por vuelta
            // pudo dejar de aplicar. La espera creciente se respeta en los dos casos.
            return this.reintentarRechazadas(cambio ? 'fase' : 'avance');
          }).catch(() => { /* best-effort: el temporizador lo vuelve a intentar */ });
        },
        error: () => {
          if (this.selectedFolioId() !== id) return;
          this.progresoFallo.set(true);
        },
      });
  }

  /** `[ICR.T0]` Un toque: vuelve a pedir el avance (y con él la fase) sin esperar al temporizador. */
  reintentarAvance() {
    this.refreshProgress();
    this.pedirFaseDeOtrosFolios();
  }

  /** `[ICR.T0]` En el feed, las de ese folio que esperaban la fase dejan de decir «esperando la fase». */
  private feedTomaLaFase(countId: string, pass: number) {
    this.capturasPropias.update((cs) => cs.map((x) =>
      x.count_id === countId && x.capture_pass === null ? { ...x, capture_pass: pass } : x));
  }

  /** `[ICR.T0]` ¿Las capturas que esperan fase son de ESTE folio? Si son de otro, no se pide éste. */
  private esperanFaseEnEsteFolio(): boolean {
    const id = this.selectedFolioId();
    return !!id && (this.offline.esperandoFasePorFolio()[id] ?? 0) > 0;
  }

  /** `[ICR.T0]` Folios cuyo avance ya se está pidiendo: una petición por folio a la vez. */
  private readonly pidiendoFaseDe = new Set<string>();

  /**
   * ⭐ `[ICR.T0]` **Las capturas sin fase de OTRO folio** (no el que está en pantalla): se pide el
   * avance de cada folio que tenga capturas esperando y se les asigna SU fase. Si el avance dice que
   * el folio ya no está activo —o no contesta y el folio ya no está en la lista de folios abiertos—,
   * pasan a `descartado`, visibles.
   */
  private pedirFaseDeOtrosFolios() {
    if (!this.offline.online()) return;
    const seleccionado = this.selectedFolioId();
    for (const id of Object.keys(this.offline.esperandoFasePorFolio())) {
      if (id === seleccionado || this.pidiendoFaseDe.has(id)) continue;
      this.pidiendoFaseDe.add(id);
      this.svc.inventoryCountProgress(id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (p) => {
            const estado = String(p?.status ?? '');
            if (estado && !folioAdmiteConteo(estado)) this.offline.marcarFolioInactivo(id, estado);
            void this.offline.asignarFase(id, p?.current_pass ?? null)
              .then((r) => {
                if (r.asignadas && p?.current_pass) this.feedTomaLaFase(id, p.current_pass);
                if (r.asignadas) this.retrySync();
              })
              .catch(() => { /* best-effort */ })
              .finally(() => this.pidiendoFaseDe.delete(id));
          },
          error: () => {
            // Sin respuesta: sólo se descarta si la pantalla YA sabe que el folio no está activo.
            void this.offline.asignarFase(id, null)
              .catch(() => { /* best-effort */ })
              .finally(() => this.pidiendoFaseDe.delete(id));
          },
        });
    }
  }

  /** `[ICR.T0]` Para el aviso: cuántas esperan su fase, nombradas por folio (nunca un id). */
  readonly avisosDeFase = computed(() =>
    Object.entries(this.offline.esperandoFasePorFolio()).map(([id, n]) => ({
      id, n, folio: this.folios().find((f) => f.id === id)?.folio ?? null,
    })));

  /**
   * ⭐ `[ICR.T0]` **Reintentar las rechazadas cuando la causa pudo cambiar**, y refrescar lo que
   * la pantalla muestra. Lo llaman los eventos (sesión, fase, rack) y el botón «Reenviar».
   */
  private reintentarRechazadas(causa: CausaDeReintento, scanUuids?: string[], desdeSuFila = false) {
    if (!this.offline.online()) return Promise.resolve();
    return this.offline.reintentarRechazadas(causa, scanUuids, { desdeSuFila })
      .then((res) => {
        if (res.synced) this.refreshProgress();
        this.refrescarResumen();
        this.refreshDiscarded();
        if (res.ambiguous) this.refreshAmbiguos();
      })
      .catch(() => { /* best-effort: el temporizador las vuelve a intentar */ });
  }

  /**
   * `[ICR.T0]` «Reenviar» en UN toque: todas las rechazadas (o sólo una). El foco vuelve al
   * código, que es el siguiente paso: seguir contando.
   */
  reenviar(scanUuids?: string[], desdeSuFila = false) {
    if (this.reenviando()) return;
    this.reenviando.set(true);
    // «Reenviar las N» manda las que se reintentan solas; las `solo_manual` (segregación, o
    // reemplazadas por una captura más nueva) sólo salen una por una, con su advertencia.
    const lista = scanUuids ?? this.rechazadas().filter((r) => !r.solo_manual).map((r) => r.scan_uuid);
    void this.reintentarRechazadas('manual', lista, desdeSuFila).finally(() => {
      this.reenviando.set(false);
      this.focusCode();
    });
  }

  /** `[ICR.T0]` Las del folio cerrado también se pueden reenviar: antes de T0 aquí caían otras causas. */
  reenviarDescartadas() {
    this.reenviar(this.discarded().map((d) => d.scan_uuid));
  }

  /** Lo que el servidor no aceptó: el folio cerrado (`discarded`) y `[ICR.T0]` las rechazadas. */
  private refreshDiscarded() {
    const id = this.selectedFolioId();
    if (!id) { this.discarded.set([]); this.descartadasPorSupervisor.set([]); this.rechazadas.set([]); return; }
    this.offline.discardedFor(id).then((d) => {
      this.discarded.set(d.filter((x) => !x.descartada_por_supervisor));
      this.descartadasPorSupervisor.set(d.filter((x) => !!x.descartada_por_supervisor));
    }).catch(() => { /* best-effort */ });
    this.offline.rechazadasFor(id).then((r) => this.rechazadas.set(r)).catch(() => { /* best-effort */ });
  }

  /** `[ICR.M10]` Refresca los escaneos que esperan que alguien elija el producto. */
  private refreshAmbiguos() {
    const id = this.selectedFolioId();
    if (!id) { this.ambiguos.set([]); this.faltaUnidad.set([]); return; }
    // ⭐ `[ICR.Z1.17]` Antes de pintar la bandeja: ¿el supervisor ya les puso nombre? (sale de la bandeja y se dice).
    this.offline.consultarNombradasPorElSupervisor(id)
      .catch(() => 0)
      .then(() => this.offline.ambiguousFor(id))
      .then((a) => this.ambiguos.set(a))
      .catch(() => { /* best-effort */ });
    // `[ICR.T0]` Las que esperan que se diga la unidad viven en la misma familia: esperan a una persona.
    this.offline.faltaUnidadFor(id).then((u) => {
      this.faltaUnidad.set(u);
      this.traerUnidadesQueFaltan(id, u);
    }).catch(() => { /* best-effort */ });
    // `[ICR.T0]` Las que esperan que se elija la vuelta (la fase cambió mientras esperaban).
    this.offline.faseCambioFor(id).then((c) => this.faseCambio.set(c)).catch(() => { /* best-effort */ });
  }

  /**
   * `[ICR.T0]` `falta_unidad` sin las unidades del servidor: se piden a la ficha del producto
   * (`resolve`), que trae `units_available`. ⚠️ El catálogo descargado del folio NO guarda unidades
   * (`[ICR.M33]`), así que sin red no hay de dónde sacarlas: la bandeja lo dice.
   */
  readonly unidadesDelServidor = signal<Record<string, { unit: string; factor: number | null }[]>>({});

  private traerUnidadesQueFaltan(countId: string, filas: CapturaConNombre[]) {
    if (!this.offline.online()) return;
    for (const u of filas) {
      if ((u.unidades_posibles ?? []).length || this.unidadesDelServidor()[u.scan_uuid]) continue;
      const codigo = u.barcode ?? '';
      if (!codigo && !u.product_id) continue;
      this.svc.resolveInventoryProduct(codigo, { countId, productId: u.product_id })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (p) => {
            const ops = (p?.units_available ?? [])
              .filter((x) => !!x?.unit)
              .map((x) => ({ unit: x.unit, factor: typeof x.factor === 'number' && x.factor > 0 ? x.factor : null }));
            this.unidadesDelServidor.update((m) => ({ ...m, [u.scan_uuid]: ops }));
          },
          error: () => { /* sin unidades: la bandeja dice que avise al supervisor */ },
        });
    }
  }

  /** `[ICR.T0]` Las unidades para elegir: las que mandó el 409, o las de la ficha del producto. */
  unidadesPara(u: CapturaConNombre): { unit: string; factor: number | null }[] {
    const delRechazo = u.unidades_posibles ?? [];
    return delRechazo.length ? delRechazo : (this.unidadesDelServidor()[u.scan_uuid] ?? []);
  }

  /** `[ICR.T0]` Capturas que esperan que la persona elija la vuelta. */
  readonly faseCambio = signal<CapturaConNombre[]>([]);

  /** `[ICR.T0]` Agrupadas por «iba en X, ahora va en Y»: una decisión por grupo, no por captura. */
  readonly gruposFaseCambio = computed(() => {
    const grupos = new Map<string, { vista: number; nueva: number; scanUuids: string[] }>();
    for (const c of this.faseCambio()) {
      const vista = c.fase_vista ?? 0;
      const nueva = c.fase_propuesta ?? 0;
      if (!vista || !nueva) continue;
      const llave = vista + '>' + nueva;
      const g = grupos.get(llave) ?? { vista, nueva, scanUuids: [] };
      g.scanUuids.push(c.scan_uuid);
      grupos.set(llave, g);
    }
    return [...grupos.values()];
  });

  /** ⭐ `[ICR.T0]` Un toque: las capturas van a la vuelta elegida y suben. El foco vuelve al código. */
  mandarAVuelta(scanUuids: string[], vuelta: number) {
    this.offline.elegirVuelta(scanUuids, vuelta)
      .then(() => { this.refreshAmbiguos(); return this.offline.flush(); })
      .then((res) => {
        if (res.synced) this.refreshProgress();
        this.refrescarResumen();
        if (res.discarded || res.rejected) this.refreshDiscarded();
        if (res.ambiguous) this.refreshAmbiguos();
      })
      .catch(() => { /* best-effort: quedan con su vuelta y el temporizador las sube */ })
      .finally(() => this.focusCode());
  }

  /**
   * ⭐ `[ICR.T0]` La persona dijo en qué unidad contó: un toque, y la captura vuelve a subir con el
   * MISMO `scan_uuid` y esa unidad. El foco vuelve al código: lo siguiente es seguir contando.
   */
  elegirUnidad(scanUuid: string, unit: string) {
    this.offline.declararUnidad(scanUuid, unit)
      .then(() => { this.refreshAmbiguos(); return this.offline.flush(); })
      .then((res) => {
        if (res.synced) this.refreshProgress();
        this.refrescarResumen();
        this.refreshAmbiguos();
        if (res.discarded || res.rejected) this.refreshDiscarded();
      })
      .catch(() => { /* best-effort: queda pendiente y el temporizador la sube */ })
      .finally(() => this.focusCode());
  }

  /**
   * `[ICR.M10]` La persona dijo cuál de los candidatos contó: la captura vuelve a la cola con
   * ese `product_id` y se reenvía. Conserva su `scan_uuid`, así que no puede duplicar.
   */
  /**
   * ⭐ `[ICR.T0]` **El código no casó con ningún producto** (404 «Sin producto para el código»):
   * la captura está en la bandeja de ambiguos SIN candidatos. Un toque abre la búsqueda (con el
   * foco ya en el campo), se escribe nombre o SKU, y elegir reenvía la captura con su mismo
   * `scan_uuid` por `resolveAmbiguous`. Antes decía «avisa al supervisor y vuelve a contarlo».
   */
  readonly buscandoPara = signal<string | null>(null);
  readonly busquedaTexto = signal('');
  readonly busquedaResultados = signal<CandidatoDeBusqueda[]>([]);
  readonly buscandoProducto = signal(false);
  readonly busquedaSinResultado = signal(false);

  abrirBusqueda(scanUuid: string) {
    this.buscandoPara.set(scanUuid);
    this.busquedaTexto.set('');
    this.busquedaResultados.set([]);
    this.busquedaSinResultado.set(false);
    setTimeout(() => {
      const el = this.host.nativeElement.querySelector('#ic-busca-ambiguo') as HTMLInputElement | null;
      el?.focus();
    }, 50);
  }

  buscarParaAmbiguo() {
    const texto = this.busquedaTexto().trim();
    const id = this.selectedFolioId();
    if (!texto || !id || this.buscandoProducto()) return;
    this.buscandoProducto.set(true);
    this.busquedaSinResultado.set(false);
    this.busquedaResultados.set([]);
    this.svc.resolveInventoryProduct(texto, { countId: id })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          this.buscandoProducto.set(false);
          const c: CandidatoDeBusqueda = { product_id: p.product_id ?? null, sku: p.sku ?? null, product_name: p.product_name ?? null, barcode: null };
          this.busquedaResultados.set(c.product_id ? [c] : []);
          this.busquedaSinResultado.set(!c.product_id);
        },
        error: (err: unknown) => {
          this.buscandoProducto.set(false);
          const cuerpo = (err as { error?: Record<string, unknown> })?.error ?? {};
          const lista = Array.isArray(cuerpo['candidates']) ? (cuerpo['candidates'] as CandidatoDeBusqueda[]) : [];
          const conId = lista.filter((x) => !!x.product_id);
          this.busquedaResultados.set(conId);
          this.busquedaSinResultado.set(!conId.length);
        },
      });
  }

  /** ⭐ `[ICR.13+13.E4]` La persona dijo qué producto era: el renglón de lo anotado lo dice desde ya (nombre y SKU). */
  private yaSeSabeQueEs(scanUuid: string, p: { product_name?: string | null; sku?: string | null } | null | undefined) {
    const id = this.selectedFolioId();
    if (!p || !id) return;
    this.completarConLoQueSeSabe(id, (c) => (c.scan_uuid === scanUuid ? { product_name: p.product_name ?? null, sku: p.sku ?? null } : null));
  }

  elegirParaAmbiguo(scanUuid: string, c: CandidatoDeBusqueda) {
    if (!c.product_id) return;
    this.yaSeSabeQueEs(scanUuid, c);
    this.buscandoPara.set(null);
    this.busquedaResultados.set([]);
    this.elegirCandidato(scanUuid, c.product_id);
    this.focusCode();
  }

  elegirCandidato(scanUuid: string, productId: string) {
    // ⭐ `[ICR.13+13.E4]` La persona dijo qué producto era: el renglón de lo anotado lo dice desde ya (nombre y SKU).
    this.yaSeSabeQueEs(scanUuid, this.ambiguos().find((a) => a.scan_uuid === scanUuid)?.candidatos?.find((c) => c.product_id === productId));
    this.offline.resolveAmbiguous(scanUuid, productId)
      .then(() => { this.refreshAmbiguos(); return this.offline.flush(); })
      .then((res) => {
        if (res.synced) this.refreshProgress();
        this.refrescarResumen();
        this.refreshAmbiguos();
        if (res.discarded || res.rejected) this.refreshDiscarded();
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
    this.pedirRackFallo.set(false);
    this.svc.rackNext(id)
      // ⭐ `[ICR.Z1.19]` Con red lenta, un tiempo límite: nunca «Pidiendo…» para siempre.
      .pipe(timeout(10_000), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => { this.pidiendoRack.set(false); this.aplicarRespuestaDeLaCola(r); },
        error: (e) => {
          this.pidiendoRack.set(false);
          this.rackActual.set(null);
          this.pedirRackFallo.set(true);
          this.colaTermino.set(false);
          this.colaEstado.set(null);
          if (this.pausa()) this.ponerPausa(this.pausa());
          if (this.esperaElCorte()) this.esperarElCorte('preconteo');
          // ⚠️ El hueco se DECLARA: sin rack se puede contar igual (cae en el montón), pero la
          // persona tiene que saber que está contando sin reparto, no creer que es lo normal.
          this.colaAgotada.set((e as { name?: string })?.name === 'TimeoutError'
            ? 'La red no contestó a tiempo. Toca «Reintentar»'
            : 'No se pudo pedir tu anaquel: avisa al supervisor');
          this.toast.add({ severity: 'warn', summary: 'Sin anaquel asignado', detail: e?.error?.message });
        },
      });
  }

  /** Lo que la cola contestó, traducido a lo que la pantalla muestra. */
  private aplicarRespuestaDeLaCola(r: TomarSiguienteRackRespuesta) {
    this.puedoUnirme.set(r.puedes_unirte ?? []);
    // ⭐⭐ `[ICR.Z1.16]` Ayuda por niveles: se cuenta con la misma pantalla. El «anaquel» es el de la
    //    ayuda (con su tira completa) y el reparto dice cuáles niveles son míos; la ventana de cambio
    //    de anaquel dice «Ayuda en TC06: niveles 4 y 5 (Laura cuenta del 1 al 3)».
    if (r.estado === 'ayuda' && r.ayuda) {
      const a = r.ayuda;
      const previo = this.rackActual();
      const mismo = previo?.aisle_id === a.aisle_id && previo?.pass === a.pass;
      this.ayudaActual.set(a);
      r = {
        ...r,
        rack: {
          aisle_id: a.aisle_id, code: a.code, name: mismo ? previo?.name ?? null : null, pass: a.pass,
          walk_sequence: null, taken_at: null, niveles: a.niveles, reparto: repartoDeLaAyuda(a),
        },
      };
    } else {
      this.ayudaActual.set(null);
    }
    if (r.rack) {
      const otro = this.rackActual()?.aisle_id !== r.rack.aisle_id || this.rackActual()?.pass !== r.rack.pass;
      this.rackActual.set(r.rack);
      this.colaAgotada.set(null);
      this.ponerPausa(null);
      this.esperarElCorte(null);
      // ⭐ `[ICR.Z1.3]` Otro anaquel = otro nivel: se fija al confirmar (la etiqueta lo dice). El mismo
      //    anaquel refrescado conserva el nivel si sigue en su mapa.
      const nivel = this.nivelActual();
      if (otro || !(r.rack.niveles ?? []).some((n) => n.bin_id === nivel)) this.nivelActual.set(null);
      if (otro) { this.preguntaNiveles.set(null); this.avisoAlCerrar.set(null); }
      // ⭐⭐ `[ICR.UI.8]` Nunca cambia en silencio: un anaquel nuevo (o la otra vuelta del mismo)
      //    abre la ventana que bloquea hasta que la persona confirma que está ahí.
      if (otro) {
        this.confirmandoVacio.set(false);
        this.anaquelPorConfirmar.set(r.rack);
        // ⭐ `[ICR.R5b]` (D41, Edgar 2026-12-16) Y se OYE: el anaquel nuevo suena y vibra con la señal de pregunta (hay que
        //    contestar antes de seguir). Antes la ventana se abría en silencio y, con el teléfono en la bolsa o la vista
        //    en el anaquel, la persona seguía escaneando sin saber que ya le tocaba otro.
        this.senal('pregunta');
        this.etiquetaEscaneada.set('');
        this.etiquetaNoEs.set(null);
        setTimeout(() => this.etiquetaInput?.nativeElement?.focus(), 50);
      }
      // `[ICR.T0]` Tomar un rack puede quitarle la causa a una rechazada (rack, pasillo, vuelta):
      // se reintentan solas en ese momento.
      if (otro) void this.reintentarRechazadas('rack');
      return;
    }
    const yaEraRecontar = !!this.aRecontar();
    this.rackActual.set(null);
    this.anaquelPorConfirmar.set(null);
    this.colaAgotada.set(r.motivo ?? 'No queda rack libre para ti');
    this.colaTermino.set(r.estado === 'terminado');
    this.colaEstado.set(r.estado);
    // ⭐ `[ICR.13+13.FLUIDO]` Recién pasó a recontar: el foco va al botón (el campo de escaneo ya se plegó). Sólo al
    //    cambiar: una segunda respuesta igual no le quita el foco a quien está leyendo lo anotado.
    if (!yaEraRecontar && this.aRecontar()) this.focusCode();
    // `[ICR.13+13.O6.C3]` Una pausa sin hora legible sigue siendo una pausa: se vuelve a preguntar en un minuto.
    this.ponerPausa(r.estado === 'pausado' ? r.pausa ?? { hasta: '', motivo: null } : null);
    this.esperarElCorte(r.estado);
  }

  /**
   * ⭐⭐ `[ICR.13+13.FLUIDO]` **«Recontar» / «Ir a mis recuentos»: un toque.** Lo que quedó en la cola sube primero (como
   * «Salir del conteo»), y la persona pasa a «Recontar» con ESTE folio ya abierto (`?folio=`).
   * ⛔ Ya no hay anaquel que interrumpir: la pregunta «Tienes un conteo en curso» del guard de salida no protege nada
   *    aquí y se apaga. La de escaneos sin subir sigue: si algo no subió, el guard lo dice antes de salir. Si la persona
   *    decide quedarse, la jornada se vuelve a proteger.
   */
  async irARecontar() {
    const id = this.selectedFolioId();
    if (!id || this.yendoARecontar()) return;
    this.yendoARecontar.set(true);
    try {
      if (this.offline.pending() > 0 && this.offline.online()) await this.offline.flush().catch(() => undefined);
      const contando = this.focus.active();
      this.focus.stop();
      const fue = await this.router.navigate([RUTA_RECONTAR], { queryParams: { folio: id } }).catch(() => false);
      if (!fue && contando) this.focus.start();
    } finally {
      this.yendoARecontar.set(false);
    }
  }

  /**
   * ⭐⭐ `[ICR.UI.8]` El anaquel que la cola acaba de entregar y la persona todavía no confirma.
   * Mientras no sea `null` la ventana bloquea y `submit()` no registra.
   */
  readonly anaquelPorConfirmar = signal<RackDeLaCola | null>(null);
  readonly etiquetaEscaneada = signal('');
  /** Lo escaneado en la ventana que NO es la etiqueta de este anaquel (se dice cuál fue). */
  readonly etiquetaNoEs = signal<string | null>(null);

  /** «Tienda · pasillo C», o nada si la cola no manda el nombre. */
  dondeEsta(r: RackDeLaCola): string | null {
    return dondeEstaElAnaquel(r.name);
  }

  /** `[ICR.UI.8]` El escáner teclea la etiqueta + Enter: si es la de este anaquel, confirma solo. */
  alEscanearEnLaVentana() {
    const nuevo = this.anaquelPorConfirmar();
    const leido = this.etiquetaEscaneada().trim();
    if (!nuevo || !leido) return;
    // ⭐ `[ICR.Z1.3]` La etiqueta de un NIVEL (TC062) confirma el anaquel y fija ese nivel; la del
    //    anaquel solo (TC06) lo confirma y arranca en el primer nivel pendiente.
    const etiqueta = leerEtiqueta(leido, nuevo);
    // ⛔ `[ICR.Z1.16]` El nivel de otra persona no confirma nada: «Ese nivel lo cuenta Laura».
    const deOtro = etiqueta?.tipo === 'nivel' ? duenoAjenoDelNivel(etiqueta.nivel.bin_id, nuevo.reparto) : null;
    if (deOtro) { this.senal('error'); this.etiquetaNoEs.set(null); this.etiquetaDeOtro.set(deOtro); this.etiquetaEscaneada.set(''); return; }
    this.etiquetaDeOtro.set(null);
    if (etiqueta?.tipo === 'nivel') { this.confirmarAnaquel(etiqueta.nivel.bin_id); return; }
    // Un anaquel sin niveles en el mapa (o una cola vieja que no los manda) se confirma con cualquier etiqueta suya.
    if (etiqueta && (etiqueta.tipo === 'anaquel' || !(nuevo.niveles ?? []).length)) { this.confirmarAnaquel(); return; }
    this.etiquetaNoEs.set(leido);
    this.etiquetaEscaneada.set('');
  }

  /**
   * «Ya estoy ahí». ⭐ `[ICR.Z1.3]` Con un nivel escaneado, ése; sin etiqueta, el primer nivel
   * pendiente del mapa (el contador empieza por el nivel 1, como pidió Edgar) — se ve grande arriba
   * y se cambia escaneando la etiqueta del nivel o tocando la tira.
   */
  confirmarAnaquel(binId?: string) {
    this.anaquelPorConfirmar.set(null);
    this.etiquetaEscaneada.set('');
    this.etiquetaNoEs.set(null);
    this.etiquetaDeOtro.set(null);
    // `[ICR.Z1.16]` Con el anaquel compartido se arranca en el primer nivel MÍO.
    this.nivelActual.set(binId ?? nivelInicial(this.tiraMia())?.bin_id ?? null);
    this.focusCode();
  }

  // ── ⭐⭐ `[ICR.Z1.3]` EL NIVEL ─────────────────────────────────────────────────────────────────
  //
  // Edgar, 2026-12-02: «primero se lee la etiqueta del rack con nivel, cuenta, termina y lee la
  // etiqueta del nivel 2, y cuenta». El nivel viaja con cada captura (`bin_id`); cambiar de nivel
  // es escanear su etiqueta en el mismo campo del código (cero toques) o tocarlo en la tira.

  /** El nivel donde está contando (`warehouse_bins.id`). `null` = el anaquel no tiene niveles, o falta elegirlo. */
  readonly nivelActual = signal<string | null>(null);
  /*
    ⛔ `[ICR.13+13.O5]` (D4) Aquí se llevaba la cuenta de las etiquetas de nivel escaneadas (o tocadas en la tira),
    para declarar vacío SOLO el nivel escaneado y sin captura. Se retiró: un nivel es vacío sólo si alguien lo
    confirma. Escanear la etiqueta cambia de nivel y nada más.
  */
  /**
   * Lo que la persona ya confirmó vacío en ESTE intento de cierre. Si el servidor contesta que faltan otros niveles
   * (409 `NIVELES_SIN_DECLARAR`), se preguntan sólo ésos y lo ya confirmado viaja junto: el rechazo no guardó nada,
   * y sin esto el servidor volvería a pedir los primeros sin fin.
   */
  private vaciosConfirmados: string[] = [];
  /** La tira de niveles del anaquel: lo que dijo la cola + lo que esta persona capturó después. */
  readonly tira = computed<NivelDeLaTira[]>(() =>
    tiraDeNiveles(this.rackActual(), this.capturasPropias(), this.selectedFolioId(), this.nivelActual()));
  /** «nivel 2 de 5», junto al código del anaquel. */
  readonly rotuloNivel = computed(() => rotuloDelNivel(this.tira(), this.nivelActual()));
  /** La ventana de «Terminé» con los niveles sin contar. `null` = cerrada. */
  readonly preguntaNiveles = signal<NivelDeLaTira[] | null>(null);
  readonly respuestasNiveles = signal<Record<string, RespuestaDeNivel>>({});

  textoNivel(n: NivelDeLaTira): string {
    const deOtro = this.deOtro(n);
    if (deOtro) return 'Nivel ' + (n.nivel ?? n.code) + ', lo cuenta ' + deOtro;
    return 'Nivel ' + (n.nivel ?? n.code) + ', ' + textoDelEstado(n.estado) + (n.actual ? ', aquí estás' : '');
  }

  /** `[ICR.Z1.16]` «Ese nivel lo cuenta Pedro»: señal de error, el nivel actual no cambia. */
  private avisarNivelDeOtro(nombre: string) {
    this.senal('error');
    this.toast.add({ severity: 'warn', life: 2500, summary: textoNivelDeOtro(nombre), detail: 'Escanea la etiqueta de uno de tus niveles.' });
  }

  /** `[ICR.Z1.16]` Quién cuenta ese nivel, si no soy yo (`null` = mío, o el anaquel no está partido). */
  deOtro(n: { bin_id: string }): string | null {
    return duenoAjenoDelNivel(n.bin_id, this.reparto());
  }

  /** Fallback de un toque: la etiqueta del nivel no se lee. */
  elegirNivel(n: NivelDeLaTira) {
    const deOtro = this.deOtro(n);
    if (deOtro) { this.avisarNivelDeOtro(deOtro); return; }
    this.nivelActual.set(n.bin_id);
    // ⭐ `[ICR.R5b]` (D41) Tocar el nivel en la tira suena igual que escanear su etiqueta: antes era el único cambio de
    //    nivel en silencio.
    this.senal('reconocido');
    this.focusCode();
  }

  /**
   * ⛔ `[ICR.Z1.3]` **La etiqueta de un nivel NUNCA se toma como producto.** Si lo que entró por el
   * campo del código es una etiqueta de este anaquel, cambia de nivel (o lo dice) y no busca
   * producto. Devuelve `true` si lo atendió.
   */
  private atenderEtiqueta(raw: string): boolean {
    const etiqueta = leerEtiqueta(raw.trim(), this.rackActual());
    if (!etiqueta) return false;
    this.anotado.set(null);
    const r = this.rackActual();
    this.vaciarCodigo();
    this.resolved.set(null);
    this.notFound.set(false);
    this.candidatos.set([]);
    // ⛔ `[ICR.Z1.16]` Cada nivel tiene UN dueño: el de otra persona no se vuelve mi nivel actual.
    const deOtro = etiqueta.tipo === 'nivel' ? this.deOtro(etiqueta.nivel) : null;
    if (deOtro) {
      this.avisarNivelDeOtro(deOtro);
    } else if (etiqueta.tipo === 'nivel') {
      this.nivelActual.set(etiqueta.nivel.bin_id);
      this.senal('reconocido');
      this.avisoDeNivelPuesto = true;
      this.toast.add({ severity: 'success', life: 1800, summary: (r?.code ?? '') + ' · ' + (this.rotuloNivel() ?? etiqueta.nivel.code) });
    } else if (etiqueta.tipo === 'anaquel' || !this.tira().length) {
      this.toast.add({
        severity: 'info', life: 2500, summary: 'Es la etiqueta del anaquel',
        detail: this.tira().length ? 'Escanea la del nivel donde vas a contar.' : 'Escanea el producto.',
      });
    } else {
      this.senal('error');
      this.toast.add({ severity: 'warn', life: 2500, summary: etiqueta.codigo + ' no es un nivel de ' + (r?.code ?? 'este anaquel'), detail: 'Toca el nivel en la tira.' });
    }
    this.focusCode();
    return true;
  }

  /** «Nivel 4: ¿vacío?» → «Vacío» o «Me falta contarlo». Contestando «Vacío» nivel por nivel, al contestar el último el anaquel se cierra. */
  // ⛔ `[ICR.13+13.O5]` (D4) Repetir «Vacío» en un nivel ya marcado no decide nada (`responderUnNivel`): después de
  //    «Todos están vacíos» sólo cierra el botón que nombra los niveles.
  responderNivel(n: NivelDeLaTira, r: RespuestaDeNivel) {
    const preguntados = this.preguntaNiveles();
    if (!preguntados) return;
    const { respuestas, decision: d } = responderUnNivel(preguntados, this.respuestasNiveles(), n.bin_id, r);
    this.respuestasNiveles.set(respuestas);
    if (!d) return;
    this.preguntaNiveles.set(null);
    if (!d.cerrar) {
      this.nivelActual.set(d.volver_a);
      this.toast.add({ severity: 'info', life: 2500, summary: 'Cuenta ' + (this.rotuloNivel() ?? 'ese nivel') });
      this.focusCode();
      return;
    }
    void this.enviarCierre([...new Set([...this.vaciosConfirmados, ...d.niveles_vacios])]);
  }

  /**
   * ⛔ `[ICR.13+13.O5]` (D4) **«Todos están vacíos» MARCA; no guarda nada ni pide el cierre.** Antes era el botón
   * principal de la ventana y dejaba el anaquel cerrado en un toque. Ahora cada nivel queda marcado a la vista y
   * sale el botón que los nombra. El foco vuelve al campo de escaneo: el Enter del lector nunca cae sobre ese botón.
   */
  tocarTodosVacios() {
    const preguntados = this.preguntaNiveles();
    if (!preguntados) return;
    this.respuestasNiveles.set(marcarTodosVacios(preguntados));
    setTimeout(() => this.nivelesEscaneo?.nativeElement?.focus(), 0);
  }

  /** `[ICR.13+13.O5]` (D4) El texto del botón que confirma («Confirmar vacíos: niveles 3, 4 y 5»); `null` = falta marcar alguno. */
  readonly textoConfirmar = computed(() => {
    const p = this.preguntaNiveles();
    return p && todosMarcadosVacios(p, this.respuestasNiveles()) ? textoConfirmarVacios(p) : null;
  });

  /** `[ICR.13+13.O5]` (D4) El botón que nombra los niveles: con todos marcados, guarda los vacíos y cierra el anaquel. */
  confirmarVacios() {
    const preguntados = this.preguntaNiveles();
    if (!preguntados || !todosMarcadosVacios(preguntados, this.respuestasNiveles())) return;
    this.preguntaNiveles.set(null);
    void this.enviarCierre([...new Set([...this.vaciosConfirmados, ...preguntados.map((n) => n.bin_id)])]);
  }

  cancelarPreguntaNiveles() {
    this.preguntaNiveles.set(null);
    this.focusCode();
  }

  /** La ventana nativa (`<dialog>` modal: página inerte, foco contenido, Esc la cierra). */
  @ViewChild('nivelesDialog') nivelesDialog?: ElementRef<HTMLDialogElement>;
  @ViewChild('nivelesEscaneo') nivelesEscaneo?: ElementRef<HTMLInputElement>;
  readonly escaneoEnNiveles = signal('');
  private readonly abrirVentanaDeNiveles = effect(() => {
    const abierta = !!this.preguntaNiveles();
    untracked(() => setTimeout(() => {
      const d = this.nivelesDialog?.nativeElement;
      if (!d) return;
      if (abierta && !d.open) { try { d.showModal(); } catch { /* sin soporte: queda como bloque */ } this.nivelesEscaneo?.nativeElement?.focus(); }
      if (!abierta && d.open) d.close();
    }, 0));
  });

  /** Esc o el gesto de «atrás» cierran la ventana: es «Volver», y el foco vuelve al escaneo. */
  alCerrarVentanaDeNiveles() {
    if (this.preguntaNiveles()) this.cancelarPreguntaNiveles();
  }

  /**
   * En la ventana de niveles el lector también manda: escanear la etiqueta de un nivel preguntado es
   * «Me falta contarlo» (la persona ya está ahí), sin tocar nada.
   */
  alEscanearEnNiveles() {
    const leido = this.escaneoEnNiveles().trim();
    this.escaneoEnNiveles.set('');
    const etiqueta = leerEtiqueta(leido, this.rackActual());
    const n = etiqueta?.tipo === 'nivel' ? (this.preguntaNiveles() ?? []).find((x) => x.bin_id === etiqueta.nivel.bin_id) : null;
    if (n) { this.senal('reconocido'); this.responderNivel(n, 'falta'); return; }
    this.senal('error');
  }

  // ── ⭐ Criterios de Edgar para la pantalla del contador (2026-12-02): gente sin capacitación,
  //    teléfono o tableta con LECTOR (teclea como teclado y manda Enter).

  /** (1) Qué hacer ahora, en una línea. */
  readonly instruccion = computed(() => instruccionDelContador({
    anaquel: this.rackActual()?.aisle_id ? this.rackActual()?.code ?? null : null,
    porConfirmar: !!this.anaquelPorConfirmar(),
    // `[ICR.Z1.16]` «Escanea la etiqueta del nivel N» sugiere sólo niveles MÍOS.
    tira: this.tiraMia(),
    nivelActual: this.nivelActual(),
    productoEnPantalla: this.resolved()?.product_name ?? null,
    preguntandoNiveles: !!this.preguntaNiveles(),
  }));

  /**
   * ⭐ `[ICR.Z1.3]` (simulación del 2-dic) «Lo cuenta otro»: esa captura no entró al folio. Se quita de
   * «llevas» (para que lo que se ve sea lo que quedó) y se dice sin rojo; el foco vuelve al escaneo.
   * El anaquel se puede terminar igual: el par queda pendiente para otra persona.
   */
  private readonly atenderLoCuentaOtro = effect(() => {
    const lista = this.offline.loCuentaOtro();
    if (!lista.length) return;
    untracked(() => {
      const ids = new Set(lista.map((x) => x.scan_uuid));
      // ⛔ (auditoría visual del PM, pm-11) No se anotó: sale de «lo anotado» (no se tacha como
      //    «deshecha») y la tarjeta dice «No se anotó…», neutral y sin aviso efímero.
      this.capturasPropias.update((cs) => cs.filter((c) => !ids.has(c.scan_uuid)));
      const a = this.anotado();
      const mia = a ? lista.find((x) => x.scan_uuid === a.scan_uuid) : lista[lista.length - 1];
      if (mia) { this.anotado.set(null); this.noAnotado.set(textoNoSeAnoto(mia.nombre ?? a?.nombre)); }
      for (const x of lista) this.offline.quitarLoCuentaOtro(x.scan_uuid);
      try { if (navigator.vibrate) navigator.vibrate([40, 40, 40]); } catch { /* sin vibración */ }
      this.focusCode();
    });
  });

  /** [ICR.Z1.3] Contrato §3: la confirmación persistente de la última captura. `null` = nada que mostrar. */
  readonly anotado = signal<Anotado | null>(null);
  /** (auditoría visual pm-11) «No se anotó: … lo cuenta otra persona». Se va con el siguiente escaneo, como «Anotado». */
  readonly noAnotado = signal<string | null>(null);
  private readonly unaTarjetaALaVez = effect(() => { if (this.anotado()) untracked(() => this.noAnotado.set(null)); });
  /**
   * ⛔ `[ICR.13+13.O5]` (T2) La base del teléfono no guardó la captura. Antes «Anotar» se quedaba girando para
   * siempre y nadie se enteraba; ahora se dice y el botón queda listo. Se va con el siguiente intento o escaneo.
   */
  readonly noSeGuardo = signal(false);
  /**
   * ⛔ `[ICR.13+13.O5]` (D5) Lo que detuvo el cierre del anaquel: «Faltan 2 capturas por subir…». `null` = nada.
   * Se va solo cuando ya no queda nada por subir (no afirma lo que dejó de ser cierto), al escanear y al cambiar
   * de anaquel o de folio.
   */
  readonly avisoAlCerrar = signal<string | null>(null);
  private readonly elAvisoDeCierreCaduca = effect(() => { if (this.offline.pending() === 0) untracked(() => this.avisoAlCerrar.set(null)); });

  /**
   * (auditoría visual pm-04/05) La cantidad y «Anotar» aparecen con un producto que anotar: uno
   * reconocido, o un código sin red (se identifica al subir). Antes salían desde el principio con un 0.
   */
  readonly puedeAnotar = computed(() => !!this.resolved() || this.sinNombre() || (this.notFound() && (!this.offline.online() || this.servidorNoContesto())));
  /** Al aparecer la cantidad, el foco va a ella (el campo no existe antes de reconocer el producto). */
  private readonly focoALaCantidad = effect(() => {
    if (!this.puedeAnotar()) return;
    untracked(() => setTimeout(() => {
      const el = this.qtyInput?.nativeElement?.querySelector('input') as HTMLInputElement | null;
      if (el && document.activeElement !== el) { el.focus(); el.select(); }
    }, 0));
  });
  // ── ⭐⭐ `[ICR.Z1.4]` CAPTURA MIXTA ───────────────────────────────────────────────────────────
  /** Lo ya puesto en esta anotación («3 cajas»), antes de la cantidad que se está tecleando. */
  readonly partesAnteriores = signal<ParteDeLaMixta[]>([]);
  /** Todas las partes, con la que se está tecleando (si tiene cantidad). */
  readonly partesConLaActual = computed(() => agregarParte(this.partesAnteriores(), { unidad: this.unidadEnviada(), cantidad: this.qty() }));
  /** La cuenta en palabras de la mixta; `null` si no hay mixta (una sola unidad). */
  readonly cuentaMixta = computed(() => {
    const prev = this.partesAnteriores();
    const todas = this.partesConLaActual();
    const unidades = this.resolved()?.units_available ?? [];
    return prev.length && todas.length ? cuentaDeLaMixta(todas, unidades) : null;
  });
  /** Sólo el kilo lleva decimales (una caja abierta se cuenta como cajas + piezas). */
  readonly admiteDecimalesAhora = computed(() => admiteDecimales(this.unidadEnviada() ?? this.unidad()));

  // ── ⭐ `[ICR.Z1.21]` TECLADO DE LA APP (lector Eyoyo = teclado físico: Android esconde el suyo) ──
  /** Se recuerda en ESTE teléfono (conteo-preferencias.ts: sólo gustos del aparato, nunca la fase). */
  readonly tecladoApp = signal<boolean>(leerTecladoDeLaApp());
  /**
   * ⭐ [ICR.R2b] Lo tecleado, tal cual: en el campo de la pieza o en el teclado de la app (texto, para no perder «3.»
   * mientras se escribe «3.5»). `qty` es su número, leído con la regla de la pieza (`numeroDeLaCantidad`).
   */
  readonly textoCantidad = signal('');
  cambiarCantidad(t: string): void {
    this.textoCantidad.set(t ?? '');
  }
  /** 1-9 · punto (sólo si la unidad admite decimales, si no un hueco) · 0 · borrar. */
  readonly teclasDelTeclado = computed(() => ['1', '2', '3', '4', '5', '6', '7', '8', '9', this.admiteDecimalesAhora() ? '.' : '', '0', 'borrar']);
  alternarTecladoApp(): void {
    const v = !this.tecladoApp();
    this.tecladoApp.set(v);
    guardarTecladoDeLaApp(v);
  }
  tecla(t: string): void {
    let s = this.textoCantidad();
    if (t === 'borrar') s = s.slice(0, -1);
    else if (t === '.') { if (!this.admiteDecimalesAhora() || s.includes('.')) return; s = (s || '0') + '.'; }
    else { if (s.replace('.', '').length >= 7) return; s = s === '0' ? t : s + t; }
    this.textoCantidad.set(s);
  }
  textoDePartes(p: readonly ParteDeLaMixta[]): string { return textoDePartes(p); }
  /** «Agregar otra unidad»: guarda lo tecleado y elige la unidad que sigue; el foco vuelve a la cantidad. */
  agregarOtraUnidad() {
    const prev = agregarParte(this.partesAnteriores(), { unidad: this.unidadEnviada(), cantidad: this.qty() });
    this.partesAnteriores.set(prev);
    this.textoCantidad.set('');
    const sig = siguienteUnidad(this.botonesUnidad().botones, prev);
    if (sig) { this.unidad.set(sig); this.otraUnidadAbierta.set(false); }
    this.saltarACantidad();
  }
  quitarUltimaParte() {
    this.partesAnteriores.update((p) => p.slice(0, -1));
    this.saltarACantidad();
  }

  // ── ⭐⭐ `[ICR.Z1.17]` CÓDIGO DESCONOCIDO O EQUIVOCADO ────────────────────────────────────────
  /** El código escaneado cuando la persona dijo «no es este producto»: se anota con el producto que elija. */
  readonly codigoCruzado = signal<string | null>(null);
  /** «No lo encuentro: anótalo sin nombre»: se anota POR CÓDIGO, en piezas, y lo nombra el supervisor. */
  readonly sinNombre = signal(false);
  /** `[ICR.FL.E2]` Hay algo que anotar y el encabezado del anaquel ya dice si hay señal: la franja de red no lo repite. */
  readonly capturandoConEncabezado = computed(() => !!this.rackActual() && (!!this.resolved() || this.sinNombre()));
  /** El código que viaja: el cruzado si lo hay; si no, lo del campo. */
  codigoParaAnotar(): string {
    return this.codigoCruzado() ?? this.code().trim();
  }
  // ── ⭐⭐ `[ICR.Z1.19]` RED LENTA ─────────────────────────────────────────────────────────────────
  /** El servidor no contestó en 3 s al reconocer: se anota POR CÓDIGO y se identifica al subir. */
  readonly servidorNoContesto = signal(false);
  /** «Dame el siguiente» no contestó (o falló): se ofrece «Reintentar». */
  readonly pedirRackFallo = signal(false);
  reintentarPedirRack() { this.pedirRack(); }
  /** El catálogo del teléfono en MEMORIA (llaves: código exacto, normalizado y `sku:`), para reconocer sin esperar. */
  private catalogoEnMemoria = new Map<string, InventoryCatalogEntry>();
  /** Carga a memoria el catálogo guardado del folio (lo que haya, aunque sea de una jornada anterior). */
  private cargarCatalogoEnMemoria(countId: string) {
    this.offline.catalogoDelFolio(countId)
      .then((filas) => {
        const m = new Map<string, InventoryCatalogEntry>();
        const porProducto = new Map<string, InventoryCatalogEntry>();
        for (const e of filas) {
          m.set(e.id.slice(countId.length + 1), e);
          if (e.product_id && !porProducto.has(e.product_id)) porProducto.set(e.product_id, e);
        }
        this.catalogoEnMemoria = m;
        this.catalogoPorProducto = porProducto;
        this.unidadesSucursal.set(unidadesDeLaSucursal(filas));
        // `[ICR.13+13.E4]` Lo anotado por código antes de tener el catálogo toma ahora nombre y SKU.
        if (this.selectedFolioId() === countId) this.identificarLoAnotado();
      })
      .catch(() => { /* sin catálogo: se pregunta al servidor */ });
  }

  // ── ⭐ `[ICR.13+13.E4]` LO ANOTADO DICE QUÉ PRODUCTO ES ──────────────────────────────────────────────────
  //
  // Prueba 13+13 en Abastos (2026-12-08): «Lo anotado» mostraba el código de barras y la contadora no reconocía su
  // historial. Lo anotado sin el producto a la mano (red lenta, catálogo sin bajar, «sin nombre») toma nombre y SKU
  // en cuanto se sabe qué es. Sólo el RENGLÓN: el producto que viajó, la identidad y lo que suma no cambian.

  /** El catálogo del teléfono por producto (el de arriba va por código). */
  private catalogoPorProducto = new Map<string, InventoryCatalogEntry>();
  /** Códigos que ya se le preguntaron al servidor en esta pantalla: una vez cada uno. */
  private readonly codigosPreguntados = new Set<string>();

  /** Lo que el catálogo del teléfono sabe del producto de una captura. Un código que comparten dos productos no está. */
  private entradaDelCatalogo(c: CapturaPropia): InventoryCatalogEntry | null {
    if (c.product_id) return this.catalogoPorProducto.get(c.product_id) ?? null;
    const codigo = (c.barcode ?? '').trim();
    if (!codigo) return null;
    return this.catalogoEnMemoria.get(codigo) ?? this.catalogoEnMemoria.get(normalizarCodigoDeBarras(codigo) ?? '') ?? null;
  }

  /** Rellena nombre y SKU de lo anotado en este folio que no los tenga. Nada cambió = la señal no se mueve. */
  private completarConLoQueSeSabe(id: string, saber: (c: CapturaDelHistorial) => ProductoIdentificado | null | undefined) {
    const completas = completarLoAnotado(this.capturasPropias(), (c) => (c.count_id === id ? saber(c) : null));
    if (completas) this.capturasPropias.set(completas);
  }

  /**
   * Del catálogo del teléfono y del nombre que le puso el supervisor a un «sin nombre». Con `preguntarAlServidor`,
   * además le pregunta al servidor por cada CÓDIGO que siga sin identificar (lo mismo que hace al subirlo).
   */
  private identificarLoAnotado(preguntarAlServidor = false) {
    const id = this.selectedFolioId();
    if (!id) return;
    const nombradas = new Map(this.offline.nombradasPorElSupervisor().map((n) => [n.scan_uuid, n.nombre]));
    this.completarConLoQueSeSabe(id, (c) => {
      const delSupervisor = nombradas.get(c.scan_uuid);
      if (delSupervisor) return { product_name: delSupervisor, sku: null };
      const e = this.entradaDelCatalogo(c);
      return e ? { product_name: e.product_name, sku: e.sku } : null;
    });
    if (preguntarAlServidor) this.preguntarCodigosAlServidor(id);
  }

  /**
   * Los códigos anotados sin producto, al servidor (el mismo «¿qué es este código?» del escaneo), de a lo más 5 por
   * vez y una vez cada uno. Sin red o sin respuesta se vuelve a preguntar después; un código que el servidor no
   * conoce o que casa con varios productos no se vuelve a preguntar (ese lo resuelven la persona o el supervisor).
   */
  private preguntarCodigosAlServidor(id: string) {
    if (!this.offline.online()) return;
    const codigos = [...new Set(this.capturasPropias()
      .filter((c) => c.count_id === id && !c.product_id && faltaIdentificar(c) && esCodigoDeBarras(c.barcode))
      .map((c) => (c.barcode ?? '').trim()))]
      .filter((k) => !this.codigosPreguntados.has(k))
      .slice(0, 5);
    for (const codigo of codigos) {
      this.codigosPreguntados.add(codigo);
      this.svc.resolveInventoryProduct(codigo, { countId: id })
        .pipe(timeout(10_000), takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (p) => {
            if (!p || this.selectedFolioId() !== id) return;
            this.completarConLoQueSeSabe(id, (c) => (!c.product_id && (c.barcode ?? '').trim() === codigo
              ? { product_name: p.product_name ?? null, sku: p.sku ?? null } : null));
          },
          error: (e: unknown) => {
            const sinRespuesta = (e as { name?: string })?.name === 'TimeoutError' || (e as { status?: number })?.status === 0;
            if (sinRespuesta) this.codigosPreguntados.delete(codigo);
          },
        });
    }
  }
  /**
   * Reconoce en el teléfono, SIN esperar a la red: sólo si la entrada trae las unidades (catálogo del
   * teléfono). Con el código de la caja, la unidad es la caja. `true` = reconocido.
   */
  private reconocerEnElTelefono(codigo: string): boolean {
    const c = codigo.trim();
    const porCodigo = this.catalogoEnMemoria.get(c) ?? this.catalogoEnMemoria.get(normalizarCodigoDeBarras(c) ?? '');
    const e = porCodigo ?? this.catalogoEnMemoria.get('sku:' + c.toUpperCase());
    if (!e?.product_id || !e.units_available?.length) return false;
    const p = {
      product_id: e.product_id, sku: e.sku, product_name: e.product_name, brand_name: e.brand_name ?? null,
      location: e.location, unit_sale: e.unit_default ?? null, unit_default: e.unit_default ?? null,
      units_available: e.units_available,
    } as ResolvedProduct;
    this.resolved.set(p);
    this.resolving.set(false);
    this.senal('reconocido');
    this.otraUnidadAbierta.set(false);
    // ⛔ `[ICR.8E.18]` El SKU no dice la presentación: la entrada `sku:` trae la unidad de la ÚLTIMA etiqueta del producto, y
    //    tecleándolo quedaba marcada una cualquiera. Sólo el código escaneado trae la suya.
    this.unidad.set((porCodigo ? e.unit : null) || this.unidadPorDefecto(p) || null);
    this.unidadConfirmada.set(true);
    return true;
  }

  // ── `[ICR.Z1.18]` La hoja «Buscar producto» (agente T) ────────────────────────────────────────
  readonly buscadorAbierto = signal(false);
  readonly buscadorTexto = signal('');
  /** «El código 750… marcó Kinder Delice; elige el correcto» (sólo desde «¿No es este producto?»). */
  readonly buscadorMarcado = signal<string | null>(null);
  /** El `product_id` que marcó el código: la hoja lo aparta al final («Esto marcó el código») y nunca lo resalta. */
  readonly buscadorMarcadoId = signal<string | null>(null);
  abrirBuscador(texto: string, marcado: string | null = null, marcadoId: string | null = null) {
    this.buscadorTexto.set(String(texto ?? '').trim());
    this.buscadorMarcado.set(marcado);
    this.buscadorMarcadoId.set(marcadoId);
    this.buscadorAbierto.set(true);
  }
  /** La hoja se cierra sola antes de emitir; `cerrar` llega siempre después (también con Esc o atrás). */
  cerrarBuscador() {
    this.buscadorAbierto.set(false);
    if (!this.resolved() && !this.sinNombre()) this.focusCode();
  }
  /** Lo elegido en la hoja entra como un candidato elegido (`[ICR.M49]`): se pide su ficha por `product_id`. */
  alElegirEnElBuscador(p: ProductoElegidoDelBuscador) {
    if (!this.codigoCruzado()) this.code.set(p.barcode ?? p.sku ?? p.nombre);
    this.elegirProducto({ product_id: p.product_id, sku: p.sku, product_name: p.nombre, barcode: p.barcode });
  }

  /**
   * Lo que se va con el siguiente escaneo: las tarjetas «Anotado» / «No se anotó», la mixta a medias,
   * el «sin nombre», un código cruzado viejo (si lo nuevo es un código) y los avisos de nombradas.
   */
  private limpiarAlEscanear() {
    this.servidorNoContesto.set(false);
    this.anotado.set(null);
    this.noAnotado.set(null);
    this.noSeGuardo.set(false);
    this.avisoAlCerrar.set(null);
    this.partesAnteriores.set([]);
    this.sinNombre.set(false);
    if (/^\d{6,14}$/.test(this.code().trim())) this.codigoCruzado.set(null);
    for (const n of this.offline.nombradasPorElSupervisor()) this.offline.quitarNombrada(n.scan_uuid);
  }
  /**
   * ⭐ `[ICR.Z1.17]` Con señal, el código desconocido abre la hoja de búsqueda con el texto puesto; si era un
   * código de barras, queda como el ESCANEADO (viaja con el producto que se elija, o «sin nombre»).
   */
  private buscarTrasNoReconocido(texto: string) {
    if (!this.offline.online() || this.buscadorAbierto() || this.servidorNoContesto()) return;
    // `[ICR.Z1.29]` Un código numérico no se busca por sus dígitos (no aparece nada): la hoja abre VACÍA para
    // escribir el nombre, y el código viaja como el escaneado.
    if (/^\d{6,14}$/.test(texto)) { this.codigoCruzado.set(texto); this.abrirBuscador(''); return; }
    this.abrirBuscador(texto);
  }

  /** `[ICR.Z1.29]` El texto del código desconocido (etiqueta de precio si tiene menos de 12 dígitos). */
  readonly textoDesconocido = computed(() => textoCodigoDesconocido(this.codigoCruzado() || this.code()));
  /** `[ICR.Z1.29]` «Buscar el producto por nombre»: la hoja vacía; el código escaneado viaja con lo que se elija. */
  buscarPorNombre() {
    const c = (this.codigoCruzado() || this.code()).trim();
    if (/^\d{6,14}$/.test(c)) this.codigoCruzado.set(c);
    this.abrirBuscador('');
  }

  /** «¿No es este producto?»: se guarda el código escaneado y se abre la hoja de búsqueda («¿Qué producto es?»). */
  noEsEste() {
    const marcado = this.resolved()?.product_name ?? null;
    const marcadoId = this.resolved()?.product_id ?? null;
    const c = this.code().trim();
    this.codigoCruzado.set(c || null);
    this.partesAnteriores.set([]);
    this.resolved.set(null);
    this.unidad.set(null);
    this.unidadConfirmada.set(false);
    this.textoCantidad.set('');
    this.notFound.set(false);
    this.candidatos.set([]);
    this.vaciarCodigo();
    this.abrirBuscador('', marcado, marcadoId);
  }
  /** «No lo encuentro: anótalo sin nombre». La cantidad en piezas; el servidor lo deja por identificar. */
  anotarSinNombre() {
    if (!this.codigoParaAnotar()) return;
    this.sinNombre.set(true);
    this.unidad.set('PZA');
    this.otraUnidadAbierta.set(false);
  }

  /** «Cambiar»: suelta el producto reconocido y vuelve al escaneo (no anota nada). */
  cambiarProducto() {
    this.codigoCruzado.set(null);
    this.sinNombre.set(false);
    this.partesAnteriores.set([]);
    this.vaciarCodigo();
    this.textoCantidad.set('');
    this.resolved.set(null);
    this.unidad.set(null);
    this.unidadConfirmada.set(false);
    this.notFound.set(false);
    this.candidatos.set([]);
    this.focusCode();
  }
  /** [ICR.Z1.3] Contrato §2 fila 1: la nube del ancla (el aviso completo de la cola vive fuera de la jornada). */
  readonly porSubir = computed(() => this.offline.pending());
  readonly lineasAnotado = computed(() => { const a = this.anotado(); return a ? lineasDeAnotado(a) : null; });
  /** `[ICR.FL.D1]` El renglón es la captura que la tarjeta «Anotado» tiene a la vista, con su «Deshacer esta captura». */
  esLaRecien(e: FilaDelFeed): boolean {
    const a = this.anotado();
    return !!a && e.total !== null && e.ultima?.scan_uuid === a.scan_uuid;
  }
  /** «Deshacer» desde la tarjeta: la misma regla que el renglón de «lo anotado». */
  deshacerAnotado() {
    const a = this.anotado();
    const fila = a ? this.feed().find((f) => f.ultima?.scan_uuid === a.scan_uuid) : null;
    if (!fila) return;
    this.anotado.set(null);
    void this.deshacerUltima(fila);
  }
  palabraDeUnidad(u: string | null | undefined, n: number | null | undefined): string { return palabraDeUnidad(u, n); }
  nombreDeUnidad(u: string | null | undefined, n: number | null | undefined): string { return nombreDeLaUnidad(u, n) || palabraDeUnidad(u, n); }
  /** (auditoría visual, ronda 3) «¿La caja trae 24? Si no, toca otra unidad.» */
  preguntaDelFactor(u: string | null | undefined, factor: number): string { return preguntaDelFactor(u, factor); }

  /** (6) «primer conteo», «segundo conteo». */
  nombreDeVuelta(pass: number | null | undefined): string { return nombreDeVuelta(pass); }

  /**
   * (4) Con lector, el teclado en pantalla NO se abre sobre el campo de escaneo (`inputmode="none"`):
   * el lector teclea igual. «Teclear» lo enciende para buscar a mano por SKU o nombre (sólo esta
   * sesión: la pantalla no guarda nada en el equipo, `[ICR.T0]`).
   */
  readonly tecladoEnCodigo = signal<boolean>(false);
  /** `[ICR.PB.4e]` Teclado numérico en el campo principal (precaptura): se prende y se apaga con el mismo botón. */
  readonly tecladoNumerico = signal(false);
  /** ⭐ `[ICR.8E.18]` Con el botón «SKU» encendido, el quinto número mete el producto solo (`conteo-sku.ts`). */
  readonly skuTecleado = new SkuTecleado(
    (sku) => this.catalogoEnMemoria.has('sku:' + sku),
    // El campo pudo vaciarse o cambiar durante la pausa: sólo entra lo que sigue escrito.
    (sku) => { if (this.tecladoNumerico() && !this.resolved() && this.code().trim() === sku) this.onCodeEnter(); },
  );
  private readonly soltarSkuAlSalir = this.destroyRef.onDestroy(() => this.skuTecleado.soltar());
  abrirTecladoNumerico() {
    this.tecladoNumerico.set(!this.tecladoNumerico());
    const el = this.codeInput?.nativeElement;
    el?.blur();
    setTimeout(() => el?.focus(), 30);
  }

  alternarTeclado() {
    const v = !this.tecladoEnCodigo();
    this.tecladoEnCodigo.set(v);
    // Se re-enfoca para que el teléfono abra (o cierre) el teclado con el modo nuevo.
    const el = this.codeInput?.nativeElement;
    el?.blur();
    setTimeout(() => el?.focus(), 30);
  }

  /**
   * (5) Cada señal suena y vibra distinto (`conteo-senal.ts`): reconocido · anotado · pregunta · error.
   * En la app nativa vibra `@capacitor/haptics` (iOS no tiene `navigator.vibrate`).
   */
  private readonly haptic = inject(HapticService);
  private audio: AudioContext | null = null;
  senal(tipo: TipoDeSenal) {
    const s = SENALES[tipo];
    try { if (navigator.vibrate) navigator.vibrate(s.vibrar); } catch { /* sin vibración web */ }
    if (s.haptic === 'light' || s.haptic === 'medium') void this.haptic.impact(s.haptic);
    else void this.haptic.notification(s.haptic);
    try {
      const Ctx = window.AudioContext;
      if (!Ctx) return;
      this.audio ??= new Ctx();
      const ctx = this.audio;
      let t = ctx.currentTime;
      for (const [hz, ms] of s.tonos) {
        const osc = ctx.createOscillator();
        const vol = ctx.createGain();
        osc.frequency.value = hz;
        vol.gain.setValueAtTime(0.08, t);
        vol.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
        osc.connect(vol).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + ms / 1000 + 0.01);
        t += ms / 1000 + 0.03;
      }
    } catch { /* sin audio: queda la vibración y lo visual */ }
  }

  /**
   * (3) ⛔ El Enter del lector NUNCA confirma una cantidad. Los instantes de los dígitos tecleados en
   * la cantidad desde la última pausa: a ritmo de lector es un código que cayó en el campo equivocado.
   */
  private teclasEnCantidad: number[] = [];
  private codigoEnCantidad(): void {
    this.textoCantidad.set('');
    this.teclasEnCantidad = [];
    this.senal('error');
    this.toast.add({
      severity: 'warn', life: 2500,
      summary: 'Eso parece un código, no una cantidad. ¿Cuántas hay?',
      detail: 'No se guardó. Teclea cuántas hay' + (this.resolved()?.product_name ? ' de ' + this.resolved()?.product_name : '') + '.',
    });
    setTimeout(() => {
      const el = this.qtyInput?.nativeElement?.querySelector('input') as HTMLInputElement | null;
      el?.focus();
    }, 30);
  }

  /** `[ICR.Z1.15]` Pidiendo confirmar «Está vacío». */
  readonly confirmandoVacio = signal(false);

  /**
   * `[ICR.Z1.15]` «Está vacío» sólo se ofrece si en ESTE anaquel y vuelta nadie anotó nada que la
   * pantalla sepa (lo de esta persona y lo que la cola dice que ya se contó ahí) y no hay un
   * producto en pantalla. El servidor tiene la última palabra (409 si ya hay capturas).
   */
  readonly puedeCerrarVacio = computed(() => {
    const r = this.rackActual();
    const propias = this.capturasPropias();
    const enPantalla = !!this.resolved() || this.resolving() || !!this.code().trim();
    if (!r || enPantalla) return false;
    if ((r.ya_contado ?? []).length) return false;
    return !propias.some((c) => !c.deshecha && (c.aisle_id ?? null) === (r.aisle_id ?? null) && c.capture_pass === r.pass);
  });

  /**
   * ⛔ `[ICR.13+13.O5]` (D5) **La compuerta del cierre: el anaquel no se cierra con capturas por subir.**
   *
   * «Terminé» pedía subir lo pendiente, pero esa petición regresaba de inmediato si ya había un envío en camino, y
   * después cerraba aunque no hubiera subido nada: el servidor decidía con menos de lo que la persona contó. Ahora
   * (`subirAntes`) se ESPERA al envío en camino y se manda lo pendiente, y siempre se CUENTA lo que quedó, leído de
   * la base del teléfono. Devuelve `ok` sólo con cero; si no, deja el aviso («Faltan 2 capturas por subir…») y
   * quien llama no cierra. ⛔ Si no se pudo contar, tampoco: un número que no se leyó no es cero.
   *
   * «Por subir» es lo que la red sube sola. Lo rechazado con motivo y lo que espera a que alguien diga el producto
   * o la unidad no cuentan aquí: tienen su propio aviso. ⚠️ Eso deja un hueco declarado (revisión a ciegas, H1): una
   * captura así puede entrar después, con el anaquel ya cerrado.
   *
   * ⛔ (revisión a ciegas, H3) **Sólo un 13+13 se detiene aquí.** Su servidor exige el dato y su cierre reparte el
   * trabajo. En un folio de dos vueltas el anaquel cierra como siempre —lo pendiente sube después— y el número
   * viaja tal cual (`porSubir`, `null` si no se pudo leer): una captura que el servidor nunca contesta ya no deja
   * a ese teléfono sin poder cerrar ningún anaquel.
   */
  private async alDiaParaCerrar(id: string, subirAntes: boolean, boton = 'Terminé'): Promise<{ ok: boolean; porSubir: number | null }> {
    if (subirAntes) {
      try { await this.offline.flush({ esperar: true }); } catch { /* lo que no subió se cuenta abajo */ }
    }
    let porSubir: number | null = null;
    try {
      porSubir = (await this.offline.resumenDelFolio(id)).pendientes;
    } catch { /* no se pudo leer: no es cero */ }
    const aviso = this.esTrece() ? avisoPorSubir(porSubir, boton) : null;
    this.avisoAlCerrar.set(aviso);
    if (aviso) this.senal('error');
    return { ok: !aviso, porSubir };
  }

  /** `[ICR.Z1.15]` Cierra el anaquel como vacío a propósito y trae el siguiente (mismo viaje que «Terminé»). */
  async confirmarVacio() {
    const id = this.selectedFolioId();
    const actual = this.rackActual();
    if (!id || !actual || this.cerrandoRack()) return;
    this.cerrandoRack.set(true);
    // ⛔ `[ICR.13+13.O5]` (D5) «Está vacío» también espera a que el teléfono esté al día, y lo declara.
    const alDia = await this.alDiaParaCerrar(id, true, 'Sí, está vacío');
    if (!alDia.ok) {
      // (segunda revisión a ciegas) La pregunta se queda abierta: el aviso nombra «Sí, está vacío», y ese botón
      // tiene que seguir a la vista.
      this.cerrandoRack.set(false);
      return;
    }
    // ⛔ (segunda revisión a ciegas, H-F) «Vacío» con una captura de ESTE anaquel que no ha entrado al folio: no.
    //    El servidor no la ve (por eso no lo impide), y la pantalla ofrece «vacío» según su lista local, que puede
    //    faltar. Si la cola no se pudo leer tampoco se cierra: lo que no se leyó no es cero.
    let sinEntrar: number | null = null;
    try { sinEntrar = capturasSinEntrarDelAnaquel(await this.offline.sinEntrarFor(id), actual); } catch { /* no se leyó */ }
    const avisoCola = sinEntrar === null ? avisoColaSinLeer('Sí, está vacío') : avisoAnaquelConCapturaSinEntrar(sinEntrar);
    if (avisoCola) {
      this.avisoAlCerrar.set(avisoCola);
      this.senal('error');
      this.cerrandoRack.set(false);
      if (sinEntrar !== null) this.confirmandoVacio.set(false);
      return;
    }
    const cierre = { vacio: true, por_subir: alDia.porSubir ?? undefined };
    this.svc.rackFinish(id, actual.aisle_id ?? null, { ...cierre, confirmados: this.contestadoAlCerrar(actual.aisle_id) })
      // (revisión a ciegas, H6) Con tiempo límite, como «Terminé»: una petición colgada dejaba los dos botones girando.
      .pipe(timeout(15_000), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.cerrandoRack.set(false);
          this.confirmandoVacio.set(false);
          this.toast.add({ severity: 'success', summary: actual.code + ' vacío', detail: r.siguiente?.rack ? 'Sigue ' + r.siguiente.rack.code : (r.siguiente?.motivo ?? 'No queda rack libre') });
          this.aplicarRespuestaDeLaCola(r.siguiente);
          this.refreshProgress();
        },
        error: (e) => {
          this.cerrandoRack.set(false);
          this.confirmandoVacio.set(false);
          if (this.preguntarAntesDeCerrar(e, () => this.confirmarVacio())) return;
          // ⛔ 409 RACK_VACIO_CON_CAPTURAS: ya hay algo anotado ahí. El anaquel sigue siendo tuyo.
          const cuerpo = (e as { error?: { code?: string; message?: string } })?.error;
          // (segunda revisión a ciegas, H-H) Salvo que el servidor diga que ya no lo tienes: se pide el que sí toca.
          if (esRackNoTomado(e)) this.pedirRack();
          this.toast.add({
            severity: 'warn',
            summary: cuerpo?.code === 'RACK_VACIO_CON_CAPTURAS' ? actual.code + ' ya tiene capturas' : 'No se pudo cerrar',
            detail: cuerpo?.code === 'RACK_VACIO_CON_CAPTURAS' ? 'Toca «Terminé».' : cuerpo?.message,
          });
        },
      });
  }

  /**
   * ⭐ `[ICR.M8b]` **«Terminé» cierra y trae el siguiente en el mismo viaje.** Un toque por rack,
   * no tres. El servidor decide cuál sigue, en orden de recorrido.
   */
  async terminarRack() {
    const id = this.selectedFolioId();
    if (!id || this.cerrandoRack()) return;
    this.vaciosConfirmados = [];
    // ⛔ `[ICR.13+13.O5]` (D5) Antes que nada, el teléfono al día: con capturas por subir no se pregunta ni se cierra.
    //    Vale para todo anaquel, con niveles o sin ellos (sin niveles, antes ni siquiera se intentaba subir).
    this.cerrandoRack.set(true);
    const alDia = await this.alDiaParaCerrar(id, true);
    this.cerrandoRack.set(false);
    if (!alDia.ok) return;
    // ⭐⭐ `[ICR.Z1.3]` Con niveles en el mapa, «Terminé» pregunta por cada nivel sin contar en UNA
    //    ventana («Nivel 4: ¿vacío?»).
    if (this.tira().length) {
      // `[ICR.Z1.16]` Con el anaquel compartido sólo se preguntan MIS niveles (cada dueño cierra los suyos).
      // ⛔ `[ICR.13+13.O5]` (D4) TODO nivel sin captura se pregunta: haber escaneado su etiqueta no lo declara vacío.
      const preguntar = nivelesSinVisitar(this.tiraMia());
      // (segunda revisión a ciegas, H-F) También esta primera pregunta mira antes la cola del teléfono: la tira se
      // arma con la lista local de capturas, que puede no traer una que sí está en la cola.
      if (preguntar.length) { void this.preguntarLoQueFalta(id, preguntar); return; }
      void this.enviarCierre([]);
      return;
    }
    void this.enviarCierre();
  }

  private abrirPreguntaNiveles(niveles: NivelDeLaTira[]) {
    this.respuestasNiveles.set({});
    this.preguntaNiveles.set(niveles);
  }

  /**
   * ⛔ `[ICR.13+13.O5]` (revisión a ciegas, H1) El servidor dijo que faltan niveles por contar o declarar. Antes se
   * preguntaba «¿vacío?» por todos. Pero un nivel puede faltarle al servidor porque su captura **se quedó en este
   * teléfono** (espera a que la persona diga el producto o la unidad, o fue rechazada): ése se contó, no está vacío.
   * Por ésos no se pregunta: se dice, y el anaquel no cierra hasta que la captura entre o se deshaga.
   */
  private async preguntarLoQueFalta(id: string, faltan: NivelDeLaTira[]) {
    const rack = this.rackActual();
    if (!rack) return; // sin anaquel no hay nada que cerrar ni que preguntar
    let sinEntrar: Awaited<ReturnType<InventoryOfflineService['sinEntrarFor']>> = [];
    try { sinEntrar = await this.offline.sinEntrarFor(id); }
    catch {
      // ⛔ (segunda revisión a ciegas, H-F) La cola no se pudo leer: NO se pregunta «¿vacío?» a ciegas. Lo que no se
      //    leyó no es cero. Se dice, y «Terminé» lo vuelve a intentar.
      this.vaciosConfirmados = [];
      this.senal('error');
      this.avisoAlCerrar.set(avisoColaSinLeer());
      return;
    }
    const conCaptura = nivelesConCapturaSinEntrar(faltan, sinEntrar, rack);
    if (conCaptura.length) {
      this.vaciosConfirmados = [];
      this.avisoAlCerrar.set(avisoCapturaSinEntrar(conCaptura));
      this.senal('error');
      return;
    }
    this.abrirPreguntaNiveles(faltan);
  }

  /** Cierra el anaquel. `nivelesVacios` presente (aunque sea []) = esta pantalla cuenta por nivel. */
  private async enviarCierre(nivelesVacios?: string[]) {
    const id = this.selectedFolioId();
    const actual = this.rackActual();
    if (!id || this.cerrandoRack()) return;
    this.cerrandoRack.set(true);
    this.vaciosConfirmados = nivelesVacios ?? [];
    // ⛔ `[ICR.13+13.O5]` (D5) Se vuelve a contar justo antes de mandar: entre «Terminé» y este momento pasó la
    //    ventana de niveles. El cierre DECLARA cuántas capturas faltan por subir (cero, o no se manda): en un 13+13
    //    el servidor se niega a cerrar sin ese dato.
    const alDia = await this.alDiaParaCerrar(id, false);
    if (!alDia.ok) {
      this.cerrandoRack.set(false);
      return;
    }
    // El número que se LEYÓ, no una constante: en un 13+13 es cero (o no se llega aquí); si no se pudo leer, no viaja.
    this.svc.rackFinish(id, actual?.aisle_id ?? null, { confirmados: this.contestadoAlCerrar(actual?.aisle_id), ...(nivelesVacios ? { niveles_vacios: nivelesVacios } : {}), por_subir: alDia.porSubir ?? undefined })
      // ⭐ `[ICR.Z1.19]` Con red lenta, un tiempo límite: el anaquel sigue siendo tuyo y se puede volver a tocar.
      .pipe(timeout(15_000), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.cerrandoRack.set(false);
          this.vaciosConfirmados = [];
          // ⛔ `[EA.1.5]` La tarjeta «Anotado · Deshacer esta captura» era del anaquel que se acaba de cerrar: se va con él.
          this.anotado.set(null);
          this.aplicarRespuestaDeLaCola(r.siguiente);
          this.refreshProgress();
          const sig = r.siguiente?.rack;
          // ⭐ `[ICR.13+13.FLUIDO]` Cerró su último anaquel de un 13+13: el aviso dice lo que sigue (recontar), no el
          //    motivo de la cola («…Avisa a tu supervisor»), que contradecía el botón.
          const queSigue = this.aRecontar()?.aviso ?? r.siguiente?.motivo;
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
          // ⭐ `[ICR.Z1.16]` Anaquel compartido: se cerraron sólo mis niveles y alguien sigue ahí.
          const miParte = r.cerrado?.mi_parte;
          if (miParte) {
            this.toast.add({
              severity: 'success',
              life: 3000,
              summary: textoDeMiParte(miParte, actual?.code ?? ''),
              detail: sig ? 'Sigue ' + sig.code : (r.siguiente?.ayuda ? undefined : queSigue),
            });
          } else if (typeof faltan === 'number' && faltan > 0) {
            this.toast.add({
              severity: 'warn',
              life: 2500,
              summary: (actual ? actual.code + ': ' : '') + 'faltan ' + faltan + ' producto(s)',
              detail: 'Según el mapa están en ese anaquel y no los contaste. Si ya no están ahí, sigue.',
            });
          } else {
            this.toast.add({
              severity: 'success',
              summary: actual ? 'Listo ' + actual.code : 'Anaquel cerrado',
              detail: sig ? 'Sigue ' + sig.code : (queSigue ?? 'No queda rack libre'),
            });
          }
          this.focusCode();
        },
        error: (e) => {
          this.cerrandoRack.set(false);
          if (this.preguntarAntesDeCerrar(e, () => this.enviarCierre(nivelesVacios))) return;
          // ⛔ `[ICR.Z1.3]` El servidor vio niveles sin contar (p. ej. una captura que no subió): se
          //    preguntan esos mismos. El anaquel sigue siendo tuyo.
          const cuerpo = (e as { error?: { code?: string; message?: string; niveles?: { bin_id: string }[] } })?.error;
          if (cuerpo?.code === 'NIVELES_SIN_DECLARAR' && Array.isArray(cuerpo.niveles)) {
            const ids = new Set(cuerpo.niveles.map((n) => n.bin_id));
            const faltan = this.tira().filter((n) => ids.has(n.bin_id)).map((n) => ({ ...n, estado: 'pendiente' as const }));
            if (faltan.length) { void this.preguntarLoQueFalta(id, faltan); return; }
          }
          // Cualquier otro rechazo: lo confirmado en este intento ya no vale (la tira pudo cambiar). «Terminé» empieza de nuevo.
          this.vaciosConfirmados = [];
          // (revisión a ciegas, H8) También si el servidor nombra niveles que esta tira no trae: el croquis cambió a media cuenta.
          if (cuerpo?.code === 'NIVEL_VACIO_CON_CAPTURAS' || cuerpo?.code === 'NIVELES_SIN_DECLARAR') this.pedirRack(); // la tira se refresca
          // (segunda revisión a ciegas, H-H) «No tienes ese rack tomado»: el cierre anterior sí llegó aunque el
          // teléfono lo dio por perdido, o el supervisor soltó el anaquel. Se pide el que sí toca.
          if (esRackNoTomado(e)) this.pedirRack();
          this.toast.add({ severity: 'warn', summary: 'No se pudo cerrar el anaquel', detail: cuerpo?.message ?? e?.error?.message });
        },
      });
  }

  /**
   * ⭐ `[ICR.8E.13]` `[ICR.8E.17]` Lo que el servidor pregunta antes de cerrar (409 `CONFIRMA_EL_CIERRE`). Lo contestado
   * vale para ESE anaquel y se manda con el reintento; con «Volver al anaquel» se olvida.
   */
  readonly preguntaCierre = signal<{ avisos: AvisoAlCerrar[]; reintentar: () => unknown } | null>(null);
  private cierreContestado: { aisle_id: string | null; claves: string[] } = { aisle_id: null, claves: [] };
  readonly escaneoEnCierre = signal('');
  readonly escaneoSinContestar = signal(false);
  @ViewChild('cierreDialog') cierreDialog?: ElementRef<HTMLDialogElement>;
  @ViewChild('cierreEscaneo') cierreEscaneo?: ElementRef<HTMLInputElement>;
  readonly textoDeConfirmarCierre = textoDeConfirmarCierre;

  private contestadoAlCerrar(aisleId: string | null | undefined): string[] {
    return this.cierreContestado.aisle_id === (aisleId ?? null) ? this.cierreContestado.claves : [];
  }

  /** ¿El rechazo es una pregunta? Entonces se abre la ventana y el anaquel sigue siendo de la persona. */
  private preguntarAntesDeCerrar(e: unknown, reintentar: () => unknown): boolean {
    const avisos = avisosDelCierre(e);
    if (!avisos.length) return false;
    this.preguntaCierre.set({ avisos, reintentar });
    return true;
  }

  confirmarElCierre() {
    const p = this.preguntaCierre();
    if (!p) return;
    const aisle_id = this.rackActual()?.aisle_id ?? null;
    this.cierreContestado = { aisle_id, claves: [...new Set([...this.contestadoAlCerrar(aisle_id), ...p.avisos.map((a) => a.clave)])] };
    this.preguntaCierre.set(null);
    void p.reintentar();
  }

  /** Esc o el gesto de «atrás» es la salida que no afirma nada: volver al anaquel, o corregir la cantidad. */
  alCerrarVentanaDeAntes() {
    if (this.preguntaCierre()) this.volverAlAnaquel();
    else if (this.preguntaCantidad()) this.corregirCantidadGrande();
  }

  /** «Volver al anaquel»: no se cerró nada. */
  volverAlAnaquel() {
    this.preguntaCierre.set(null);
    this.cierreContestado = { aisle_id: null, claves: [] };
    this.vaciosConfirmados = [];
    this.focusCode();
  }

  /** Un escaneo con la pregunta abierta NO la contesta. */
  alEscanearEnCierre() {
    this.escaneoEnCierre.set('');
    this.escaneoSinContestar.set(true);
    this.senal('error');
    this.cierreEscaneo?.nativeElement?.focus();
  }

  private readonly abrirVentanaDeCierre = effect(() => {
    const abierta = !!this.preguntaCierre() || !!this.preguntaCantidad();
    untracked(() => {
      if (abierta) { this.escaneoSinContestar.set(false); this.senal('pregunta'); }
      setTimeout(() => {
        const d = this.cierreDialog?.nativeElement;
        if (!d) return;
        if (abierta && !d.open) { try { d.showModal(); } catch { /* sin soporte: queda como bloque */ } this.cierreEscaneo?.nativeElement?.focus(); }
        if (!abierta && d.open) d.close();
      }, 0);
    });
  });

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
    // ⭐ `[ICR.Z1.19]` Lo que ya estaba guardado sirve desde YA (reconocer sin esperar); la descarga lo refresca.
    this.cargarCatalogoEnMemoria(id);
    if (this.catalogoEstado() !== 'listo' || !this.catalogoEnMemoria.size) this.catalogoEstado.set('bajando');
    this.svc.inventoryCatalogoDelTelefono(id)
      .pipe(timeout(60_000), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (filas) => this.offline.cacheCatalogoDelTelefono(id, filas)
          .then(() => { this.catalogoEstado.set('listo'); this.refreshCatalogoLocal(); this.cargarCatalogoEnMemoria(id); })
          .catch(() => this.prefetchCatalogoDeSiempre(id)),
        // Servidor sin la ruta nueva (o falló): el catálogo de siempre.
        error: () => this.prefetchCatalogoDeSiempre(id),
      });
  }

  /** ⭐ `[ICR.Z1.19]` Cada 10 min, de fondo y en silencio, se refresca el catálogo del teléfono. */
  private readonly refrescoDelCatalogo = (() => {
    const t = setInterval(() => {
      if (this.sessionActive() && this.offline.online() && this.selectedFolioId()) this.prefetchCatalog();
    }, 10 * 60_000);
    this.destroyRef.onDestroy(() => clearInterval(t));
    return t;
  })();

  /** El catálogo de siempre (sin unidades): respaldo cuando el del teléfono no se pudo bajar. */
  private prefetchCatalogoDeSiempre(id: string) {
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
      if (res.discarded || res.rejected) this.refreshDiscarded();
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
          if (res.discarded || res.rejected) this.refreshDiscarded();
          if (res.ambiguous) this.refreshAmbiguos();
        });
      } else if (this.offline.online() && this.offline.hayRechazoVencido()) {
        // `[ICR.T0]` A una rechazada le tocó su intento (espera de 2, 5, 15 o 30 min): sola.
        this.retrySync();
      }
      // `[ICR.T0]` Si la última lectura del avance falló, se vuelve a pedir sola: nadie tiene
      // que tocar «Reintentar» para que el avance vuelva a ser verdad.
      // `[ICR.T0]` Y también mientras haya capturas guardadas SIN fase: esperan esa lectura.
      // ⛔ Sólo si las que esperan son de ESTE folio: si son de otro, se pide el de ese folio, no éste.
      if ((this.progresoFallo() || this.esperanFaseEnEsteFolio()) && this.offline.online()) this.refreshProgress();
      this.pedirFaseDeOtrosFolios();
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
    this.skuTecleado.soltar();
    if (!this.code()) return;
    // [ICR.FL.2] Entró por el lector o tecleado: el siguiente producto también.
    this.camaraSeguida = false;
    // ⛔ [ICR.Z1.3] La etiqueta de un nivel (TC062) cambia de nivel y NUNCA se toma como producto.
    if (this.atenderEtiqueta(this.code())) return;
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
    this.limpiarAlEscanear(); // [ICR.Z1.3] la tarjeta «Anotado» se va con el siguiente escaneo
    const barcode = this.code().trim();
    const id = this.selectedFolioId();
    if (!barcode) { this.resolved.set(null); this.notFound.set(false); this.candidatos.set([]); return; }
    this.resolving.set(true);
    this.notFound.set(false);
    this.resolved.set(null);
    // ⛔ `[ICR.T0]` La unidad del producto ANTERIOR no puede quedarse pegada al nuevo.
    this.unidad.set(null);
    this.unidadConfirmada.set(false);
    this.candidatos.set([]);
    // ⭐⭐ `[ICR.Z1.19]` Primero en el TELÉFONO, al instante; al servidor sólo si aquí no está.
    if (this.reconocerEnElTelefono(barcode)) return;
    // `[ICR.M49]` El folio viaja: sin el, el servidor no puede buscar por NOMBRE (ese nivel
    // solo mira los productos del folio) y la pantalla contesta "no reconocido" por algo que
    // al capturar si resuelve.
    this.svc.resolveInventoryProduct(barcode, { countId: id })
      .pipe(timeout(2_500), takeUntilDestroyed(this.destroyRef)) // [ICR.Z1.19] sin respuesta en 2.5 s (meta: no congelar más de 3): se anota y se identifica al subir
      .subscribe({
        next: (p) => {
          this.resolved.set(p);
          this.senal('reconocido'); // [ICR.Z1.3] (5) escaneo reconocido
          // `[IC.F24]` Por defecto, la del código que trae el SKU. [ICR.Z1.3] Si este teléfono ya
          //    contó este producto, la última unidad usada (el contrato: «la última usada viene marcada»).
          this.otraUnidadAbierta.set(false);
          this.unidad.set(this.unidadPorDefecto(p));
          this.unidadConfirmada.set(true);
          this.resolving.set(false);
          if (id) this.offline.cacheProduct(id, {
            barcode, product_id: p.product_id ?? null, sku: p.sku ?? null,
            product_name: p.product_name ?? null, location: p.location ?? null,
          });
        },
        error: async (err: unknown) => {
          this.servidorNoContesto.set((err as { name?: string })?.name === 'TimeoutError');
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
              // `[ICR.T0]` Salió del catálogo descargado, que no guarda unidades: sin confirmar.
              this.unidad.set(null);
              this.unidadConfirmada.set(false);
              this.resolving.set(false);
              return;
            }
          }
          this.resolving.set(false);
          this.notFound.set(true);
          this.devolverFocoAlCodigo();
          this.senal('error'); // [ICR.Z1.3] (5) escaneo no reconocido
          this.buscarTrasNoReconocido(barcode);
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
    // `[ICR.T0]` Hasta que el servidor conteste por ESTE producto, su unidad no se sabe.
    this.unidad.set(null);
    this.unidadConfirmada.set(false);
    if (!c.product_id) { this.resolved.set(basico); this.saltarACantidad(); return; }
    this.resolving.set(true);
    this.svc.resolveInventoryProduct(c.barcode ?? c.sku ?? '', { countId: id, productId: c.product_id })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          this.resolved.set(p);
          this.unidad.set(this.unidadPorDefecto(p));
          this.unidadConfirmada.set(true);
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
    // ⛔ [ICR.Z1.3] (3) Un código tecleado por el lector en la cantidad no se confirma con su Enter.
    if (/^[0-9]$/.test(event.key)) {
      const ahora = performance.now();
      const ultima = this.teclasEnCantidad[this.teclasEnCantidad.length - 1];
      if (ultima != null && ahora - ultima > 400) this.teclasEnCantidad = [];
      this.teclasEnCantidad.push(ahora);
      return;
    }
    if (event.key === 'Enter') {
      const sospecha = pareceEscaneoEnCantidad(this.teclasEnCantidad, this.qty());
      this.teclasEnCantidad = [];
      if (sospecha) { event.preventDefault(); this.codigoEnCantidad(); return; }
      this.submit();
    }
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
  /**
   * ⭐ `[ICR.R2d]` (D16) **«No hay» se dice con el botón.** Una suma de 0 con su marca, por el mismo camino que
   * «Anotar» (local primero, la cola la sube). No con «Corregir» ni a media captura mixta: el servidor lo niega.
   */
  anotarNoHay(): void {
    if (this.submitting() || this.corrigiendo() || this.partesAnteriores().length) return;
    this.noHayPedido = true;
    void this.submit();
  }
  private noHayPedido = false;

  async submit() {
    const noHay = this.noHayPedido;
    this.noHayPedido = false;
    // ⛔ `[ICR.UI.8]` Con la ventana de cambio abierta no se registra: la persona todavía no
    //    confirmó en qué anaquel está, y la captura caería en uno de los dos sin saber cuál.
    if (this.anaquelPorConfirmar() || this.preguntaNiveles()) return;
    const id = this.selectedFolioId();
    // ⭐ `[ICR.Z1.17]` Con «¿No es este producto?» viaja el código ESCANEADO, no el nombre que se tecleó.
    const barcode = this.codigoParaAnotar();
    const sinNombre = this.sinNombre();
    // ⭐ `[ICR.Z1.4]` Captura mixta: lo ya puesto + lo tecleado ahora; viaja la suma y sus partes.
    const partesMixta = !noHay && this.partesAnteriores().length && !this.corrigiendo() ? this.partesConLaActual() : null;
    const cuerpoMixta = partesMixta && partesMixta.length ? cuerpoDeLaMixta(partesMixta) : null;
    const cuentaMixta = cuerpoMixta ? this.cuentaMixta() : null;
    const quantity = noHay ? 0 : cuerpoMixta ? cuerpoMixta.quantity : this.qty();
    // ⛔ `[ICR.Z1.3]` La etiqueta de un nivel NUNCA se guarda como producto, ni con Enter en la cantidad.
    if (barcode && this.atenderEtiqueta(barcode)) return;
    if (!id || !barcode || quantity === null || quantity === undefined) return;
    if (this.submitting()) return;
    // ⛔ (3) Un código de barras en la cantidad: el campo lo topa en 1,000,000 y ese número no se guarda.
    if (pareceEscaneoEnCantidad([], quantity) || quantity >= this.TOPE_CANTIDAD) { this.codigoEnCantidad(); return; }
    // ⛔ `[ICR.R2d]` (D16) Un 0 tecleado no se anota: la pieza dice «Si no hay, toca «No hay»». Al «Corregir» sí
    //    (el servidor no acepta «No hay» como corrección: corregir a 0 es la forma de decir que no había).
    if (!noHay && !cuerpoMixta && quantity === 0 && !this.corrigiendo()) {
      this.senal('error');
      (this.qtyInput?.nativeElement?.querySelector('input') as HTMLInputElement | null)?.focus();
      return;
    }
    // ⭐ `[ICR.8E.14]` 92,174 piezas era la clave del producto: una cantidad así se pregunta, no se niega.
    const partesParaVer = cuerpoMixta ? cuerpoMixta.partes : [{ unidad: this.unidadEnviada(), cantidad: quantity }];
    const grande = noHay ? null : cantidadQueSePregunta(partesParaVer);
    const llaveGrande = JSON.stringify([id, barcode, partesParaVer]);
    if (grande && this.cantidadConfirmada !== llaveGrande) {
      this.preguntaCantidad.set({ cantidad: grande.cantidad, unidad: grande.unidad ?? null, llave: llaveGrande });
      return;
    }
    // ⭐ `[ICR.Z1.3]` Un anaquel con niveles necesita saber en cuál: no se adivina.
    if (this.tira().length && !this.nivelActual()) {
      this.senal('error');
      this.toast.add({ severity: 'warn', life: 2500, summary: this.instruccion(), detail: 'O toca el nivel en la tira de arriba.' });
      return;
    }

    // ⭐⭐ `[ICR.Z1.14]` Lo normal SUMA; «Corregir» reemplaza. Y antes de sumar, el candado de
    //    doble toque: misma cantidad, producto y anaquel en menos de 60 s pregunta «¿Otra vez 9?».
    const corrigiendo = this.corrigiendo();
    const tipo: 'add' | 'replace' = corrigiendo ? 'replace' : 'add';
    const productoEnPantalla = this.resolved()?.product_id ?? null;
    const codigoParaIdentidad = productoEnPantalla ? (/^\d{6,14}$/.test(barcode) ? barcode : null) : barcode;
    // `[ICR.R2d]` «No hay» no pregunta «¿Otra vez?»: no suma nada.
    const sumarSinPreguntar = this.sumarSinPreguntar || noHay;
    this.sumarSinPreguntar = false;
    if (tipo === 'add' && !sumarSinPreguntar && !cuerpoMixta) {
      const ahora = Date.now();
      const previa = dobleToque(this.capturasPropias(), {
        count_id: id, product_id: productoEnPantalla, barcode: codigoParaIdentidad,
        aisle_id: this.rackElegido(), capture_pass: this.faseParaCapturar(), cantidad: quantity, unit: this.unidadEnviada(),
      }, ahora);
      if (previa) {
        this.preguntaDobleToque.set({ cantidad: quantity, previa, segundos: Math.max(1, Math.round((ahora - previa.ts) / 1000)) });
        return;
      }
    }
    this.preguntaDobleToque.set(null);

    // ⛔ `[ICR.R2d]` D18: el mismo producto, en este nivel, ya va en otra unidad → «¿2 cajas?» con un toque.
    const unidadSinPreguntar = this.unidadSinPreguntar || noHay;
    this.unidadSinPreguntar = false;
    if (tipo === 'add' && !unidadSinPreguntar && !cuerpoMixta) {
      const unidadNueva = this.unidadEnviada();
      const previa = otraUnidadQueAntes(this.capturasPropias(), {
        count_id: id, product_id: productoEnPantalla, barcode: codigoParaIdentidad,
        aisle_id: this.rackElegido(), capture_pass: this.faseParaCapturar(), cantidad: quantity, unit: unidadNueva,
        bin_id: this.nivelActual(),
      });
      if (previa && unidadNueva) {
        this.preguntaUnidad.set({ cantidad: quantity, unidad: unidadNueva, previa });
        return;
      }
    }
    this.preguntaUnidad.set(null);

    // ⛔⛔ `[ICR.M8b]` **La vuelta es la DEL RACK, no la del folio.** Un rack pasa a su segunda
    // vuelta en cuanto cierra la primera, sin esperar a que el folio entero avance (§4.6). Si acá
    // se mandara `currentPass()` —la del folio—, las capturas de la segunda vuelta de un rack
    // caerían en `count_1` y **pisarían la primera**: el doble conteo ciego quedaría en uno solo
    // y nadie lo vería, porque el número resultante es perfectamente plausible.
    // ⛔⛔ `[ICR.T0]` Sin rack, la de una lectura FRESCA del avance — nunca un 1 inventado ni una
    // guardada (sólo podría estar atrasada). Sin ninguna, `null`: la captura SE GUARDA IGUAL con
    // sus datos congelados y espera en la cola la fase (`asignarFase`). La persona sigue
    // escaneando: la regla «local primero, el escaneo nunca se pierde» manda.
    const capturePass = this.faseParaCapturar();
    if (capturePass === null) this.refreshProgress();

    this.submitting.set(true);
    const r = sinNombre ? null : this.resolved();
    const productId = r?.product_id ?? null;
    const scanUuid = this.offline.newScanUuid();

    // `[ICR.T0]` Con producto resuelto se guarda TAMBIÉN el código escaneado (si lo que se tecleó es
    // un código y no un nombre): así «la misma captura» se reconoce por cualquiera de las dos llaves.
    // El envío no cambia: si hay `product_id`, viaja ése.
    const codigoEscaneado = /^\d{6,14}$/.test(barcode) ? barcode : null;

    // ⭐ `[ICR.Z1.3]` El nivel: donde está contando; al «Corregir», el de la captura que se corrige
    //    (si es de este anaquel). Atributo, no identidad: no cambia qué suma ni qué reemplaza.
    const delCorregido = corrigiendo?.base.bin_id && this.tira().some((n) => n.bin_id === corrigiendo.base.bin_id) ? corrigiendo.base.bin_id : null;
    const binId = delCorregido ?? this.nivelActual();

    // 1) Local primero — el escaneo nunca se pierde aunque no haya red.
    this.noSeGuardo.set(false);
    try {
      await this.offline.queueScan({
        scan_uuid: scanUuid, count_id: id,
        product_id: productId, barcode: productId ? codigoEscaneado : barcode,
        // `[ICR.T0]` La vuelta que la pantalla conocía al capturar (aunque fuera vieja): si al leer
        // la fase resulta otra, la captura no se manda sola y la persona elige.
        fase_vista: this.currentPass(),
        // `[IC.F24]` Viaja con el escaneo: un conteo hecho sin red llega con su unidad.
        quantity, unit: cuerpoMixta || noHay ? null : this.unidadEnviada(), unit_factor: cuerpoMixta || noHay ? null : this.factorEnviado(),
        // ⭐ `[ICR.R2d]` «No hay» viaja marcado (D16).
        ...(noHay ? { none_found: true } : {}),
        // ⭐ `[ICR.Z1.4]` La mixta viaja con sus partes; el servidor resuelve el factor verificado de cada una.
        ...(cuerpoMixta ? { partes: cuerpoMixta.partes } : {}),
        // ⭐ `[ICR.Z1.17]` «¿No es este producto?»: el código escaneado viaja con el producto elegido.
        ...(this.codigoCruzado() && productId ? { codigo_cruzado: true } : {}),
        // `[ICR.M3]` Y con el rack donde está parada la persona, que no es donde el catálogo
        // dice que va el producto. Sin rack elegido va `null`: el montón «sin rack».
        aisle_id: this.rackElegido(),
        capture_pass: capturePass,
        // ⭐ `[ICR.Z1.14]` Qué ES: suma (lo normal) o «Corregir».
        capture_kind: tipo,
        bin_id: binId,
      });
    } catch {
      /*
        ⛔ `[ICR.13+13.O5]` (T2) **La base del teléfono no guardó la captura.** Sin esto «Anotar» se quedaba girando
        para siempre y no había aviso: la persona seguía creyendo que se había anotado. Ahora el botón se suelta, NO
        se pinta «Anotado» y se dice. Los campos se quedan como están: se vuelve a tocar «Anotar».
      */
      this.submitting.set(false);
      this.anotado.set(null);
      this.noSeGuardo.set(true);
      this.senal('error');
      return;
    }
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
    // ⛔ (auditoría visual del PM, pm-11) «Lo cuenta otro» NUNCA dice «Anotado»: si este teléfono
    //    tiene la captura del primer conteo de este producto, el segundo lo cuenta otra persona. La
    //    captura ya viajó (el servidor registra el par para el supervisor); aquí no se anota.
    if (loContasteEnElPrimero(this.capturasPropias(), { count_id: id, product_id: productId, barcode: productId ? codigoEscaneado : barcode, capture_pass: capturePass })) {
      this.anotado.set(null);
      this.noAnotado.set(textoNoSeAnoto(r?.product_name || r?.sku || barcode));
      try { if (navigator.vibrate) navigator.vibrate([40, 40, 40]); } catch { /* sin vibración */ }
      this.corrigiendo.set(null);
      this.vaciarCodigo();
      this.textoCantidad.set('');
      this.resolved.set(null);
      this.unidad.set(null);
      this.unidadConfirmada.set(false);
      this.notFound.set(false);
      this.candidatos.set([]);
      this.submitting.set(false);
      this.focusCode();
      void this.offline.flush();
      return;
    }
    // ⭐ `[ICR.Z1.14]` El renglón ya no se colapsa a mano: se DERIVA de las capturas propias con el
    //    mismo pliegue que el servidor (una corrección deja UN renglón; lo sumado muestra sus partes).
    // ⛔ `[ICR.13+13.E4]` Sin producto a la mano el nombre queda VACÍO, no el código: el renglón dice «Código …» y
    //    toma nombre y SKU en cuanto se sepan (`identificarLoAnotado`). Guardar el código como nombre lo dejaba así.
    // ⭐ `[ICR.13+13.E11]` Y el lugar por su nombre (anaquel y nivel), para que el folio sin anaquel lo diga.
    const nivelDeLaCaptura = this.tira().find((n) => n.bin_id === binId);
    const rackDeLaCaptura = this.rackActual();
    this.capturasPropias.update((cs) => [...cs, {
      scan_uuid: scanUuid, count_id: id,
      product_id: productId, barcode: productId ? codigoEscaneado : barcode,
      sku: r?.sku ?? null, nombre: sinNombre ? 'Sin nombre' : r?.product_name || null,
      aisle_id: this.rackElegido(), capture_pass: capturePass,
      cantidad: cuentaMixta?.total ?? quantity, unit: noHay ? null : cuerpoMixta ? (cuentaMixta?.total != null ? cuentaMixta.nativa : 'MIXTA') : this.unidadEnviada(), tipo, deshecha: false, ts: Date.now(), bin_id: binId,
      // `[ICR.R2d]` «No hay» se guarda en el teléfono como lo que es: la lista lo dice así.
      ...(noHay ? { noHay: true } : {}),
      anaquel: rackDeLaCaptura?.aisle_id ? rackDeLaCaptura.code : null,
      nivel: nivelDeLaCaptura ? String(nivelDeLaCaptura.nivel ?? nivelDeLaCaptura.code) : null,
    }].slice(-400));
    // ⭐ [ICR.Z1.3] Contrato §3: la tarjeta «Anotado» se queda hasta el siguiente escaneo (no es un toast).
    {
      const nueva = this.capturasPropias().find((c) => c.scan_uuid === scanUuid);
      const acum = nueva ? acumuladoPropio(this.capturasPropias(), nueva) : null;
      const conv = this.conversion();
      const nivel = nivelDeLaCaptura;
      this.anotado.set({
        scan_uuid: scanUuid, nombre: r?.product_name || r?.sku || barcode, cantidad: quantity, unidad: this.unidadEnviada(),
        piezas: conv ? conv.total : null, sinEquivalencia: this.sinEquivalencia(),
        unidadBase: (this.resolved()?.units_available ?? []).find((o) => o.es_nativa)?.unit ?? null,
        anaquel: this.rackActual()?.aisle_id ? this.rackActual()?.code ?? null : null,
        nivel: nivel ? 'nivel ' + (nivel.nivel ?? nivel.code) : null,
        llevas: acum && !acum.vivas.some((c) => (c.unit ?? null) !== (this.unidadEnviada() ?? null)) ? acum.total : null,
        sumo: (acum?.partes.length ?? 0) > 1, sinSenal: !this.offline.online(),
        // ⭐ `[ICR.Z1.4]` La mixta se dice igual que se capturó: «3 cajas + 7 piezas (= 79 piezas)».
        partesTexto: cuerpoMixta ? textoDePartes(cuerpoMixta.partes) : null,
        // `[ICR.Z1.17]` «Anotado sin nombre: 12 piezas en TC06 · nivel 2. El supervisor le pone nombre.»
        sinNombre,
        ...(cuerpoMixta ? { piezas: cuentaMixta?.total ?? null, sinEquivalencia: cuentaMixta?.total == null } : {}),
        ...(noHay ? { noHay: true, piezas: null, sinEquivalencia: false, llevas: null, sumo: false } : {}),
      });
      this.partesAnteriores.set([]);
      this.codigoCruzado.set(null);
      this.sinNombre.set(false);
    }
    this.corrigiendo.set(null);
    this.senal('anotado'); // [ICR.Z1.3] (5) distinto de «reconocido»: la captura quedó guardada
    // 3) Limpiar para el próximo escaneo — no esperamos a la red.
    this.vaciarCodigo();
    this.textoCantidad.set('');
    this.resolved.set(null);
    this.unidad.set(null);
    this.unidadConfirmada.set(false);
    this.notFound.set(false);
    this.candidatos.set([]);
    this.submitting.set(false);
    // ⭐ [ICR.FL.1] El teclado de letras se abrió para BUSCAR este producto; el siguiente llega por el
    // lector, así que el campo vuelve a no abrir teclado. Antes la señal se quedaba encendida el resto
    // del folio y cada regreso al campo tapaba media pantalla.
    this.tecladoEnCodigo.set(false);
    // `[ICR.8E.18]` En la tienda el siguiente llega por el lector; en la bodega se siguen tecleando SKU, y ahí se queda.
    if (!this.precapturando()) this.tecladoNumerico.set(false);
    // ⭐ [ICR.FL.2] Si este producto se leyó con la cámara, el siguiente también: se abre sola.
    if (this.camaraSeguida && this.scanSupported() && !this.aRecontar()) setTimeout(() => { if (!this.resolved() && !this.scanning()) void this.startScan(); }, 350);
    else this.focusCode();
    // 4) Sincronizar best-effort; refresca el avance si subió algo.
    this.offline.flush().then((res) => {
      if (res.synced) this.refreshProgress();
        this.refrescarResumen();
      if (res.discarded || res.rejected) this.refreshDiscarded();
      if (res.ambiguous) this.refreshAmbiguos();
    });
  }

  /**
   * ⛔ `[ICR.Z1.14]` La pregunta del doble toque: «¿Otra vez 9?». `previa` es la captura que se
   * parece; `segundos`, hace cuánto se hizo.
   */
  /** `[ICR.Z1.14]` La persona ya contestó «Sumar»: la siguiente captura no vuelve a preguntar. */
  private sumarSinPreguntar = false;
  readonly preguntaDobleToque = signal<{ cantidad: number; previa: CapturaPropia; segundos: number } | null>(null);
  /** `[ICR.R2d]` D18: la pregunta «¿2 cajas?» cuando aquí ya va en otra unidad. */
  readonly preguntaUnidad = signal<{ cantidad: number; unidad: string; previa: CapturaPropia } | null>(null);

  /** `[ICR.8E.14]` «¿Seguro que son 92,174 piezas?». La respuesta vale para esa misma captura (`llave`), no para la siguiente. */
  readonly preguntaCantidad = signal<{ cantidad: number; unidad: string | null; llave: string } | null>(null);
  private cantidadConfirmada: string | null = null;

  cantidadGrandeBien() {
    this.cantidadConfirmada = this.preguntaCantidad()?.llave ?? null;
    this.preguntaCantidad.set(null);
    void this.submit();
  }

  corregirCantidadGrande() {
    this.preguntaCantidad.set(null);
    // Después de que la ventana se cierra: el foco vuelve a la cantidad, con lo tecleado seleccionado para reescribirlo.
    setTimeout(() => {
      const campo = this.qtyInput?.nativeElement?.querySelector('input') as HTMLInputElement | null;
      campo?.focus();
      campo?.select();
    }, 50);
  }

  @ViewChild('dobleDialog') dobleDialog?: ElementRef<HTMLDialogElement>;
  @ViewChild('dobleEscaneo') dobleEscaneo?: ElementRef<HTMLInputElement>;
  readonly escaneoEnDoble = signal('');
  readonly dobleEscaneoNo = signal(false);
  /**
   * [ICR.Z1.3] La pregunta abre un dialog MODAL con su señal («pregunta»). El foco va a un campo del
   * lector dentro del dialog: si fuera a «Sumar», el Enter del lector lo contestaría solo.
   */
  private readonly abrirPreguntaDoble = effect(() => {
    const abierta = !!this.preguntaDobleToque() || !!this.preguntaUnidad();
    untracked(() => {
      this.dobleEscaneoNo.set(false);
      if (abierta) this.senal('pregunta');
      setTimeout(() => {
        const d = this.dobleDialog?.nativeElement;
        if (!d) return;
        if (abierta && !d.open) { try { d.showModal(); } catch { /* sin soporte */ } this.dobleEscaneo?.nativeElement?.focus(); }
        if (!abierta && d.open) d.close();
      }, 0);
    });
  });
  /** Un escaneo con la pregunta abierta NO la contesta. */
  alEscanearEnDoble() {
    this.escaneoEnDoble.set('');
    this.dobleEscaneoNo.set(true);
    this.senal('error');
    this.dobleEscaneo?.nativeElement?.focus();
  }

  /** «Sumar»: sí había más. Se registra igual que siempre, sin volver a preguntar. */
  sumarDobleToque() {
    this.preguntaDobleToque.set(null);
    this.sumarSinPreguntar = true;
    void this.submit();
  }

  /** La persona ya contestó la unidad: la siguiente captura no vuelve a preguntar. */
  private unidadSinPreguntar = false;

  /** «Sí, 2 cajas»: se anota como está. */
  anotarEnLaNueva() {
    this.preguntaUnidad.set(null);
    this.unidadSinPreguntar = true;
    void this.submit();
  }

  /** «No, 2 piezas»: el mismo número, en la unidad de antes. */
  anotarEnLaDeAntes() {
    const q = this.preguntaUnidad();
    this.preguntaUnidad.set(null);
    if (!q?.previa.unit) return;
    const u = q.previa.unit;
    if ((this.resolved()?.units_available ?? []).some((o) => o.unit === u)) {
      this.tocarUnidad(u);
    } else {
      this.unidad.set(ComercialInventoryCountComponent.OTRA);
      this.otraUnidad.set(u);
    }
    this.unidadSinPreguntar = true;
    void this.submit();
  }

  /** «Era el mismo»: no se anota nada y se limpia para el siguiente escaneo. */
  eraElMismo() {
    this.preguntaDobleToque.set(null);
    this.vaciarCodigo();
    this.textoCantidad.set('');
    this.resolved.set(null);
    this.unidad.set(null);
    this.unidadConfirmada.set(false);
    this.notFound.set(false);
    this.candidatos.set([]);
    this.toast.add({ severity: 'info', summary: 'No se anotó', detail: 'Era el mismo.' });
    this.focusCode();
  }

  /**
   * ⭐ `[ICR.Z1.13]` El mapa pone el producto en pantalla en OTRO anaquel: dónde (nunca cuánto).
   * `null` = no hay nada que avisar o no se sabe.
   */
  readonly avisoDelMapa = computed<string[] | null>(() => {
    const ubicacion = this.resolved()?.location ?? null;
    const anaquel = this.rackActual()?.code ?? null;
    return ubicadoEnOtroAnaquel(ubicacion, anaquel);
  });

  /**
   * ⛔ `[ICR.UI.18]` Cualquier toque que deje el foco fuera del campo lo regresa (regla en `conteo-foco.ts`). Corre
   * después del clic, cuando el botón ya hizo lo suyo y la ventana que abre (si abre una) ya tiene el foco.
   */
  alTocarLaPantalla(ev?: Event): void {
    const blanco = ev?.target as Element | null;
    // Un botón junto a su propio campo de texto (buscar en la lista de pendientes) se queda con su foco.
    const tocoUnBoton = !!blanco?.closest?.('button, a, [role="button"]') && !blanco?.closest?.('[data-foco-propio]');
    setTimeout(() => {
      const campo = this.codeInput?.nativeElement ?? null;
      const activo = document.activeElement as HTMLElement | null;
      const hayVentana = this.buscadorAbierto()
        || !!document.querySelector('dialog[open], .ic-scan-overlay, .ic-vacio[role="alertdialog"]');
      if (debeVolverAlCampo({
        tocoUnBoton,
        etiqueta: activo && activo !== document.body ? activo.tagName : null,
        editable: !!activo?.isContentEditable,
        hayVentana,
        campoVisible: !!campo && campo.offsetParent !== null,
        cantidadEnPantalla: this.puedeAnotar(),
      }) && campo) {
        // Sin desplazar: la persona acaba de abrir una lista y la vista se queda donde la dejó.
        campo.focus({ preventScroll: true });
      }
    }, 80);
  }

  /** ⛔ `[ICR.FL.E4]` El lector teclea aunque nada tenga el foco: la primera tecla lo regresa y cae en el campo. */
  private readonly soltarTeclasAlSalir = (() => {
    const oir = (ev: KeyboardEvent) => this.alTeclearSinCampo(ev);
    document.addEventListener('keydown', oir, true);
    return this.destroyRef.onDestroy(() => document.removeEventListener('keydown', oir, true));
  })();

  alTeclearSinCampo(ev: KeyboardEvent): void {
    const activo = document.activeElement as HTMLElement | null;
    if (!teclaSinCampo({
      tecla: ev.key,
      conModificador: ev.ctrlKey || ev.altKey || ev.metaKey,
      etiqueta: activo && activo !== document.body ? activo.tagName : null,
      editable: !!activo?.isContentEditable,
    })) return;
    const cantidad = this.qtyInput?.nativeElement?.querySelector('input') as HTMLInputElement | null;
    const campo = this.campoDelLector(cantidad);
    if (!campo) return;
    // La cantidad no ve esta primera tecla: se anota aquí para que un código siga sin confirmarse como cantidad.
    if (campo === cantidad && /^[0-9]$/.test(ev.key)) this.teclasEnCantidad = [performance.now()];
    campo.focus({ preventScroll: true });
  }

  /** El campo que espera al lector: el de la ventana abierta, la cantidad del producto en pantalla o el código. */
  private campoDelLector(cantidad: HTMLInputElement | null): HTMLInputElement | null {
    const ventana = document.querySelector('dialog[open]');
    if (ventana) return ventana.querySelector<HTMLInputElement>('input:not([disabled])');
    if (document.querySelector('.ic-scan-overlay, .ic-vacio[role="alertdialog"]')) return null;
    const campo = this.puedeAnotar() ? cantidad : this.codeInput?.nativeElement ?? null;
    return campo && campo.offsetParent !== null ? campo : null;
  }

  /**
   * ⛔ `[ICR.UI.18]` Un rechazo se ve en cuanto llega, venga de donde venga el envío. La cola sube sola al volver la
   * señal (`window.online`) y con su temporizador, y la pantalla sólo releía lo rechazado tras SUS envíos: la tarjeta
   * seguía en «Anotado» y el chip no salía hasta el siguiente escaneo. Cualquier cambio en los contadores de la cola
   * relee las listas del folio.
   */
  private releerTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly soltarReleerAlSalir = this.destroyRef.onDestroy(() => { if (this.releerTimer) clearTimeout(this.releerTimer); });
  private readonly releerAlCambiarLaCola = effect(() => {
    this.offline.pending();
    this.offline.rechazadas();
    this.offline.reemplazadas();
    this.offline.esperandoEleccion();
    // Una ráfaga de escaneos mueve los contadores muchas veces: se relee una vez, cuando se calma.
    untracked(() => {
      if (this.releerTimer) clearTimeout(this.releerTimer);
      this.releerTimer = setTimeout(() => {
        this.releerTimer = null;
        if (!this.selectedFolioId()) return;
        this.refreshDiscarded();
        this.refreshAmbiguos();
        // ⭐ `[ICR.13+13.E4]` Subió algo (o el supervisor nombró un «sin nombre»): lo anotado por código toma su nombre.
        this.identificarLoAnotado(true);
      }, 300);
    });
  });

  /**
   * ⛔ `[ICR.FL.C12]` Vacía el código Y el campo en el mismo instante. El lector manda las teclas y el Enter antes de que la
   * pantalla se repinte: el dato pasa de vacío a vacío, Angular no ve cambio y el texto se queda en el campo; el siguiente
   * escaneo se le pegaba («TC063TC064»). Lo tapaba la selección tardía de `focusCode`.
   */
  private vaciarCodigo() {
    this.cantidadConfirmada = null; // `[ICR.8E.14]` lo contestado era de la captura que se va
    this.code.set('');
    const el = this.codeInput?.nativeElement;
    if (el) el.value = '';
  }

  private focusCode() {
    const antes = this.code();
    setTimeout(() => {
      // ⭐ `[ICR.13+13.FLUIDO]` Sin anaquel en un 13+13 el campo está plegado: el siguiente paso es «Recontar».
      if (this.aRecontar()) { this.recontarBtn?.nativeElement?.focus(); return; }
      const el = this.codeInput?.nativeElement;
      // ⛔ [ICR.FL.C10] Si el siguiente escaneo ya está entrando, no se selecciona: la tecla que sigue borraba lo que llevaba
      // y el código llegaba sin sus primeros dígitos (medido en prod el 2026-12-24: 6 de 16 lecturas seguidas sin pausa).
      if (el && document.activeElement === el && el.value && el.value !== antes) return;
      el?.focus();
      el?.select();
    }, 50);
  }

  slotLabel(slot: string): string {
    // `[ICR.T0]` Guardada sin fase: sube sola en cuanto se lea la fase del folio.
    if (slot === 'sin_fase') return 'esperando su conteo';
    if (slot === 'count_1') return 'primer conteo';
    if (slot === 'count_2') return 'segundo conteo';
    return 'reconteo';
  }
}
