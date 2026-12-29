import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, OnDestroy, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TableModule } from 'primeng/table';
import { firstValueFrom } from 'rxjs';
import { DENOMINACIONES_MXN, warehouseName } from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SucursalPickerComponent } from '../../../shared/components/sucursal-picker/sucursal-picker.component';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { COPIA_CAJA_VIEJA_MS, HalladoCatalogo, ProductoPrecio, REFRESCO_COPIA_CAJA_MS, ResultadoBusqueda, SucursalVerificador, VerificadorService, copiaSirveParaCobrar } from '../verificador.service';
import { GavetaService } from '../gaveta.service';
import { todayMx } from '../../../core/utils/mx-date';
import { nombreDe } from '../mostrador-catalogo';
import { uuidV4 } from '../../../core/utils/uuid';
import { motivoHttp, type ErrorHttpLike } from '../../almacen/shared/http-motivo';
import { LibroCajaService } from '../caja-libro/libro-caja.service';
import { avisoDelLibro } from '../caja-libro/aviso-libro';
import { TOPE_TECLAS_EN_ESPERA, seEncola, sinDobleGolpe, textoTrasTecla, ultimaAccionTras, type TeclaEnEspera, type UltimaAccion } from '../caja-libro/teclas-en-espera';
import type { Acto } from '../caja-libro/libro-caja';
import {
  actoCorte, actoGavetaAbierta, actoRenglonQuitado, actoSensorGaveta, actoRetiro, actoTicketCancelado, actoTicketCerrado, actoTurnoAbierto, actoTurnoCerrado,
} from '../caja-libro/actos-caja';
import { EsperaADistancia, claveDe, enPalabras, renglonEnTexto, type FinDeEspera, type PorAutorizar } from '../caja-libro/a-distancia';
import { AutorizacionCajaService, SIN_VALIDAR, conAutorizacion, type Autorizado, type Sello } from '../caja-libro/autorizacion-caja';
import type { ActoAutorizable } from '@megadulces/contracts/pos/autorizacion-caja';
import { esperadoEnGaveta, type TurnoDelLibro } from '../caja-libro/turno-del-libro';
import { retiroCabe } from '../caja-libro/retiro-cabe';
import {
  MOTIVOS_DEVOLUCION, actoTicketDevuelto, actoTicketImpreso, efectivoDelTicket, lineasDelTicket, marcaConCopia, porQueNoSeDevuelve,
  reembolsosEnPalabras, ticketsDelTurno, type TicketDelTurno,
} from '../caja-libro/tickets-del-turno';
import type { DatosTicketCaja } from '../caja-libro/ticket-de-caja';
import { formaPorCodigo } from '../caja-libro/formas-de-pago';
import { limiteQueRige, nivelDeGaveta, type LimiteDelTurno, type NivelGaveta } from '../caja-libro/limite-gaveta';
import { LimiteGavetaService } from '../caja-libro/limite-gaveta.service';
import type { LimiteGavetaRespuesta } from '@megadulces/contracts/pos/protocolo-caja';
import { ClientesCajaService, buscarClientesCaja, clienteDelTicket, identidadDeCliente, type ClienteCaja } from '../caja-libro/clientes-caja';
import { errorReferencia, formaPorTecla, normalizarReferencia, type EtiquetaForma, type FormaDePago } from '../caja-libro/formas-de-pago';
import { pagoDesdeTerminal, TERMINAL_DE_PAGO, type DatosTerminal } from '../caja-libro/terminal-de-pago';
import { MARCA_PRACTICA, ticketDeCaja } from '../caja-libro/ticket-de-caja';
import { imprimirTicketVenta } from '../../comercial/ticket-venta';
import { AgenteCajaService } from '../agente-caja.service';
import { PIE_PRACTICA_CORTO, bloquesTicketMostrador, escPosDeBloques } from '../ticket-mostrador';
import { huellaTokenFactura, ligaFactura, nuevoTokenFactura } from '../caja-libro/token-factura';
import { asentadoEnElLibro, claveTicketEnCurso, decidirRecuperacion, hayQueGuardar, leerTicketEnCurso, type TicketEnCurso } from '../caja-libro/ticket-en-curso';
import {
  ESPERA_LARGA_MS, actoTicketEnEspera, actoTicketRetomado, claveEnEspera, leerEnEspera, losQueEsperan, marcarDeEspera, minutosEnEspera, numeroSiguiente,
  porQueNoEspera, productosDeLaEspera, type TicketEnEspera,
} from '../caja-libro/tickets-en-espera';
import { CLAVE_SUCURSAL_DE_LA_CAJA, bloqueoDeLaCaja } from '../caja-libro/quien-vende';
import {
  EscalonCaja, LineaCaja, MOTIVOS_QUITAR, abreGavetaAlCobrar, bloqueoPorGaveta, edadTexto, errorEfectivo, esCorreccionInmediata, importeRenglon, leerComando,
  leerImporte, leerPeso, moverConteo, pesos, siguienteSinContar, PIEZAS_MAXIMAS, cantidadParaPrecio, comoGramos, conMayoreo, pesoDudoso, r3, avisoTrasEntrar, precioDeOrigen, precioRenglon, r2, teclaTrasCobrar, totalesCaja,
  type OrdenGaveta, type UltimoEscaneo,
} from '../caja-motor';

/**
 * [PDV.31] Caja de mostrador — MODO PRÁCTICA.
 *
 * Una sola pantalla para vender, buscar, cobrar y pedir autorización, operada sólo con teclado
 * (FASE_PDV_ANEXO_CAJERO.md). [PDV.AUT.1] El precio sale de la copia de precios guardada en el equipo (la manda la Suite,
 * que la arma del ODS; se refresca cada 30 min): la caja no le pregunta a nadie en cada escaneo.
 * Las 5 preguntas (diseno §0b) están contestadas en ese anexo, §10.
 *
 * [PDV.R1b] Cada acto (turno, ticket, renglón quitado, cancelación, retiro) se escribe primero en el libro de
 * la caja (IndexedDB) y de ahí sube a la central, marcado como simulación (`practica: true`); la pantalla confirma después de guardarlo.
 *
 * Lo que NO hace todavía, y lo dice en pantalla: no imprime, no abre el cajón,
 * no lo manda a Kepler (eso espera D0 y D1 de la fase) y no aplica promociones por cantidad (el
 * precio es lista + escalera; el motor único es PDV.11). [PDV.QR] A quien autoriza lo comprueba la central por el QR de su
 * teléfono o su PIN de respaldo; mientras nadie de la sucursal se registre, el PIN no se valida contra el
 * servidor: la autorización real es PDV.23.
 *
 * Primario = el total (al cobrar: lo que falta; al terminar: el cambio) · secundario = el ticket ·
 * terciario = códigos, impuestos y teclas.
 */
type Estado = 'venta' | 'cobro' | 'cobrado';
/** `[PDV.TPV]` La referencia es la del comprobante; `origen` dice si la tecleó la cajera o la contestó la terminal. */
interface Pago {
  forma: EtiquetaForma; recibido: number; aplicado: number; cambio: number;
  referencia: string | null; origen: 'manual' | 'terminal'; terminal: DatosTerminal | null;
}
/** `escaneo`: lo dijo un escaneo; el siguiente producto que entra al ticket lo deja sin efecto y lo quita. */
interface Aviso { tipo: 'error' | 'aviso' | 'ok'; texto: string; escaneo?: boolean }
/** [PDV.AUT] AUT.2: `corte` es el conteo ciego que cierra el turno (DT2). */
/** `vals[i]`: piezas de la denominación i; `undefined` = todavía no se cuenta (se puede volver con ↑ ↓ o un clic). */
interface Conteo { tipo: 'apertura' | 'retiro' | 'corte'; i: number; vals: (number | undefined)[]; pin: boolean }
/** `quedan`: con «Se escaneó de más», cuántas piezas se queda el cliente; ausente = todavía no se pregunta o no aplica. */
interface Autorizacion { accion: 'quitar' | 'bajar' | 'cancelar'; indice: number; motivo: number; quedan?: number }
/** «Se escaneó de más» en {@link MOTIVOS_QUITAR}, contado desde 1 como lo teclea la cajera. */
const MOTIVO_DE_MAS = 2;
/** Un Enter repetido al cobrar no puede cerrar la pantalla del cambio antes de que se lea. */
const ESPERA_TRAS_COBRAR_MS = 1500;
interface TurnoCaja { desde: string; cajera: string; fondo: number; retiros: { folio: string; monto: number; hora: string }[]; limite: LimiteDelTurno | null }

const CANAL_CLIENTE = 'md-caja-cliente';

/** [PDV.AUT] La hora del acto (HH:MM en México); con día si no es de hoy, para que un turno de ayer no parezca de hoy. */
function horaDelActo(iso: string): string {
  const d = new Date(iso);
  const hora = d.toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false });
  const dia = (x: Date) => x.toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit' });
  return dia(d) === dia(new Date()) ? hora : dia(d) + ' ' + hora;
}

@Component({
  selector: 'app-tienda-caja',
  standalone: true,
  imports: [NgTemplateOutlet, TableModule, FreshnessPillComponent, LoadStateComponent, SucursalPickerComponent],
  providers: [EsperaADistancia],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <!-- [PDV.DIS] Pedir la autorización a quien no está en la tienda: la misma pieza en el conteo, al quitar o cancelar y al devolver. -->
  <ng-template #aDistancia>
    @if (espera.viva(); as x) {
      <div class="cj-dist">
        <div class="cj-fila"><b>Se le pidió a {{ aQuien(x.a_quien) }}</b><span class="num" aria-hidden="true">vence en {{ espera.falta() }}</span></div>
        <div class="cj-sub">{{ x.sin_red ? 'La Suite no contesta: se sigue preguntando. ' : 'En cuanto conteste, la caja sigue sola. ' }}El QR y el PIN todavía sirven.</div>
        <button type="button" class="cj-hb" tabindex="-1" (click)="anularSolicitud()">Anular la solicitud <kbd>Esc</kbd></button>
      </div>
    } @else if (seOfrece()) {
      <button type="button" class="cj-hb cj-pide" tabindex="-1" [disabled]="espera.pidiendo()" (click)="pedirADistancia()">{{ espera.pidiendo() ? 'Pidiendo…' : 'Pedir a distancia' }} <kbd>F9</kbd></button>
    }
  </ng-template>
  <div class="cj" [class.cj-verif]="verificando()">
    <header class="cj-head">
      <h1 class="cj-titulo">Caja</h1>
      @if (sucursalPropia) { <span class="cj-suc"><i class="pi pi-building" aria-hidden="true"></i>{{ nombreSucursal(sucursalPropia) }}</span> }
      @else { <app-sucursal-picker [(valor)]="sucursal" placeholder="Elige la sucursal" etiqueta="Sucursal de la caja" /> }
      <!-- [PDV.UI.6] Arriba sólo lo que identifica la caja, lo que pide actuar AHORA y las teclas de cada venta.
           Lo de una vez al día (pantalla del cliente, gaveta, cerrar turno, fondo) vive en «Turno y equipo». -->
      <span class="cj-practica" role="note"><i class="pi pi-info-circle" aria-hidden="true"></i>
        Simulación: no va a Kepler ni aplica promociones</span>
      @if (avisoLibro(); as al) {
        @if (al.tono === 'neutro') { <span class="cj-sub" role="status"><i [class]="al.icono" aria-hidden="true"></i> {{ al.texto }}</span> }
        @else { <span class="cj-chip cj-libro" [class.cj-chip-warn]="al.tono === 'aviso'" [class.cj-chip-bad]="al.tono === 'mal'" role="status"><i [class]="al.icono" aria-hidden="true"></i>{{ al.texto }}</span> }
      }
      @if (respaldoEnTicket(); as r) { <span class="cj-chip cj-chip-warn" role="status">Precios del respaldo de {{ r }}: la Suite no contestó</span> }
      @else if (copiaCaja(); as c) {
        @if (c.vieja) { <span class="cj-chip cj-chip-warn" role="status">Precios de {{ c.edad }}: no se han podido actualizar</span> }
        @else { <app-freshness-pill measures="data" [since]="c.generado" label="Copia de precios" [staleAfterSec]="2700" /> }
      }
      @else if (datosAl(); as d) { <app-freshness-pill measures="data" [since]="d" label="Precios de la Suite" [staleAfterSec]="900" /> }
      @if (turno()) {
        @if (nivelGaveta() === 'maximo') { <span class="cj-chip cj-chip-bad" role="status">La gaveta pasó el máximo: haz un retiro (F8) para seguir vendiendo</span> }
        @else if (nivelGaveta() === 'aviso') { <span class="cj-chip cj-chip-warn" role="status">Gaveta cerca del máximo: conviene un retiro (F8)</span> }
        @else if (nivelGaveta() === 'sin_limite') { <span class="cj-sub" role="status"><i class="pi pi-info-circle" aria-hidden="true"></i> Sin límite de gaveta fijado</span> }
      }
      <!-- [PDV.SEG] G2: el sensor no avisa: se dice fijo, en rojo, hasta que vuelva (la caja sigue abriendo la gaveta al cobrar). -->
      @if (cajon.sensorCaido()) { <span class="cj-chip cj-chip-bad" role="status">Gaveta sin sensor: revisa su cable a la impresora</span> }
      @else {
      @switch (cajon.estado()) {
        @case ('abierta') { <span class="cj-chip cj-chip-bad" role="status">Gaveta abierta: ciérrala para cobrar</span> }
        @case ('cerrada') { <span class="cj-sub"><i class="pi pi-lock" aria-hidden="true"></i> Gaveta cerrada</span> }
        @case ('sin_sensor') { <span class="cj-chip cj-chip-warn" role="status">La impresora no reporta la gaveta: no se sabe si está cerrada</span> }
      }
      }
      <span class="cj-acciones">
        <button type="button" class="cj-hb" tabindex="-1" [class.cj-hb-on]="buscandoCliente()" (click)="abrirClientes()">Cliente <kbd>F5</kbd></button>
        <button type="button" class="cj-hb" tabindex="-1" [class.cj-hb-on]="verificando()" (click)="abrirVerificador()">Verificar precio <kbd>F6</kbd></button>
        @if (turno() && (esperando().length || (estado() === 'venta' && tot().renglones))) {
          <button type="button" class="cj-hb" tabindex="-1" [class.cj-hb-on]="verEspera() !== null" [class.cj-espera-hay]="esperando().length > 0" [class.cj-espera-larga]="esperaLarga()" (click)="teclaEspera()">{{ esperando().length ? esperando().length + ' en espera' + (esperaLarga() ? ', ' + minutosEspera(esperando()[0]) + ' min' : '') : 'Poner en espera' }} <kbd>F3</kbd></button>
        }
        @if (turno()) {
          <button type="button" class="cj-hb" tabindex="-1" [class.cj-hb-on]="conteo()?.tipo === 'corte'" (click)="cerrarTurno()">Corte <kbd>F7</kbd></button>
          <button type="button" class="cj-hb" tabindex="-1" [class.cj-hb-on]="conteo()?.tipo === 'retiro'" (click)="retiro()">Retiro <kbd>F8</kbd></button>
        }
        <span class="cj-menu-ancla">
          <button type="button" class="cj-hb" tabindex="-1" aria-haspopup="true" [attr.aria-expanded]="menu()" [class.cj-hb-on]="menu()" (click)="alternarMenu()">Turno y equipo <i class="pi pi-chevron-down" aria-hidden="true"></i></button>
          @if (menu()) {
            <div class="cj-menu" role="menu">
              @if (turno(); as t) {
                <div class="cj-menu-info">Turno de {{ t.cajera }} desde {{ t.desde }} · fondo {{ dinero(t.fondo) }} · {{ t.retiros.length }} retiro(s) · {{ t.limite ? 'aviso ' + dinero(t.limite.aviso) + ', máximo ' + dinero(t.limite.maximo) : 'sin límite de gaveta' }}</div>
                <button type="button" role="menuitem" class="cj-menu-op" (click)="menu.set(false); cerrarTurno()">Corte y cierre del turno</button>
              }
              @if (puedeRegistrarCaja && suc() && !libro.resumen().identidad?.registrada) {
                <button type="button" role="menuitem" class="cj-menu-op" [disabled]="registrando()" (click)="menu.set(false); registrarCaja()">Registrar caja</button>
              }
              <button type="button" role="menuitem" class="cj-menu-op" [disabled]="actualizandoPrecios()" (click)="menu.set(false); actualizarPrecios()">Actualizar precios</button>
              <button type="button" role="menuitem" class="cj-menu-op" (click)="menu.set(false); abrirCliente()">Abrir la pantalla del cliente</button>
              @if (!cajon.soportado) { <div class="cj-menu-info">Gaveta: este navegador no la maneja (usa Chrome o Edge)</div> }
              @else if (cajon.estado() === 'desconectada') {
                <button type="button" role="menuitem" class="cj-menu-op" (click)="menu.set(false); conectarGaveta()">Conectar gaveta<span class="cj-menu-nota">Se abre una vez para calibrarla. Por el programa de la caja o por puerto COM</span></button>
              } @else if (cajon.sensorCaido()) {
                <!-- [PDV.SEG] G5: arreglado el cable, la caja tiene que poder volver a probar el sensor sin recargar. -->
                <button type="button" role="menuitem" class="cj-menu-op" (click)="menu.set(false); conectarGaveta()">Volver a conectar la gaveta<span class="cj-menu-nota">Ya revisado el cable: se abre una vez para probar su sensor</span></button>
              } @else { <div class="cj-menu-info">Gaveta conectada</div> }
              @switch (agente.estado()) {
                @case ('listo') { <div class="cj-menu-info">Programa de la caja {{ agente.version() }} · impresora {{ agente.responde() === false ? 'no contesta' : 'contesta' }}</div> }
                @case ('sin_llave') { <div class="cj-menu-info">Programa de la caja emparejado con otro navegador: pide a Sistemas que lo vuelva a emparejar</div> }
              }
            </div>
          }
        </span>
      </span>
    </header>

    <app-load-state [loading]="cargando()" [error]="errorCarga()" [isEmpty]="!sucursal()" emptyIcon="pi-building"
                    emptyTitle="Elige la sucursal de esta caja" emptyHint="Los precios y la búsqueda salen del catálogo de esa sucursal."
                    (retry)="prepararSucursal()">
    <main class="cj-main">
      <section class="cj-trabajo" aria-label="Ticket en curso">
        <div class="cj-cmd">
          <label class="cj-cmd-caja" for="cj-cmd">
            <span class="cj-modo">{{ modo() }}</span>
            <input #cmd id="cj-cmd" class="cj-cmd-input" autocomplete="off" spellcheck="false"
                   [type]="ocultar() ? 'password' : 'text'" [placeholder]="placeholder()"
                   [value]="texto()" (input)="alTeclear($any($event.target).value)" (blur)="reenfocar()" />
          </label>
          @if (buscandoCliente() && texto().trim()) {
            <ul class="cj-res" role="listbox" aria-label="Clientes registrados">
              @for (c of clientesHit(); track c.id ?? c.clave; let i = $index) {
                <li role="option" [attr.aria-selected]="i === hitCliente()" class="cj-res-i" [class.cj-on]="i === hitCliente()" (mousedown)="elegirCliente(i, $event)">
                  <span><b>{{ c.nombre }}</b>@if (c.nombre_comercial) { <span class="cj-sub"> · {{ c.nombre_comercial }}</span> }</span>
                  <span class="cj-sub mono">{{ identidad(c) }}</span>
                </li>
              } @empty { <li class="cj-res-i cj-sub">Ningún cliente registrado con «{{ texto().trim() }}».</li> }
              @if (clientesTotal() > clientesHit().length) { <li class="cj-res-i cj-sub">{{ clientesHit().length }} de {{ clientesTotal() }}: escribe más para acotar.</li> }
            </ul>
          }
          @if (!buscandoCliente() && (resultados().length || buscandoTexto())) {
            <ul class="cj-res" role="listbox" aria-label="Resultados de la búsqueda">
              @for (h of resultados(); track h.codigo; let i = $index) {
                <li role="option" [attr.aria-selected]="i === hit()" class="cj-res-i" [class.cj-on]="i === hit()" (mousedown)="elegir(i, $event)">
                  <span><b>{{ h.nombre }}</b> <span class="cj-sub mono">{{ h.codigo }}</span></span>
                  <span class="cj-sub num">{{ unidadesTexto(h) }}</span>
                </li>
              } @empty { <li class="cj-res-i cj-sub">Buscando en el catálogo de la sucursal…</li> }
            </ul>
          }
        </div>
        @if (verificando()) {
          <div class="cj-verif-banda" role="status"><b>Verificador de precios</b><span>Lo que escanees NO entra al ticket</span><span><kbd>Esc</kbd> {{ conteo() ? 'vuelve al conteo' : 'vuelve a la venta' }}</span></div>
        }
        @if (aviso(); as a) { <div [class]="'cj-aviso ' + claseAviso(a.tipo)" role="status">{{ a.texto }}</div> }

        <div class="cj-ticket">
          <div class="cj-cap"><b>Ticket {{ folio() }}</b>@if (estado() === 'cobrado') { <span class="cj-sello"><i class="pi pi-check-circle" aria-hidden="true"></i> Cobrado</span> }@if (cliente(); as c) { <span><b>{{ c.nombre }}</b> · <span class="mono">{{ identidad(c) }}</span></span> } @else { <span>Público en general</span> }<span class="cj-der">{{ tot().renglones }} renglones</span></div>
          <!-- Edgar, 2026-12-19: el último producto que se agrega se ve ARRIBA, para que siempre se vea lo que entra. Sólo se pinta
               al revés: el orden del ticket (libro, ticket impreso) y el índice de cada renglón no cambian. -->
          <p-table [value]="vista()" tableStyleClass="surf-table surf-table--plain surf-table--sticky" [scrollable]="true" scrollHeight="flex">
            <ng-template #header>
              <tr><th>Producto</th><th>Present.</th><th class="comm-num">Cantidad</th><th class="comm-num">Precio</th><th class="comm-num">Importe</th></tr>
            </ng-template>
            <ng-template #body let-r>
              @let l = r.l; @let i = r.i;
              <tr [attr.data-i]="i" [class.cj-sel]="i === sel()" [class.cj-quitado]="!!l.quitado" [class.cj-flash]="i === destello()" (mousedown)="seleccionar(i, $event)">
                <td>
                  <div class="cj-desc">{{ l.nombre }}</div>
                  <div class="cj-sub"><span class="mono">{{ l.codigo }}</span> · {{ tasaTexto(l) }}@if (l.respaldo) { · <span class="cj-resp">precio de respaldo</span> }</div>
                  @if (empujon(l); as e) { <div class="cj-empujon">{{ e }}</div> }
                  @if (l.quitado) { <div class="cj-sub">Quitado · {{ l.quitado.motivo }} · {{ l.quitado.quien }}</div> }
                </td>
                <td><span class="cj-u">{{ l.unidad }}</span>
                  @if (i === sel() && l.presentaciones.length > 1 && !l.quitado) { <div class="cj-sub mono">F4 cambia</div> }</td>
                <td class="comm-num cj-cant">{{ l.granel ? l.cantidad.toFixed(3) + ' kg' : l.cantidad }}</td>
                <td class="comm-num">{{ dinero(precio(l)) }}
                  @if (!l.quitado && precio(l) < l.lista) { <div class="cj-mayoreo">antes {{ dinero(l.lista) }}</div> }</td>
                <td class="comm-num cj-imp">{{ dinero(importe(l)) }}</td>
              </tr>
            </ng-template>
            <ng-template #emptymessage>
              <tr><td colspan="5" class="cj-vacio">{{ turno() ? 'Caja lista. Escanea el primer producto.' : 'Abre el turno: cuenta el fondo en el panel de la derecha.' }}</td></tr>
            </ng-template>
          </p-table>
        </div>
      </section>

      <aside class="cj-panel" aria-live="polite">
        @if (avisoBloqueo(); as b) {
          <div class="cj-box cj-box-act" role="status">
            <div class="cj-h2">{{ b.titulo }}</div>
            <div class="cj-sub">{{ b.texto }}</div>
            @if (b.clave === 'sin_registrar' && puedeRegistrarCaja) { <button type="button" class="cj-hb" [disabled]="registrando()" (click)="registrarCaja()">Registrar caja</button> }
            @if (b.clave === 'turno_ajeno') { <button type="button" class="cj-hb" (click)="cerrarTurno()">Corte <kbd>F7</kbd></button> }
          </div>
        }
        @if (conteoVivo(); as c) {
          <div class="cj-box cj-box-act">
            <span class="cj-lbl">{{ c.tipo === 'apertura' ? 'Abrir turno · cuenta el fondo que recibes' : c.tipo === 'corte' ? 'Corte del turno · conteo ciego' : 'Retiro de efectivo · conteo ciego' }}</span>
            <div class="cj-sub">{{ c.tipo === 'apertura' ? 'Cuenta por pieza; la caja suma. Quien autoriza (encargada, jefe de zona o Dirección) confirma el fondo contigo.' : c.tipo === 'corte' ? 'Cuenta todo lo que hay en la gaveta. La caja no dice cuánto debería haber: la diferencia la ve tu encargada.' : 'La caja no dice cuánto hay en la gaveta: lo cuentas tú y lo cuenta quien lo recibe.' }}</div>
            <div class="cj-dens">
            @for (d of denomsMx; track d.key; let i = $index) {
              <div class="cj-fila cj-den" [class.cj-den-on]="i === c.i && !c.pin" (mousedown)="elegirDenominacion(i, $event)">
                <span>{{ d.label }} <span class="cj-sub">{{ d.familia }}</span></span>
                <span class="num">{{ c.vals[i] === undefined ? '—' : c.vals[i] + ' = ' + dinero((c.vals[i] ?? 0) * d.valor) }}</span>
              </div>
            }
            </div>
            <div class="cj-fila"><b>{{ c.tipo === 'apertura' ? 'Fondo contado' : c.tipo === 'corte' ? 'Contaste' : 'Retiras' }}</b><span class="cj-grande">{{ dinero(sumaConteo()) }}</span></div>
            @if (!autorizaConQr()) { <div class="cj-chip cj-chip-warn" role="status">En esta caja todavía no consta nadie que autorice: la encargada, el jefe de zona o Dirección registra su teléfono en «Autorizar en caja».</div> }
            @if (c.i >= denomsMx.length) {
              <div class="cj-h3">{{ c.tipo === 'retiro' ? 'Quien recibe' : 'Quien autoriza' }} pasa el QR de su teléfono por el lector.</div>
              <div class="cj-sub">Sin teléfono: teclea su PIN de respaldo y Enter.{{ c.tipo === 'corte' ? ' Con eso se cierra el turno y ya no se puede cambiar.' : c.tipo === 'apertura' ? ' Con eso se abre el turno con este fondo.' : '' }}</div>
              <ng-container [ngTemplateOutlet]="aDistancia" />
            }
          </div>
        } @else if (auth(); as a) {
          <div class="cj-box cj-box-act">
            <span class="cj-lbl">Pide supervisor</span>
            <div class="cj-h2">{{ authTitulo() }}</div>
            <div class="cj-sub">El total pasa de {{ dinero(tot().total) }} a {{ dinero(authTotalDespues()) }}. Nada se borra: queda tachado.</div>
            @for (m of motivos; track m; let i = $index) {
              <div class="cj-opt" [class.cj-opt-on]="a.motivo === i + 1"><kbd>{{ i + 1 }}</kbd>{{ m }}</div>
            }
            @if (pideQuedan()) { <div class="cj-h3">¿Cuántas se lleva el cliente? Tecléalas arriba y Enter. Con 0 se quita el renglón.</div> }
            @else if (a.motivo) { <div class="cj-h3">Quien autoriza pasa el QR de su teléfono por el lector.</div><div class="cj-sub">Sin teléfono: teclea su PIN de respaldo y Enter.</div> <ng-container [ngTemplateOutlet]="aDistancia" /> }
            @else { <div class="cj-sub">Elige el motivo con su número.</div> }
            @if (deEspera()) { <div class="cj-chip cj-chip-warn" role="status">Este ticket estuvo en espera: se cobra. Sólo lo autoriza la encargada, el jefe de zona o Dirección{{ libroActivo() ? ', y Prevención lo ve' : '' }}.</div> }
          </div>
        } @else if (verEspera() !== null) {
          <div class="cj-box cj-box-act">
            <span class="cj-lbl">Tickets en espera · {{ esperando().length }}</span>
            <div class="cj-chip cj-chip-bad" role="status">No entregues la mercancía: están sin cobrar</div>
            <div class="cj-tks" role="listbox" aria-label="Tickets en espera">
              @for (x of esperando(); track x.ticket.ticket_id; let i = $index) {
                <div class="cj-opt cj-tk" role="option" [attr.aria-selected]="i === verEspera()" [class.cj-opt-on]="i === verEspera()">
                  <span class="mono">{{ x.ticket.folio }}</span><span>{{ hora(x.desde) }}</span><span>{{ minutosEspera(x) }} min</span>
                  <span class="num">{{ dinero(totalEspera(x)) }}</span>
                  <span class="cj-sub">{{ x.ticket.cliente ? x.ticket.cliente.nombre + ' · ' : '' }}{{ productosEspera(x) }}</span>
                </div>
              }
            </div>
            <div class="cj-sub">Uno en espera sólo se cobra. Para cancelarlo se retoma y lo autoriza la encargada, el jefe de zona o Dirección.</div>
          </div>
        } @else if (tickets(); as tk) {
          <div class="cj-box cj-box-act">
            @if (tk.devolver && tk.lista[tk.i]; as t) {
              <span class="cj-lbl">Devolver el ticket entero · pide supervisor</span>
              <div class="cj-h2">{{ t.folio }} · {{ dinero(t.total) }}</div>
              @for (r of reembolsos(t); track $index) { <div class="cj-sub">{{ r }}</div> }
              @for (m of motivosDevolucion; track m; let i = $index) {
                <div class="cj-opt" [class.cj-opt-on]="tk.devolver.motivo === i + 1"><kbd>{{ i + 1 }}</kbd>{{ m }}</div>
              }
              @if (tk.devolver.motivo) { <div class="cj-h3">Quien autoriza pasa el QR de su teléfono por el lector.</div><div class="cj-sub">Sin teléfono: teclea su PIN de respaldo y Enter.</div> <ng-container [ngTemplateOutlet]="aDistancia" /> }
              @else { <div class="cj-sub">Elige el motivo con su número.</div> }
            } @else {
              <span class="cj-lbl">Tickets cobrados en este turno · {{ tk.lista.length }}</span>
              @if (!tk.lista.length) { <div class="cj-h3">Todavía no hay tickets cobrados en este turno.</div> }
              <div class="cj-tks" role="listbox" aria-label="Tickets cobrados en este turno">
                @for (t of tk.lista; track t.ticket_id; let i = $index) {
                  <div class="cj-opt cj-tk" role="option" [attr.aria-selected]="i === tk.i" [class.cj-opt-on]="i === tk.i" [class.cj-tk-on]="i === tk.i">
                    <span class="mono">{{ t.folio }}</span><span>{{ hora(t.at) }}</span><span>{{ formasDe(t) }}</span>
                    <span class="num">{{ dinero(t.total) }}</span>
                    @if (t.devuelto) { <span class="cj-chip cj-chip-warn">Devuelto</span> }
                    @else if (t.impresiones) { <span class="cj-sub">Impreso {{ t.impresiones }} {{ t.impresiones === 1 ? 'vez' : 'veces' }}</span> }
                  </div>
                }
              </div>
              <div class="cj-sub">Sólo los de este turno: después del corte, la devolución se hace en Kepler.</div>
            }
          </div>
        } @else if (buscandoCliente()) {
          <div class="cj-box cj-box-act">
            <span class="cj-lbl">Cliente del ticket</span>
            @if (cliente(); as c) {
              <div class="cj-h2">{{ c.nombre }}</div>
              <div class="cj-sub mono">{{ identidad(c) }}</div>
            } @else { <div class="cj-h2">Público en general</div> }
            <div class="cj-sub">Busca por nombre, RFC, clave o celular entre los clientes dados de alta.</div>
            @if (edadClientes(); as e) { <div class="cj-sub">{{ e }}</div> }
            @if (clientesCaja.sinPermiso()) { <div class="cj-chip cj-chip-warn" role="status">Tu usuario no tiene permiso para bajar la lista de clientes. Pide a Sistemas el permiso de la caja.</div> }
            @else if (!edadClientes()) { <div class="cj-chip cj-chip-warn" role="status">Este equipo no tiene la lista de clientes: se baja cuando haya red.</div> }
          </div>
        } @else if (verificando()) {
          <div class="cj-box cj-box-act">
            <span class="cj-lbl">Verificador de precios · no se agrega al ticket</span>
            @if (verificado(); as p) {
              <div class="cj-h2">{{ p.nombre }}</div>
              <div class="cj-sub"><span class="mono">{{ p.codigo }}</span> · {{ tasaProducto(p) }}</div>
              @if (verificadoRespaldo(); as r) { <div class="cj-chip cj-chip-warn">Precio de respaldo de {{ r }}</div> }
              @for (u of p.unidades; track u.u) {
                <div class="cj-fila"><b>{{ u.u }}</b><span class="cj-grande">{{ dinero(u.precio_con_iva) }}</span></div>
              }
              @for (t of p.mayoreo; track $index) { <div class="cj-mayoreo">Desde {{ t.desde }} {{ t.palabra }}: {{ dinero(t.precio_con_iva) }} c/u</div> }
            } @else { <div class="cj-h2">Escanea o escribe el producto que pregunta el cliente.</div> }
          </div>
        } @else if (estado() === 'venta') {
          <div class="cj-box">
            <span class="cj-lbl">Total</span>
            <div class="cj-total">{{ dinero(tot().total) }}</div>
            <div class="cj-sub">{{ tot().articulos }} artículos · IVA {{ dinero(tot().iva) }} e IEPS {{ dinero(tot().ieps) }} incluidos</div>
            @if (tot().ahorro > 0) { <div class="cj-ahorro">Ahorro por mayoreo {{ dinero(tot().ahorro) }}</div> }
          </div>
          @if (cajon.estado() === 'abierta') {
            <div class="cj-aviso cj-error" role="alert">Cierra la gaveta para cobrar.
              <!-- [PDV.SEG] R9: un sensor en corto se queda en «abierta» y bloquea el cobro; tras 30 s hay salida, y queda en el libro. -->
              @if (gavetaLarga()) { <button type="button" class="cj-hb cj-ya-cerrada" tabindex="-1" (click)="gavetaYaCerrada()">Ya está cerrada</button> }
            </div>
          }
          <button type="button" class="cj-cta" tabindex="-1" [disabled]="!tot().renglones || cajon.estado() === 'abierta'" (click)="cobrar('')">Cobrar <kbd>F12</kbd></button>
          @if (lineaSel(); as l) {
            <div class="cj-box">
              <span class="cj-lbl">{{ esUltimo() ? 'Último escaneo' : 'Renglón seleccionado' }}</span>
              <div class="cj-h3">{{ l.quitado ? 'Quitado: ' : '' }}{{ l.nombre }} · {{ l.granel ? l.cantidad.toFixed(3) + ' kg' : l.cantidad + ' ' + l.unidad }} · {{ dinero(importe(l)) }}</div>
              @if (!l.quitado) {
                <div class="cj-teclas">
                  @if (!l.granel) { <span><kbd>+</kbd> <kbd>-</kbd> cantidad</span> } @else { <span><kbd>+</kbd> sumar peso</span> }
                  @if (l.presentaciones.length > 1) { <span><kbd>F4</kbd> presentación</span> }
                  <span><kbd>F10</kbd> quitar</span><span><kbd>↑</kbd><kbd>↓</kbd> otro renglón</span>
                </div>
              }
            </div>
          }
        } @else if (estado() === 'cobro') {
          <div class="cj-box">
            <span class="cj-lbl">Por cobrar</span>
            <div class="cj-total">{{ dinero(saldo()) }}</div>
            <div class="cj-fila"><span>Recibido</span><span class="cj-grande">{{ recibidoVivo() === null ? '—' : dinero(recibidoVivo()!) }}</span></div>
            <div class="cj-fila"><span>Cambio</span><span class="cj-grande">{{ cambioVivo() }}</span></div>
          </div>
          @if (refPendiente(); as r) {
            <div class="cj-box cj-box-act">
              <span class="cj-lbl">{{ r.forma.etiqueta }} · {{ dinero(r.importe) }}</span>
              <div class="cj-h3">{{ r.forma.tarjeta ? 'Cobra en la terminal y teclea el número de autorización del comprobante' : 'Teclea la clave de rastreo de la transferencia' }}</div>
              <div class="cj-sub"><kbd>Enter</kbd> aplica el pago · <kbd>Esc</kbd> no lo aplica</div>
            </div>
          }
          @if (pagos().length) {
            <div class="cj-box"><span class="cj-lbl">Pagos aplicados</span>
              @for (p of pagos(); track $index) { <div class="cj-fila"><span>{{ p.forma }}{{ p.referencia ? ' · ref. ' + p.referencia : '' }}{{ p.cambio ? ' · cambio ' + dinero(p.cambio) : '' }}</span><span class="num">{{ dinero(p.aplicado) }}</span></div> }
            </div>
          }
        } @else {
          <div class="cj-box cj-box-ok">
            <span class="cj-lbl">{{ hayEfectivo() ? 'Cambio' : 'Cobrado con ' + formasTexto() }}</span>
            <div class="cj-total cj-cambio">{{ dinero(hayEfectivo() ? cambioTotal() : tot().total) }}</div>
            <div class="cj-sub">Recibido {{ dinero(recibidoTotal()) }} · total {{ dinero(tot().total) }} · {{ formasTexto() }}</div>
          </div>
          @if (cajon.estado() === 'abierta') {
            <div class="cj-aviso cj-error" role="status">Entrega el cambio y cierra la gaveta: con la gaveta abierta no se cobra el siguiente ticket.
              @if (gavetaLarga()) { <button type="button" class="cj-hb cj-ya-cerrada" tabindex="-1" (click)="gavetaYaCerrada()">Ya está cerrada</button> }
            </div>
          }
          <div class="cj-aviso cj-ok">Ticket {{ folio() }} cobrado. Simulación: no se mandó a Kepler. @if (faltaImprimir()) { <b>Estuvo en espera: entrega la mercancía con su ticket impreso.</b> } <kbd>F9</kbd> imprime el ticket. Para el siguiente, <kbd>Enter</kbd>, escanea su primer producto o da <kbd>F5</kbd> para elegir su cliente.</div>
        }
      </aside>
    </main>
    </app-load-state>

    <footer class="cj-pie" aria-label="Teclas de este momento">
      @if (espera.viva()) { <span>QR, o PIN y <kbd>Enter</kbd></span><span><kbd>Esc</kbd> anular la solicitud</span> }
      @else if (conteoVivo(); as c) { <span>Teclea cuántas piezas y <kbd>Enter</kbd> (vacío = 0)</span><span><kbd>↑</kbd> <kbd>↓</kbd> corregir otra</span><span><kbd>Esc</kbd> {{ c.tipo === 'apertura' ? 'empezar de nuevo' : c.tipo === 'corte' ? 'no cortar todavía' : 'no retirar' }}</span> }
      @else if (pideQuedan()) { <span>Teclea cuántas se lleva el cliente y <kbd>Enter</kbd></span><span><kbd>Esc</kbd> no hacerlo</span> }
      @else if (auth()) { <span><kbd>1</kbd>–<kbd>4</kbd> motivo</span><span>QR, o PIN y <kbd>Enter</kbd></span><span><kbd>Esc</kbd> no hacerlo</span> }
      @else if (verEspera() !== null) { <span>Elige con <kbd>↑</kbd><kbd>↓</kbd></span><span><kbd>Enter</kbd> retomarlo para cobrar</span><span><kbd>Esc</kbd> volver a vender</span> }
      @else if (tickets(); as tk) {
        @if (tk.devolver) { <span><kbd>1</kbd>–<kbd>4</kbd> motivo</span><span>QR, o PIN y <kbd>Enter</kbd> devuelve</span><span><kbd>Esc</kbd> no devolver</span> }
        @else { <span>Elige con <kbd>↑</kbd><kbd>↓</kbd></span><span><kbd>F9</kbd> reimprimir (sale «COPIA»)</span><span><kbd>F10</kbd> devolver el ticket</span><span><kbd>Esc</kbd> volver a vender</span> }
      }
      @else if (buscandoCliente()) { <span>Escribe nombre, RFC, clave o celular y elige con <kbd>↑</kbd><kbd>↓</kbd></span><span><kbd>Enter</kbd> ponerlo en el ticket</span><span><kbd>Enter</kbd> vacío = público en general</span><span><kbd>Esc</kbd> volver a vender</span> }
      @else if (verificando()) { <span>Escanea el código, o escribe parte del nombre y elige con <kbd>↑</kbd><kbd>↓</kbd></span><span><kbd>Enter</kbd> ver el precio</span><span><kbd>F9</kbd> ver todos</span><span><kbd>Esc</kbd> {{ conteo() ? 'volver al conteo' : 'volver a vender' }}</span> }
      @else if (sumandoPeso()) { <span>Teclea el peso que se suma, por ejemplo <b>.250</b></span><span><kbd>Enter</kbd> sumarlo</span><span><kbd>Esc</kbd> dejarlo igual</span> }
      @else if (estado() === 'venta') { <span><kbd>Enter</kbd> agregar</span><span><kbd>5*</kbd>código cantidad</span><span>letras o <kbd>F9</kbd> buscar</span><span><kbd>F5</kbd> cliente</span><span><kbd>F2</kbd> tickets del turno</span><span><kbd>F3</kbd> {{ tot().renglones ? 'poner en espera' : 'ver en espera' }}</span><span><kbd>Ctrl</kbd>+<kbd>Supr</kbd> cancelar ticket</span><span><b>250 <kbd>F12</kbd></b> cobra $250 en efectivo</span> }
      @else if (estado() === 'cobro') { <span>Teclea lo que te dieron</span><span><b><kbd>Enter</kbd> efectivo</b> (vacío = exacto)</span><span><kbd>F2</kbd> crédito</span><span><kbd>F3</kbd> débito</span><span><kbd>F4</kbd> transferencia</span><span><kbd>Esc</kbd> volver</span> }
      @else { <span>Escanea o teclea para el siguiente cliente</span><span><kbd>F5</kbd> cliente del siguiente</span><span><kbd>F9</kbd> imprimir ticket</span><span><kbd>F2</kbd> tickets del turno</span> }
    </footer>
  </div>
  `,
  styles: [`
    :host { display: block; height: calc(100dvh - 6.25rem); min-height: 32rem; }
    .cj { display: flex; flex-direction: column; height: 100%; min-height: calc(100dvh - 7.5rem); background: var(--surface-ground); color: var(--text-main); font-size: var(--fs-lg); }
    /* El envoltorio de estados es el hijo flexible: sin esto el ticket no crece y sobra fondo abajo. */
    .cj > app-load-state { flex: 1; min-height: 0; display: flex; flex-direction: column; }
    .cj-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-4); padding: var(--sp-2) var(--sp-4); background: var(--card-bg); border-bottom: 1px solid var(--border-color); }
    .cj-titulo { margin: 0; font-size: var(--fs-h3); font-weight: 700; }
    .cj-practica { display: inline-flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--warn-soft-fg); background: var(--warn-soft-bg); border-radius: var(--r-pill); padding: var(--sp-1) var(--sp-3); }
    .cj-acciones { margin-left: auto; display: inline-flex; gap: var(--sp-2); }
    .cj-hb { display: inline-flex; align-items: center; gap: var(--sp-2); height: 2.25rem; padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); color: var(--text-main); font: inherit; font-size: var(--fs-sm); font-weight: 600; cursor: pointer; }
    .cj-hb:hover { background: var(--surface-hover-bg); }
    .cj-chip { font-size: var(--fs-sm); font-weight: 600; border-radius: var(--r-pill); padding: var(--sp-1) var(--sp-3); }
    .cj-chip-warn { background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .cj-chip-bad { background: var(--bad-soft-bg); color: var(--bad-fg); }
    .cj-espera-hay { background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .cj-espera-larga { background: var(--bad-soft-bg); color: var(--bad-fg); border-color: var(--bad-fg); }
    .cj-libro { display: inline-flex; align-items: center; gap: var(--sp-1); }
    .cj-dens { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 var(--sp-3); font-size: var(--fs-body); }
    .cj-suc { display: inline-flex; align-items: center; gap: var(--sp-2); font-weight: 600; }
    .cj-den { padding: var(--sp-1) var(--sp-2); border-radius: var(--r-sm); cursor: pointer; }
    .cj-den-on { background: var(--surface-selected-bg); box-shadow: inset 3px 0 0 var(--action); }
    .cj-hb-on { border-color: var(--action); color: var(--action); }
    .cj-grupo { font-size: var(--fs-sm); color: var(--text-muted); white-space: nowrap; }
    .cj-grupo b { color: var(--text-main); margin-right: var(--sp-1); }
    .cj-menu-ancla { position: relative; }
    .cj-menu { position: absolute; right: 0; top: calc(100% + var(--sp-1)); z-index: 20; min-width: 18rem; display: flex; flex-direction: column; padding: var(--sp-1); background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); box-shadow: var(--shadow-float); }
    .cj-menu-op { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: var(--sp-2) var(--sp-3); border: 0; border-radius: var(--r-sm); background: transparent; color: var(--text-main); font: inherit; font-size: var(--fs-body); text-align: left; cursor: pointer; }
    .cj-menu-op:hover, .cj-menu-op:focus-visible { background: var(--surface-hover-bg); }
    .cj-menu-op:focus-visible { outline: 2px solid var(--action-ring); outline-offset: -2px; }
    .cj-menu-info { padding: var(--sp-2) var(--sp-3); font-size: var(--fs-sm); color: var(--text-muted); }
    .cj-menu-nota { font-size: var(--fs-sm); color: var(--text-muted); }
    .cj-main { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(20rem, 27rem); gap: var(--sp-4); padding: var(--sp-4); }
    @media (max-width: 60rem) { .cj-main { grid-template-columns: 1fr; } }
    .cj-trabajo { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: var(--sp-3); }
    .cj-cmd { position: relative; }
    .cj-cmd-caja { display: flex; align-items: center; gap: var(--sp-3); height: 4.25rem; padding: 0 var(--sp-4); background: var(--card-bg); border: 2px solid var(--action); border-radius: var(--r-lg); }
    .cj-modo { min-width: 5.5rem; font-size: var(--fs-xs); font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--action); }
    .cj-cmd-input { flex: 1; min-width: 0; border: 0; outline: 2px solid transparent; background: transparent; color: var(--text-main); font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--fs-h2); }
    /* El anillo lo lleva la caja que envuelve al campo (focus-within); el contorno transparente sigue visible en Alto Contraste. */
    .cj-cmd-caja:focus-within { box-shadow: 0 0 0 3px var(--action-ring); }
    /* La regla global input:focus (styles.css, !important) dibujaba un SEGUNDO recuadro dentro de la caja.
       Un solo marco: el foco ya lo dice la caja; el contorno transparente queda para Alto Contraste. */
    .cj-cmd-input:focus { outline: 2px solid transparent !important; }
    .cj-cmd-input::placeholder { font-family: var(--font-body); font-size: var(--fs-lg); color: var(--text-faint); }
    .cj-res { position: absolute; z-index: 5; left: 0; right: 0; top: calc(100% + var(--sp-1)); margin: 0; padding: 0; list-style: none; background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-lg); box-shadow: var(--shadow-float); overflow: hidden; }
    .cj-res-i { display: flex; justify-content: space-between; gap: var(--sp-3); padding: var(--sp-2) var(--sp-4); border-bottom: 1px solid var(--border-color); cursor: pointer; }
    .cj-on { background: var(--surface-selected-bg); box-shadow: inset 3px 0 0 var(--action); }
    .cj-aviso { border-radius: var(--r-lg); padding: var(--sp-3) var(--sp-4); font-weight: 600; }
    .cj-ya-cerrada { margin-left: var(--sp-3); }
    .cj-error { background: var(--bad-soft-bg); color: var(--bad-fg); border: 2px solid var(--bad-border); }
    .cj-warn { background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .cj-ok { background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .cj-ticket { flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-lg); overflow: hidden; }
    .cj-cap { display: flex; gap: var(--sp-3); align-items: baseline; padding: var(--sp-2) var(--sp-3); border-bottom: 1px solid var(--border-color); font-size: var(--fs-sm); color: var(--text-muted); }
    .cj-sello { display: inline-flex; align-items: center; gap: var(--sp-1); padding: 2px var(--sp-3); border-radius: var(--r-pill); background: var(--ok-soft-bg); color: var(--ok-soft-fg); font-weight: 700; }
    .cj-cap b { color: var(--text-main); font-size: var(--fs-body); }
    .cj-der { margin-left: auto; }
    .cj-sel td { background: var(--surface-selected-bg); }
    .cj-sel td:first-child { box-shadow: inset 4px 0 0 var(--action); }
    .cj-flash td { animation: cj-fl .3s ease-out; }
    @keyframes cj-fl { from { opacity: .45; } to { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .cj-flash td { animation: none; } }
    .cj-quitado td { color: var(--text-faint); }
    .cj-quitado .cj-desc { text-decoration: line-through; }
    .cj-desc { font-weight: 600; font-size: var(--fs-lg); }
    .cj-sub { font-size: var(--fs-sm); color: var(--text-faint); }
    .cj-empujon { font-size: var(--fs-sm); font-weight: 700; color: var(--ok-fg); }
    .cj-resp { color: var(--warn-soft-fg); font-weight: 600; }
    .cj-mayoreo { white-space: nowrap; }
    /* Modo verificador: otro color de captura, una banda que lo dice y el ticket apagado, para que nadie crea que está vendiendo. */
    .cj-verif-banda { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-4); align-items: baseline; padding: var(--sp-3) var(--sp-4); border-radius: var(--r-lg); background: var(--text-main); color: var(--card-bg); border: 2px solid transparent; font-size: var(--fs-lg); }
    .cj-verif-banda b { text-transform: uppercase; letter-spacing: .04em; }
    .cj-verif-banda kbd { color: var(--text-main); }
    .cj-verif .cj-cmd-caja { border-color: var(--text-main); border-style: dashed; }
    .cj-verif .cj-modo { color: var(--text-main); }
    .cj-verif .cj-ticket { opacity: .35; }
    .cj-mayoreo, .cj-ahorro { font-size: var(--fs-sm); font-weight: 600; color: var(--ok-fg); }
    .cj-ahorro { font-size: var(--fs-body); }
    .cj-u { display: inline-block; font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--fs-xs); font-weight: 600; padding: 0 var(--sp-2); border-radius: var(--r-sm); background: var(--text-main); color: var(--card-bg); }
    .cj-ticket th.comm-num, .cj-ticket td.comm-num { text-align: right; }
    .cj-cant { font-family: var(--font-mono, ui-monospace, monospace); font-weight: 600; font-size: var(--fs-lg); white-space: nowrap; }
    .cj-imp { font-weight: 700; font-size: var(--fs-lg); }
    .cj-vacio { padding: var(--sp-6) var(--sp-3); color: var(--text-faint); }
    .cj-panel { min-height: 0; display: flex; flex-direction: column; gap: var(--sp-3); }
    .cj-box { display: flex; flex-direction: column; gap: var(--sp-1); background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-lg); padding: var(--sp-4); }
    .cj-box-act { border: 2px solid var(--action); }
    .cj-box-ok { border: 2px solid var(--ok-border); }
    .cj-lbl { font-size: var(--fs-xs); letter-spacing: .06em; text-transform: uppercase; font-weight: 600; color: var(--text-faint); }
    .cj-total { font-size: var(--text-display-xl); font-weight: 700; line-height: 1.05; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
    .cj-grande { font-size: var(--fs-h2); font-weight: 700; font-variant-numeric: tabular-nums; }
    .cj-h2 { font-size: var(--fs-h3); font-weight: 700; }
    .cj-h3 { font-size: var(--fs-lg); font-weight: 600; }
    .cj-fila { display: flex; justify-content: space-between; align-items: baseline; gap: var(--sp-3); }
    .cj-teclas, .cj-pie { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-4); font-size: var(--fs-sm); color: var(--text-muted); }
    .cj-dist { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-2); margin-top: var(--sp-2); padding: var(--sp-3); border-radius: var(--r-md); background: var(--surface-hover-bg); }
    .cj-dist .cj-fila { align-self: stretch; }
    .cj-pide { align-self: flex-start; margin-top: var(--sp-2); }
    .cj-opt { display: flex; gap: var(--sp-2); align-items: center; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .cj-opt-on { border: 2px solid var(--text-main); font-weight: 700; }
    .cj-tks { display: flex; flex-direction: column; gap: var(--sp-1); max-height: 22rem; overflow-y: auto; overscroll-behavior: contain; }
    .cj-tk { display: grid; grid-template-columns: auto auto 1fr auto; gap: var(--sp-1) var(--sp-3); font-variant-numeric: tabular-nums; }
    .cj-tk > :nth-child(n + 5) { grid-column: 1 / -1; }
    .cj-cta { height: 4rem; width: 100%; border: 2px solid transparent; border-radius: var(--r-lg); background: var(--action); color: var(--action-ink); font: inherit; font-size: var(--fs-h3); font-weight: 700; display: flex; align-items: center; justify-content: center; gap: var(--sp-3); cursor: pointer; }
    .cj-cta:disabled { opacity: .4; cursor: not-allowed; }
    .cj-cta:focus-visible, .cj-hb:focus-visible { outline: 2px solid var(--action-ring); outline-offset: 2px; }
    .cj-pie { padding: var(--sp-2) var(--sp-4); background: var(--card-bg); border-top: 1px solid var(--border-color); }
    kbd { font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--fs-xs); font-weight: 600; border: 1px solid var(--border-color); border-bottom-width: 2px; border-radius: var(--r-sm); padding: 0 var(--sp-1); background: var(--card-bg); color: var(--text-main); }
    .cj-cta kbd { background: transparent; color: var(--action-ink); border-color: var(--action-ink); }
    .mono { font-family: var(--font-mono, ui-monospace, monospace); }
    .num { font-variant-numeric: tabular-nums; }
  `],
})
export class TiendaCajaComponent implements OnDestroy {
  private readonly svc = inject(VerificadorService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  @ViewChild('cmd') private cmd?: ElementRef<HTMLInputElement>;

  readonly motivos = MOTIVOS_QUITAR;
  readonly motivosDevolucion = MOTIVOS_DEVOLUCION;
  /** `[PDV.SEG]` F2: los tickets cobrados del turno, para reimprimir (con registro) o devolver (D9). */
  readonly tickets = signal<{ lista: TicketDelTurno[]; i: number; devolver: { motivo: number } | null } | null>(null);
  /** Cuántas veces se imprimió el ticket que se acaba de cobrar: la siguiente impresión es esa copia. */
  private impresionesActual = 0;
  /** La caja es de UNA sucursal: la del usuario, si la tiene (entonces no se ofrece elegir otra). */
  readonly sucursalPropia = inject(AuthService).user()?.warehouse_code || null;
  nombreSucursal(c: string): string { return warehouseName(c); }
  // [PDV.AUT] AUT.2 (DI, DT1): el turno, el retiro y el corte son de la caja y de su libro. Ya no lee los turnos de Kepler
  // ni guarda arqueos en ellos: el arqueo de un turno de Kepler se captura en Arqueo de Tienda.
  readonly cajon = inject(GavetaService);
  /** `[PDV.AGT]` El programa local de la caja: si esta PC lo tiene, el ticket sale por él (sin diálogo de impresión). */
  protected readonly agente = inject(AgenteCajaService);
  readonly denomsMx = DENOMINACIONES_MXN;
  private readonly yo = (inject(AuthService).user()?.username || '').trim().toUpperCase();
  // ── Turno de la caja: fondo, gaveta ciega, retiros y corte. Con el libro activo, se reconstruye de él al abrir ──
  readonly turno = signal<TurnoCaja | null>(null);
  /** La sucursal cuyo turno ya se buscó en el libro (una vez por sucursal y por apertura de la pantalla). */
  private turnoBuscadoEn: string | null = null;
  readonly conteo = signal<Conteo | null>(null);
  private readonly efectivoVendido = signal(0);
  /**
   * [PDV.AUT] AUT.3 — El límite de gaveta de este equipo, como lo dio la central (o lo guardado, sin red). Ya no hay
   * números en la pantalla: la regla vive en la Suite, con dueño y vigencia.
   */
  readonly limiteCaja = signal<LimiteGavetaRespuesta | null>(null);
  private readonly limites = inject(LimiteGavetaService);
  private readonly autorizaciones = inject(AutorizacionCajaService);
  /** [PDV.QR] Alguien de la sucursal ya registró su teléfono o su PIN: la caja pide el QR y dice que el PIN es el respaldo. */
  readonly autorizaConQr = signal(false);
  // ── [PDV.DIS] Autorizar a distancia ──
  readonly espera = inject(EsperaADistancia);
  /** La sucursal lo tiene prendido. Se lee con las llaves de quienes autorizan. */
  private readonly distanciaPrendida = signal(false);
  private readonly enLinea = signal(navigator.onLine);
  /** Lo que ya contestaron a distancia y todavía no se aplica: lo toma {@link autorizar}, una sola vez. */
  private selloListo: { acto: ActoAutorizable; sello: Sello } | null = null;
  readonly aQuien = enPalabras;
  private limiteBuscadoEn: string | null = null;
  private readonly gaveta = computed(() => {
    const t = this.turno();
    return t ? r2(t.fondo + this.efectivoVendido() - t.retiros.reduce((a, x) => a + x.monto, 0)) : 0;
  });
  // [PDV.AUT] AUT.2: el turno es siempre el de la caja, así que el límite siempre aplica y F8 (el retiro propio)
  // siempre lo puede bajar. Antes, con turnos de Kepler, no aplicaba para no trabar la caja (PDV.R0).
  // [PDV.AUT] AUT.3 (DL3, DL4): con el límite que regía al abrir el turno; sin límite fijado, se dice y no frena.
  readonly nivelGaveta = computed((): NivelGaveta => {
    const t = this.turno();
    return t ? nivelDeGaveta(this.gaveta(), t.limite) : 'ok';
  });
  /** [PDV.MOS] El conteo que recibe lo tecleado. Con el verificador abierto, ninguno: un código escaneado no son billetes. */
  readonly conteoVivo = computed(() => (this.verificando() ? null : this.conteo()));
  /** «Se escaneó de más»: falta decir cuántas piezas se queda el cliente. */
  readonly pideQuedan = computed(() => {
    const a = this.auth(), l = a ? this.lineas()[a.indice] : null;
    return !!a && !!l && a.accion === 'quitar' && a.motivo === MOTIVO_DE_MAS && a.quedan === undefined && !l.granel && l.cantidad > 1;
  });
  /** El PIN (de quien autoriza, o de quien recibe un retiro) no se ve al teclearlo. */
  readonly ocultar = computed(() => { const c = this.conteoVivo(); return (!!this.auth()?.motivo && !this.pideQuedan()) || (!!c && c.i >= this.denomsMx.length); });
  /** Lo que la pantalla suma mientras cuentas; lo que se guarda lo vuelve a calcular el acto con el catálogo. */
  readonly sumaConteo = computed(() => {
    const c = this.conteo();
    if (!c) return 0;
    return r2(c.vals.reduce<number>((a, n, i) => a + (n ?? 0) * this.denomsMx[i].valor, 0));
  });
  readonly dinero = pesos;

  // ── Sucursal y catálogo ──
  readonly sucursal = signal<string | string[] | null>(null);
  readonly sucursales = signal<SucursalVerificador[]>([]);
  readonly cargando = signal(false);
  readonly errorCarga = signal<string | null>(null);
  readonly suc = computed(() => { const s = this.sucursal(); return typeof s === 'string' ? s : null; });

  // ── [PDV.R1b] El libro de la caja: cada acto se guarda aquí antes de confirmarlo en pantalla ──
  readonly libro = inject(LibroCajaService);
  readonly puedeRegistrarCaja = inject(PermissionsService).has(Permission.STORE_POS_CAJA_REGISTRAR);
  readonly registrando = signal(false);
  /** Mientras se guarda un acto en el libro, las teclas esperan en `enEspera`: un Enter doble no lo repite. */
  private readonly ocupado = signal(false);
  /** [PDV.SEG] S18 — Las teclas apretadas mientras la caja guarda, en orden; se atienden al terminar de guardar. */
  private enEspera: TeclaEnEspera[] = [];
  private ultimaAccion: UltimaAccion | null = null;
  private soltando = false;
  readonly avisoLibro = computed(() => avisoDelLibro(this.libro.resumen(), { sucursal: this.suc(), puedeRegistrar: this.puedeRegistrarCaja, nombre: warehouseName }));
  /** Se escribe en el libro sólo si esta caja está registrada en la sucursal de la pantalla; si no, el aviso lo dice. */
  readonly libroActivo = computed(() => { const id = this.libro.resumen().identidad; return !!id?.registrada && id.warehouse_code === this.suc(); });
  private readonly puedeVender = inject(PermissionsService).has(Permission.STORE_POS_LIBRO_SUBIR);
  /** [PDV.SIM] Por qué en esta caja no se vende con este usuario; null = se puede. */
  readonly bloqueo = computed(() => bloqueoDeLaCaja({
    sucursal: this.suc(), sucursalPropia: this.sucursalPropia, puedeVender: this.puedeVender, puedeRegistrar: this.puedeRegistrarCaja,
    identidad: this.libro.resumen().identidad, turnoDe: this.turno()?.cajera ?? null, yo: this.yo, nombre: warehouseName,
  }));
  /** Lo que el panel dice del bloqueo: se calla mientras se lee el equipo y mientras se cuenta el corte del turno ajeno. */
  readonly avisoBloqueo = computed(() => { const b = this.bloqueo(); return b && b.clave !== 'leyendo' && !this.conteo() && !this.auth() ? b : null; });
  private ticketId = uuidV4();
  /** [PDV.SEG] Ningún ticket se pierde: la sucursal cuyo ticket guardado ya se leyó (antes no se guarda nada encima). */
  private readonly ticketLeidoEn = signal<string | null>(null);
  /** El ticket que se recuperó del equipo: antes de cobrarlo se revisa que el libro no lo tenga ya cobrado. */
  private ticketRecuperado: string | null = null;
  private avisoSinGuardar = false;
  /** Lo último que ESTA pestaña leyó o guardó de su ticket: si en el equipo hay otra cosa, la escribió otra pestaña. */
  private ticketGuardado: string | null = null;
  readonly datosAl = computed(() => this.sucursales().find((s) => s.codigo === this.suc())?.datos_al ?? null);
  /** [PDV.AUT.1] La hora, de minuto en minuto: lo que hace que la copia de precios se declare vieja sin recargar. */
  private readonly minuto = signal(Date.now());
  readonly actualizandoPrecios = signal(false);
  /** [PDV.AUT.1] La copia de precios con la que cobra esta caja, y si ya se perdió un refresco (más de 45 min). */
  readonly copiaCaja = computed(() => {
    const e = this.svc.snapshot();
    if (!e || !copiaSirveParaCobrar(e, this.suc())) return null;
    const ahora = this.minuto();
    // [PDV.AUT.5] La edad se cuenta desde la última vez que se comprobó igual a la lista del servidor, si es más reciente.
    const desde = e.verificadoAl && Date.parse(e.verificadoAl) > Date.parse(e.generado) ? e.verificadoAl : e.generado;
    return { generado: desde, edad: edadTexto(desde, ahora), vieja: ahora - Date.parse(desde) > COPIA_CAJA_VIEJA_MS };
  });

  // ── Ticket ──
  /** Los renglones como se capturaron. Se leen de `lineas`, que ya trae el mayoreo de lo que suma el ticket. */
  private readonly renglones = signal<LineaCaja[]>([]);
  readonly lineas = computed(() => conMayoreo(this.renglones()));
  /** [PDV.MOS] «+» en un renglón a granel: se espera el peso que se le suma. */
  readonly sumandoPeso = signal(false);
  /** El peso dudoso que ya se preguntó: teclearlo igual otra vez lo confirma. */
  private pesoPreguntado: string | null = null;
  private cobradoEn = 0;
  readonly sel = signal(-1);
  readonly destello = signal(-1);
  private readonly ultimo = signal<UltimoEscaneo | null>(null);
  /** [PDV.VAL] R1a: el código del QR de factura del ticket cobrado (sólo en esta pantalla; al libro va su huella). */
  private readonly tokenFactura = signal<string | null>(null);
  readonly estado = signal<Estado>('venta');
  readonly pagos = signal<Pago[]>([]);
  /** `[PDV.TPV]` Cobro con tarjeta o transferencia esperando la referencia de su comprobante (sin terminal conectada). */
  readonly refPendiente = signal<{ forma: FormaDePago; importe: number } | null>(null);
  /** La terminal bancaria de esta caja; hoy ninguna (`SIN_TERMINAL`): se cobra en la terminal suelta. */
  private readonly terminal = inject(TERMINAL_DE_PAGO);
  private numero = 1;
  /** El número más alto que ya usó esta caja: al cobrar uno retomado de la espera, el siguiente no repite folio. */
  private numeroTope = 0;

  // ── [PDV.ESP] Tickets en espera (F3) ──
  readonly esperando = signal<TicketEnEspera<Pago, ClienteCaja, { forma: FormaDePago; importe: number }>[]>([]);
  /** La lista abierta: el índice elegido; `null` = cerrada. */
  readonly verEspera = signal<number | null>(null);
  /** El ticket en pantalla estuvo en espera: se cobra, o lo autoriza la encargada y lo ve Prevención. */
  readonly deEspera = signal(false);
  private readonly impreso = signal(false);
  readonly faltaImprimir = computed(() => this.deEspera() && this.estado() === 'cobrado' && !this.impreso());
  readonly esperaLarga = computed(() => { const x = this.esperando()[0]; return !!x && this.minuto() - Date.parse(x.desde) >= ESPERA_LARGA_MS; });
  readonly folio = signal(this.folioDe(1));

  // ── Línea de comandos y paneles ──
  readonly texto = signal('');
  readonly aviso = signal<Aviso | null>(null);
  /** [PDV.SEG] R9 — La gaveta lleva 30 s «abierta»: se ofrece decir que está cerrada (el sensor falla). */
  readonly gavetaLarga = signal(false);
  readonly resultados = signal<HalladoCatalogo[]>([]);
  readonly buscandoTexto = signal(false);
  readonly hit = signal(0);
  readonly auth = signal<Autorizacion | null>(null);
  readonly verificando = signal(false);
  // [PDV.CLI] El cliente registrado del ticket (F5). La lista sale de Alta de clientes y se guarda en el equipo.
  readonly clientesCaja = inject(ClientesCajaService);
  readonly buscandoCliente = signal(false);
  readonly cliente = signal<ClienteCaja | null>(null);
  readonly clientesHit = signal<ClienteCaja[]>([]);
  readonly clientesTotal = signal(0);
  readonly hitCliente = signal(0);
  /** F5 por celular: lo tecleado se buscó como celular (para decir «ningún cliente con ese celular»). */
  readonly clientesPorCelular = signal(false);
  readonly identidad = identidadDeCliente;
  readonly edadClientes = computed(() => {
    const g = this.clientesCaja.generado();
    if (!g) return null;
    const n = this.clientesCaja.lista().length;
    return n + ' clientes · ' + (this.clientesCaja.origen() === 'equipo' ? 'copia del equipo, de ' : 'al día, ') + new Date(g).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
  });
  /** [PDV.UI.6] Menú «Turno y equipo»: lo que se usa una vez al día, fuera de la cabecera. */
  readonly menu = signal(false);
  readonly verificado = signal<ProductoPrecio | null>(null);
  /** El verificador mostró un precio del respaldo: su edad ya en texto; null = en vivo. */
  readonly verificadoRespaldo = signal<string | null>(null);
  /** [PDV.UI.1] Si algún renglón vivo del ticket salió del respaldo, la edad del MÁS viejo: eso es lo que se declara arriba. */
  readonly respaldoEnTicket = computed(() => {
    const rs = this.lineas().filter((l) => l.respaldo && !l.quitado).map((l) => l.respaldo!.al);
    if (!rs.length) return null;
    const viejo = rs.includes(null) ? null : rs.reduce((a, b) => (Date.parse(a!) <= Date.parse(b!) ? a : b));
    return edadTexto(viejo, Date.now());
  });
  private teclas: number[] = [];
  private busquedaId = 0;
  private readonly canal = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CANAL_CLIENTE) : null;

  readonly tot = computed(() => totalesCaja(this.lineas()));
  readonly lineaSel = computed(() => this.lineas()[this.sel()] ?? null);
  /** Los renglones como se pintan: del más nuevo al más viejo, cada uno con su índice en el ticket. */
  readonly vista = computed(() => this.lineas().map((l, i) => ({ l, i })).reverse());
  readonly esUltimo = computed(() => this.ultimo()?.indice === this.sel());
  readonly saldo = computed(() => r2(Math.max(this.tot().total - this.pagos().reduce((a, p) => a + p.aplicado, 0), 0)));
  readonly recibidoVivo = computed(() => (this.estado() === 'cobro' && !this.refPendiente() && this.texto() ? leerImporte(this.texto()) : null));
  readonly cambioVivo = computed(() => {
    const r = this.recibidoVivo();
    if (r === null) return '—';
    return r >= this.saldo() ? pesos(r - this.saldo()) : 'falta ' + pesos(this.saldo() - r);
  });
  readonly cambioTotal = computed(() => r2(this.pagos().reduce((a, p) => a + p.cambio, 0)));
  readonly recibidoTotal = computed(() => r2(this.pagos().reduce((a, p) => a + p.recibido, 0)));
  readonly hayEfectivo = computed(() => this.pagos().some((p) => p.forma === 'Efectivo'));
  readonly formasTexto = computed(() => [...new Set(this.pagos().map((p) => p.forma.toLowerCase()))].join(' + '));

  readonly modo = computed(() => {
    const c = this.conteoVivo();
    const pide = 'QR o PIN';
    if (c) return c.i >= this.denomsMx.length ? pide : 'Piezas';
    const a = this.auth();
    if (a) return this.pideQuedan() ? 'Quedan' : a.motivo ? pide : 'Motivo';
    if (this.tickets()?.devolver?.motivo) return pide;
    if (this.verEspera() !== null) return 'En espera';
    if (this.sumandoPeso()) return 'Sumar kg';
    if (this.buscandoCliente()) return 'Cliente';
    if (this.verificando()) return 'Verificar';
    if (this.estado() === 'cobro') return this.refPendiente() ? 'Referencia' : 'Recibido $';
    if (this.estado() === 'cobrado') return 'Siguiente';
    return /[a-zñ]/i.test(this.texto()) ? 'Buscar' : 'Escanear';
  });
  readonly placeholder = computed(() => {
    const c = this.conteoVivo();
    if (c) return c.i < this.denomsMx.length ? (this.denomsMx[c.i].familia === 'moneda' ? 'Monedas de ' : 'Billetes de ') + this.denomsMx[c.i].label + ': cuántas, y Enter' : c.tipo === 'retiro' ? 'QR del teléfono de quien recibe' : 'QR del teléfono de quien autoriza';
    const a = this.auth();
    if (a) return this.pideQuedan() ? 'Cuántas se lleva el cliente, y Enter' : a.motivo ? 'QR del teléfono de quien autoriza' : 'Elige 1, 2, 3 o 4';
    if (this.verEspera() !== null) return 'Elige con las flechas, y Enter';
    if (this.sumandoPeso()) return 'Peso que se suma, por ejemplo .250, y Enter';
    if (this.buscandoCliente()) return 'Nombre, RFC o clave del cliente';
    if (this.verificando()) return 'Código o nombre del producto';
    if (this.estado() === 'cobro') return this.refPendiente() ? 'Referencia del comprobante y Enter' : 'Importe recibido y Enter · vacío = exacto';
    if (this.estado() === 'cobrado') return 'Escanea el siguiente producto, o Enter para empezar';
    return 'Escanea, teclea el código o escribe el nombre';
  });
  readonly authTitulo = computed(() => {
    const a = this.auth();
    if (!a) return '';
    if (a.accion === 'cancelar') return 'Cancelar el ticket completo · ' + pesos(this.tot().total);
    const l = this.lineas()[a.indice];
    if (a.quedan) return 'Quitar ' + (l.cantidad - a.quedan) + ' de ' + l.cantidad + ', quedan ' + a.quedan + ': ' + l.nombre;
    return (a.accion === 'bajar' ? 'Bajar a ' + (l.cantidad - 1) + ': ' : 'Quitar renglón: ') + l.nombre + ' · ' + pesos(importeRenglon(l));
  });
  readonly authTotalDespues = computed(() => {
    const a = this.auth();
    if (!a || a.accion === 'cancelar') return 0;
    return totalesCaja(conMayoreo(this.renglones().map((l, i) => (i !== a.indice ? l : a.accion === 'bajar' ? { ...l, cantidad: l.cantidad - 1 } : a.quedan ? { ...l, cantidad: a.quedan } : { ...l, quitado: { motivo: '', quien: '' } })))).total;
  });

  /**
   * [PDV.DIS] Lo que esta ventana espera que alguien autorice, con lo que verá quien conteste. `null`: nada, o es un retiro,
   * que se recibe en persona. En el corte va lo contado; lo esperado no sale de aquí.
   */
  private readonly porAutorizar = computed((): PorAutorizar | null => {
    const con = (acto: PorAutorizar['acto'], d: Partial<PorAutorizar['detalle']> & { monto: number }): PorAutorizar => ({ acto, detalle: { motivo: null, folio: null, renglones: [], de_espera: false, ...d } });
    const c = this.conteoVivo();
    if (c) {
      const n = this.denomsMx.length, t = this.turno();
      if (c.tipo === 'retiro' || c.i < n || siguienteSinContar(c.vals, -1, n) < n || !(this.sumaConteo() > 0)) return null;
      return con(c.tipo, { monto: this.sumaConteo(), motivo: c.tipo === 'corte' && t ? 'Turno de ' + t.cajera + ', desde ' + t.desde : null });
    }
    if (this.verificando()) return null;
    const a = this.auth();
    if (a) {
      if (!a.motivo || this.pideQuedan()) return null;
      const comun = { folio: this.folio(), motivo: MOTIVOS_QUITAR[a.motivo - 1], de_espera: this.deEspera() };
      if (a.accion === 'cancelar') return con('cancelar', { ...comun, monto: this.tot().total, renglones: this.renglones().filter((l) => !l.quitado).map(renglonEnTexto) });
      const l = this.renglones()[a.indice];
      if (!l) return null;
      const sale = a.accion === 'bajar' && l.cantidad > 1 ? 1 : a.quedan ? l.cantidad - a.quedan : l.cantidad;
      // El importe del producto que sale, al precio que tenía: el mismo que queda en el libro, para que Prevención los coteje.
      const fuera = { ...l, cantidad: sale, cantidadPrecio: cantidadParaPrecio(l) };
      return con(a.accion, { ...comun, monto: r2(importeRenglon(fuera)), renglones: [renglonEnTexto(fuera)] });
    }
    const tk = this.tickets(), t = tk?.devolver?.motivo ? tk.lista[tk.i] : null;
    return tk?.devolver && t ? con('devolver', { monto: t.total, folio: t.folio, motivo: MOTIVOS_DEVOLUCION[tk.devolver.motivo - 1], renglones: lineasDelTicket(t).filter((l) => !l.quitado).map(renglonEnTexto) }) : null;
  });
  /** Sin internet no se ofrece: quedan el QR y el PIN. */
  readonly seOfrece = computed(() => this.distanciaPrendida() && this.enLinea() && !!this.porAutorizar());

  constructor() {
    const red = () => this.enLinea.set(navigator.onLine);
    addEventListener('online', red); addEventListener('offline', red);
    inject(DestroyRef).onDestroy(() => { removeEventListener('online', red); removeEventListener('offline', red); });
    // [PDV.DIS] Lo autorizado vale para lo que se pidió: si la ventana se cierra o ya pide otra cosa, la solicitud se anula.
    effect(() => {
      const v = this.espera.viva(), p = this.porAutorizar();
      if (v && (!p || claveDe(p) !== v.clave)) untracked(() => this.espera.anular());
    });
    // La sucursal del usuario, si la tiene: la caja es de UNA sucursal.
    // [PDV.MOS] Si no la tiene, la última que se eligió en este equipo: al recargar no se pide otra vez.
    if (this.sucursalPropia) this.sucursal.set(this.sucursalPropia);
    else {
      try { this.sucursal.set(localStorage.getItem(CLAVE_SUCURSAL_DE_LA_CAJA)); } catch { /* sin almacenamiento: se elige a mano */ }
      effect(() => { const s = this.suc(); if (s) try { localStorage.setItem(CLAVE_SUCURSAL_DE_LA_CAJA, s); } catch { /* se elige a mano */ } });
    }
    const destruir = inject(DestroyRef);
    void this.libro.iniciar(destruir);
    // [PDV.SEG] S18 — Al terminar de guardar, se atienden las teclas que esperaban.
    effect(() => { if (!this.ocupado()) untracked(() => this.soltarEspera()); });
    // [PDV.AUT.1] La copia de precios se revisa sola cada 30 min (DA1 de Edgar); sin red se queda la que hay.
    // [PDV.AUT.5] Ya no se baja entera: se pone al día con sólo lo que cambió, igual que antes de cada ticket.
    const reloj = setInterval(() => this.minuto.set(Date.now()), 60_000);
    const refresco = setInterval(() => { if (navigator.onLine) { void this.revisarPrecios(); void this.refrescarLimite(); void this.refrescarAutorizan(); } }, REFRESCO_COPIA_CAJA_MS);
    destruir.onDestroy(() => { clearInterval(reloj); clearInterval(refresco); });
    // [PDV.AUT] AUT.2: en cuanto el libro de esta sucursal está activo, el turno abierto se toma de él (una vez). [PDV.SIM] Al
    // ver otra sucursal, el turno de ésta no se queda en pantalla.
    effect(() => {
      const s = this.suc();
      if (!this.libroActivo() || !s) { this.turnoBuscadoEn = null; untracked(() => { if (this.turno()) { this.turno.set(null); this.efectivoVendido.set(0); } }); return; }
      if (this.turnoBuscadoEn === s) return;
      this.turnoBuscadoEn = s;
      untracked(() => void this.recuperarTurno().then(() => this.revisarTicketRecuperado()));
    });
    // [PDV.SEG] Ningún ticket se pierde: el ticket en curso vuelve del equipo al abrir la caja y se guarda con cada cambio.
    effect(() => { const s = this.suc(); if (s && this.ticketLeidoEn() !== s) untracked(() => this.recuperarTicket(s)); });
    effect(() => {
      const s = this.suc(), leido = this.ticketLeidoEn();
      this.lineas(); this.pagos(); this.cliente(); this.estado(); this.folio(); this.refPendiente(); this.tokenFactura(); this.deEspera();
      if (s && leido === s) untracked(() => this.guardarTicket());
    });
    // [PDV.MOS] Dos pestañas de la caja comparten el mismo ticket: al volver a ésta, se pone como quedó en la otra.
    const alVolver = () => { if (document.visibilityState === 'visible') this.sincronizarConOtraPestana(); };
    document.addEventListener('visibilitychange', alVolver);
    destruir.onDestroy(() => document.removeEventListener('visibilitychange', alVolver));
    // [PDV.AUT] AUT.3: con el libro activo, el límite de gaveta de este equipo: primero lo guardado, luego la central.
    effect(() => {
      const id = this.libro.resumen().identidad?.device_id;
      if (!this.libroActivo() || !id || this.limiteBuscadoEn === id) return;
      this.limiteBuscadoEn = id;
      untracked(() => { this.limiteCaja.set(this.limites.guardado(id)); void this.refrescarLimite(); });
    });
    this.svc.sucursales().subscribe({ next: (s) => this.sucursales.set(s), error: () => this.sucursales.set([]) });
    effect(() => { if (this.suc()) this.prepararSucursal(); });
    // La pantalla del cliente escucha este canal (misma app, otra ventana).
    effect(() => this.canal?.postMessage(this.paraCliente()));
    // La pantalla del cliente recién abierta pide el estado actual.
    // [PDV.34] Si esta computadora ya autorizó la impresora, la gaveta se reconecta sola.
    void this.cajon.reconectar();
    // [PDV.UI.5] En un ticket largo, el renglón recién escaneado o seleccionado se trae a la vista.
    effect(() => {
      const i = this.sel();
      if (i < 0) return;
      setTimeout(() => this.host.nativeElement.querySelector('.cj-ticket tbody tr[data-i="' + i + '"]')?.scrollIntoView({ block: 'nearest' }));
    });
    // [PDV.VAL] V1 — Cada apertura que ve el sensor va al libro con su motivo; 'sin_orden' es la excepción. Sólo las que
    // pasan con esta pantalla abierta: el servicio vive más que la pantalla y su última apertura ya se anotó.
    let gavetaVista = this.cajon.apertura()?.n ?? 0;
    effect(() => {
      const a = this.cajon.apertura();
      if (!a || a.n <= gavetaVista) return;
      gavetaVista = a.n;
      untracked(() => void this.anotar(actoGavetaAbierta(this.yo, a.motivo)));
    });
    effect((alLimpiar) => {
      if (this.cajon.abiertaDesde() === null) { untracked(() => this.gavetaLarga.set(false)); return; }
      const t = setTimeout(() => { this.gavetaLarga.set(true); this.avisar('error', 'La gaveta lleva 30 segundos abierta: ciérrala.'); }, 30_000);
      alLimpiar(() => clearTimeout(t));
    });
    // [PDV.SEG] G3 — Cuando el sensor deja de avisar (o vuelve), va al libro: con el sensor caído, abrirla con la llave no
    // deja rastro, y la encargada lo ve en las excepciones. Sólo los cambios con esta pantalla abierta: el de antes ya se anotó.
    let sensorVisto = this.cajon.sensorCaido();
    effect(() => {
      const c = this.cajon.sensorCaido();
      if (c === sensorVisto) return;
      sensorVisto = c;
      untracked(() => void this.anotar(c ? actoSensorGaveta(this.yo, 'caido', c) : actoSensorGaveta(this.yo, 'restablecido')));
    });
    if (this.canal) this.canal.onmessage = (m: MessageEvent<{ pide?: boolean }>) => { if (m.data?.pide) this.canal?.postMessage(this.paraCliente()); };
  }

  ngOnDestroy(): void { this.canal?.close(); }

  /** Descarga el respaldo de precios de la sucursal: la búsqueda por nombre lee de ahí. */
  prepararSucursal(): void {
    const s = this.suc();
    if (!s) return;
    this.cargando.set(true);
    this.errorCarga.set(null);
    void this.clientesCaja.cargar();
    void this.refrescarAutorizan();
    this.svc.asegurarSnapshot(s, REFRESCO_COPIA_CAJA_MS).subscribe({
      next: () => { this.cargando.set(false); if (!this.turno()) this.abrirApertura(); this.enfocar(); },
      error: () => { this.cargando.set(false); this.errorCarga.set('No se pudo descargar el catálogo de precios de ' + warehouseName(s) + '. La búsqueda por código sigue funcionando.'); },
    });
  }

  /**
   * [PDV.AUT.1] Baja otra vez la copia de precios de la sucursal. `solo` = el refresco de cada 30 min: no avisa si sale
   * bien, y si falla se queda la copia que había (la cabecera dice su edad).
   */
  async actualizarPrecios(solo = false): Promise<void> {
    const s = this.suc();
    if (!s || this.actualizandoPrecios()) return;
    this.actualizandoPrecios.set(true);
    try {
      const e = await firstValueFrom(this.svc.descargarSnapshot(s));
      this.minuto.set(Date.now());
      if (!solo) this.avisar('ok', 'Precios actualizados: ' + e.total.toLocaleString('es-MX') + ' productos de ' + warehouseName(s) + '.');
    } catch {
      if (!solo) this.avisar('error', 'No se pudieron actualizar los precios. Se sigue cobrando con la copia que hay.');
    } finally {
      this.actualizandoPrecios.set(false);
      this.enfocar();
    }
  }

  /**
   * [PDV.AUT.5] Al cerrar cada ticket (y cada 30 min): pone la copia al día con SÓLO los productos que cambiaron en el ODS
   * (Edgar, 2026-12-21). De fondo y sin avisar: si falla o no hay red, se sigue con la copia del equipo y la cabecera
   * dice su edad. Lo que ya está en el ticket conserva el precio con que se escaneó.
   */
  private async revisarPrecios(): Promise<void> {
    const s = this.suc();
    if (!s || this.actualizandoPrecios() || !navigator.onLine) return;
    await this.svc.ponerAlDia(s);
    this.minuto.set(Date.now());
  }

  /** [PDV.AUT.1] El precio de un código: primero la copia del equipo; sólo si no hay copia con la que cobrar, la central. */
  private async precioDe(codigo: string, s: string): Promise<ResultadoBusqueda> {
    return (await this.svc.buscarEnEquipo(codigo, s)) ?? (await firstValueFrom(this.svc.buscar(codigo, s)));
  }

  // ── Teclado: todo pasa por aquí; el foco nunca sale de la línea de comandos ──
  /** El menú «Turno y equipo» se cierra al tocar fuera de él. */
  @HostListener('document:pointerdown', ['$event'])
  alTocar(e: PointerEvent): void {
    if (this.menu() && !(e.target as HTMLElement | null)?.closest?.('.cj-menu-ancla')) this.menu.set(false);
  }

  @HostListener('document:keydown', ['$event'])
  alPresionar(e: KeyboardEvent): void {
    // [PDV.SEG] S18 — Mientras guarda (o mientras atiende las que esperaban), la tecla se forma: así no se pierde ni se
    // adelanta a las anteriores. Antes se tiraba: tres «−» bajaban una pieza y dejaban «--» en la línea de comandos.
    if (this.ocupado() || this.enEspera.length) {
      const t: TeclaEnEspera = { key: e.key, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, t: performance.now() };
      if (!seEncola(t)) return;
      e.preventDefault();
      if (this.enEspera.length < TOPE_TECLAS_EN_ESPERA) this.enEspera.push(t);
      return;
    }
    this.atender(e, performance.now());
  }

  /** Atiende las teclas que esperaban, una por vuelta del navegador, mientras la caja no vuelva a guardar. */
  private soltarEspera(): void {
    if (this.soltando || this.ocupado() || !this.enEspera.length) return;
    this.soltando = true;
    setTimeout(() => {
      this.soltando = false;
      if (this.ocupado()) return; // Volvió a guardar: el efecto la retoma al terminar.
      this.enEspera = sinDobleGolpe(this.enEspera, this.ultimaAccion);
      const s = this.enEspera.shift();
      if (!s) return;
      let tomada = false;
      const e = { key: s.key, ctrlKey: s.ctrlKey, altKey: s.altKey, shiftKey: s.shiftKey, preventDefault: () => { tomada = true; } } as unknown as KeyboardEvent;
      this.atender(e, s.t);
      if (!tomada) {
        const v = textoTrasTecla(this.texto(), s);
        if (v !== null) { if (this.cmd) this.cmd.nativeElement.value = v; this.alTeclear(v); }
      }
      this.soltarEspera();
    });
  }

  private atender(e: KeyboardEvent, cuando: number): void {
    const k = e.key;
    const cuenta = this.conteoVivo();
    if (seEncola(e)) this.ultimaAccion = ultimaAccionTras(k, cuando, !!cuenta && cuenta.i < this.denomsMx.length);
    // Cualquier tecla cierra el menú; Esc sólo lo cierra (no sale de lo que se esté haciendo).
    if (this.menu()) { this.menu.set(false); if (k === 'Escape') { e.preventDefault(); return; } }
    if (/^F\d+$/.test(k)) e.preventDefault();
    if (k.length === 1 && !e.ctrlKey && !e.altKey) this.teclas.push(cuando);
    const a = this.aviso();
    if (a && a.tipo !== 'error' && k !== 'Shift') this.aviso.set(null);
    const v = this.texto().trim();

    // [PDV.DIS] Con una solicitud viva, Esc sólo la anula: la ventana se queda para el QR o el PIN.
    if (k === 'Escape' && this.espera.viva()) { e.preventDefault(); this.anularSolicitud(); return; }
    if (k === 'F9' && this.seOfrece()) { void this.pedirADistancia(); return; }
    if (this.conteoVivo() && k === 'F6') { this.abrirVerificador(); return; }
    if (this.conteoVivo()) return this.teclaConteo(e, k, v);
    if (this.tickets()) return this.teclaTickets(e, k);
    if (this.verEspera() !== null) return this.teclaListaEspera(e, k);
    if (!this.auth() && (k === 'F6' || k === 'F7')) { this.sumandoPeso.set(false); if (this.buscandoCliente()) this.cerrarClientes(); if (k === 'F6') this.abrirVerificador(); else void this.cerrarTurno(); return; }
    if (this.auth()) return this.teclaAutorizacion(e, k);
    if (this.buscandoCliente()) return this.teclaCliente(e, k, v);
    if (this.verificando()) {
      // Mismas teclas que al vender: las letras abren la lista, las flechas eligen y Enter verifica la elegida.
      const res = this.resultados();
      if (k === 'Escape') {
        e.preventDefault();
        if (res.length) { this.cerrarResultados(); return; }
        this.verificando.set(false); this.verificado.set(null); this.limpiar();
      } else if (k === 'Enter') {
        e.preventDefault();
        if (res.length) { const h = res[this.hit()]; this.cerrarResultados(); void this.verificar(h.codigo); }
        else void this.verificar(v);
      } else if (k === 'ArrowDown' || k === 'ArrowUp') {
        e.preventDefault();
        if (res.length) this.hit.set((this.hit() + (k === 'ArrowDown' ? 1 : -1) + res.length) % res.length);
      } else if (k === 'F9') { e.preventDefault(); void this.buscarTexto(v || ' ', true); }
      return;
    }
    if (this.sumandoPeso()) return this.teclaSumarPeso(e, k, v);
    if (this.estado() === 'cobro') return this.teclaCobro(e, k, v);
    // F8 (retiro) también justo después de cobrar: es el momento natural de vaciar la gaveta.
    if (k === 'F8' && this.estado() !== 'cobro') { void this.retiro(); return; }
    if (k === 'F2' && !this.auth() && !this.buscandoCliente() && !this.verificando()) { void this.abrirTickets(); return; }
    if (this.estado() === 'cobrado') {
      if (k === 'F3') { e.preventDefault(); if (!this.faltaSuTicket()) { this.siguienteCliente(); this.teclaEspera(); } return; }
      const t = teclaTrasCobrar(k);
      if (t === 'imprimir') { e.preventDefault(); void this.imprimirTicket(); return; }
      if (t === 'cliente') { e.preventDefault(); this.abrirClientes(); return; }
      // [PDV.MOS] La operación se cierra a la vista: Enter o Esc dejan la caja lista para el siguiente cliente.
      if (k === 'Escape' || k === 'Enter') { e.preventDefault(); if (Date.now() - this.cobradoEn >= ESPERA_TRAS_COBRAR_MS && !this.faltaSuTicket()) this.siguienteCliente(); return; }
      if (/^F\d+$/.test(k)) e.preventDefault();
      return;
    }

    switch (k) {
      case 'Enter': e.preventDefault(); void this.entrar(v); this.teclas = []; return;
      case 'Escape': e.preventDefault();
        if (this.resultados().length) this.cerrarResultados();
        else if (this.aviso()) this.aviso.set(null);
        else this.limpiar();
        return;
      case 'ArrowDown': case 'ArrowUp': {
        e.preventDefault();
        // El ticket se pinta del más nuevo al más viejo: bajar en la pantalla es ir al renglón anterior.
        const d = k === 'ArrowDown' ? -1 : 1;
        const n = this.resultados().length;
        if (n) this.hit.set((this.hit() + d + n) % n);
        else if (this.lineas().length) this.sel.set(Math.min(Math.max(this.sel() + d, 0), this.lineas().length - 1));
        return;
      }
      case '+': if (v) return; e.preventDefault(); this.sumar(); return;
      case '-': if (v) return; e.preventDefault(); this.restar(); return;
      case 'F3': this.teclaEspera(); return;
      case 'F4': this.cambiarPresentacion(); return;
      case 'F5': this.abrirClientes(); return;
      case 'F8': void this.retiro(); return;
      case 'F9': void this.buscarTexto(v || ' ', true); return;
      case 'F10': this.pedir('quitar', this.sel()); return;
      case 'Delete':
        if (e.ctrlKey) { e.preventDefault(); this.pedir('cancelar', -1); }
        else if (!v) { e.preventDefault(); this.pedir('quitar', this.sel()); }
        return;
      case 'F12': this.cerrarResultados(); void this.cobrar(v); return;
    }
  }

  alTeclear(valor: string): void {
    if (this.buscandoCliente()) {
      this.texto.set(valor);
      const r = buscarClientesCaja(this.clientesCaja.lista(), this.clientesCaja.celulares(), valor);
      this.clientesHit.set(r.hits); this.clientesTotal.set(r.total); this.hitCliente.set(0); this.clientesPorCelular.set(r.porCelular);
      return;
    }
    if (this.verEspera() !== null) { this.limpiar(); return; }
    if (this.estado() === 'cobrado' && valor && !this.auth() && !this.verificando()) {
      if (this.faltaSuTicket()) { this.limpiar(); return; }
      this.siguienteCliente();
    }
    this.texto.set(valor);
    if (this.sumandoPeso()) return;
    if ((this.estado() === 'venta' || this.verificando()) && !this.auth()) {
      const c = leerComando(valor);
      if (c.tipo === 'texto') void this.buscarTexto(c.texto, false);
      else this.cerrarResultados();
    }
  }

  // ── Venta ──
  private async entrar(v: string): Promise<void> {
    const res = this.resultados();
    if (res.length) {
      // `[PDV.CLI]` `1.58*palomita`: el resultado elegido entra con el peso o las piezas tecleadas antes del nombre.
      const ct = leerComando(v);
      const q = ct.tipo === 'texto' ? ct.cantidad : undefined;
      const h = res[this.hit()]; this.cerrarResultados(); this.limpiar(); await this.agregarPorCodigo(h.codigo, q ?? 1, q !== undefined, ct.tipo === 'texto' ? ct.comaDeMiles : undefined); return;
    }
    const c = leerComando(v);
    if (c.tipo === 'vacio') return this.avisarEscaneo('aviso', 'Escanea un producto. Para cobrar: F12.');
    if (c.tipo === 'invalido') return this.avisarEscaneo('error', c.razon);
    if (c.tipo === 'texto') return this.avisarEscaneo('error', 'Sin resultados para «' + c.texto + '». Prueba con otra palabra o con el código.');
    this.limpiar();
    await this.agregarPorCodigo(c.codigo, c.cantidad, c.conCantidad, c.comaDeMiles);
  }

  private async agregarPorCodigo(codigo: string, cantidad: number, conCantidad: boolean, comaDeMiles?: string): Promise<void> {
    const s = this.suc();
    if (!s) return this.avisarEscaneo('error', 'Elige la sucursal de la caja.');
    const b = this.bloqueo();
    if (b) return this.avisarEscaneo('error', b.titulo + '. ' + b.texto);
    if (!this.turno()) { this.abrirApertura(); return this.avisarEscaneo('error', 'Abre el turno antes de vender: cuenta el fondo.'); }
    if (this.nivelGaveta() === 'maximo' && !this.lineas().length) return this.avisarEscaneo('error', 'La gaveta pasó el máximo. Haz un retiro (F8) antes del siguiente ticket.');
    const r = await this.precioDe(codigo, s);
    if (r.estado === 'no_encontrado') return this.avisarEscaneo('error', 'No encontrado: ' + codigo + '. El producto NO entró al ticket.');
    if (r.estado === 'sin_datos') return this.avisarEscaneo('error', 'Sin datos de precios para ' + codigo + ' (sin red y sin respaldo). El producto NO entró al ticket.');
    if (r.esPromocion) return this.avisarEscaneo('error', 'El código ' + codigo + ' es una promoción, no un producto. No entró al ticket.');
    if (r.codigoAmbiguo) return this.avisarEscaneo('error', 'El código apunta a más de un producto (' + (r.candidatos ?? []).map((c) => c.nombre).join(' / ') + '). Búscalo por nombre.');
    // [PDV.AUT.1] Sin las tasas no se cobra: antes un precio sin ellas entraba con 0 % de IVA e IEPS y así quedaba en el libro.
    if (r.producto.iva_pct == null || r.producto.ieps_pct == null) return this.avisarEscaneo('error', 'Los precios del equipo no traen los impuestos de ' + codigo + ': actualiza precios en «Turno y equipo». El producto NO entró al ticket.');
    const linea: LineaCaja = {
      ...this.lineaDe(r.producto, r.unidadEscaneada ?? null),
      respaldo: r.origen === 'respaldo' ? { al: r.snapshotAl } : null,
      precioDe: precioDeOrigen(r.origen, r.snapshotAl),
    };
    if (linea.granel && !conCantidad) return this.avisarEscaneo('error', 'A granel: teclea el peso, *, y el código. Ejemplo: 1.884*' + codigo);
    if (linea.granel && pesoDudoso(cantidad) && this.pesoPreguntado !== codigo + '*' + cantidad) {
      this.pesoPreguntado = codigo + '*' + cantidad;
      return this.avisarEscaneo('error', this.preguntaPeso(cantidad, linea.nombre, comoGramos(cantidad) + '*' + codigo) + ' El producto NO entró al ticket.');
    }
    this.pesoPreguntado = null;
    if (!linea.granel && cantidad % 1) return this.avisarEscaneo('error', 'Este producto se vende por ' + linea.unidad + ': la cantidad va sin decimales.');
    // [PDV.SEG] «1,000» en piezas: ¿mil o uno? No se adivina (entraba como UNA pieza).
    if (!linea.granel && comaDeMiles) return this.avisarEscaneo('error', '¿' + comaDeMiles + ' es ' + comaDeMiles.replace(',', '') + '? Teclea la cantidad sin coma: ' + comaDeMiles.replace(',', '') + '*' + codigo + '. El producto NO entró al ticket.');
    const ls = [...this.renglones()];
    const i = linea.granel ? -1 : ls.findIndex((l) => !l.quitado && l.codigo === linea.codigo && l.unidad === linea.unidad);
    if (i >= 0) ls[i] = { ...ls[i], cantidad: ls[i].cantidad + cantidad };
    else ls.push({ ...linea, cantidad });
    this.renglones.set(ls);
    this.aviso.set(avisoTrasEntrar(this.aviso()));
    const k = i >= 0 ? i : ls.length - 1;
    this.tocar(k);
    // [PDV.SEG] Sólo el escaneo abre la ventana de corrección sin supervisor, y alcanza para lo que este escaneo puso.
    this.ultimo.set({ indice: k, en: Date.now(), pendiente: linea.granel ? 1 : cantidad });
    this.tono(1320, 60);
  }

  private lineaDe(p: ProductoPrecio, unidadEscaneada: string | null): LineaCaja {
    const base = p.unidades.find((u) => u.factor === 1) ?? p.unidades[0];
    const escaleraDe = (u: string): EscalonCaja[] =>
      p.mayoreo.filter((t) => (t.etiqueta === 'paquete' ? u === 'PAQ' : u === base?.u)).map((t) => ({ desde: t.desde, precio: t.precio_con_iva }));
    const presentaciones = p.unidades.map((u) => ({ unidad: u.u, lista: u.precio_con_iva, escalera: escaleraDe(u.u) }));
    const elegida = presentaciones.find((x) => x.unidad === unidadEscaneada) ?? presentaciones.find((x) => x.unidad === base?.u) ?? presentaciones[0];
    return {
      codigo: p.codigo, nombre: p.nombre, unidad: elegida.unidad, lista: elegida.lista, escalera: elegida.escalera,
      ivaPct: p.iva_pct ?? 0, iepsPct: p.ieps_pct ?? 0, granel: /^KG/i.test(elegida.unidad), cantidad: 1, quitado: null, presentaciones,
    };
  }

  private sumar(): void {
    const i = this.sel(), l = this.lineas()[i];
    if (!l || l.quitado) return;
    if (l.granel) { this.cerrarResultados(); this.limpiar(); this.pesoPreguntado = null; this.sumandoPeso.set(true); return; }
    this.cambiarLinea(i, { cantidad: l.cantidad + 1 });
    this.tono(1320, 60);
  }

  /** [PDV.MOS] «+» a granel (Edgar, 2026-12-23): el peso tecleado se suma al renglón. Enter lo suma, Esc lo deja igual. */
  private teclaSumarPeso(e: KeyboardEvent, k: string, v: string): void {
    if (/^F\d+$/.test(k)) { e.preventDefault(); return; }
    if (k === 'Escape') { e.preventDefault(); this.sumandoPeso.set(false); this.limpiar(); return; }
    if (k !== 'Enter') { if (k.length === 1 && !/[\d.,]/.test(k) && !e.ctrlKey) e.preventDefault(); return; }
    e.preventDefault();
    const i = this.sel(), l = this.lineas()[i];
    if (!l || l.quitado || !l.granel) { this.sumandoPeso.set(false); this.limpiar(); return; }
    const kg = leerPeso(v);
    if (kg === null) return this.avisar('error', 'Teclea el peso que se suma, por ejemplo .250 para 250 gramos.');
    if (pesoDudoso(kg) && this.pesoPreguntado !== '+' + kg) { this.pesoPreguntado = '+' + kg; return this.avisar('error', this.preguntaPeso(kg, l.nombre, comoGramos(kg)) + ' No se sumó.'); }
    this.pesoPreguntado = null;
    this.sumandoPeso.set(false);
    this.limpiar();
    this.cambiarLinea(i, { cantidad: r3(l.cantidad + kg) });
    this.tono(1320, 60);
    this.avisar('ok', 'Se sumaron ' + kg.toFixed(3) + ' kg: ' + r3(l.cantidad + kg).toFixed(3) + ' kg de ' + l.nombre + '.');
  }

  private preguntaPeso(kg: number, nombre: string, enGramos: string): string {
    return '¿' + kg + ' kg de ' + nombre + '? Si son gramos, teclea ' + enGramos + '. Si de verdad son ' + kg + ' kg, tecléalo igual otra vez.';
  }

  private restar(): void {
    const i = this.sel(), l = this.lineas()[i];
    if (!l || l.quitado) return;
    if (l.granel) return this.avisar('aviso', 'El peso viene de la báscula. Para quitarlo: F10.');
    if (esCorreccionInmediata(this.ultimo(), i, Date.now())) { void this.correccionInmediata(i, l); return; }
    this.pedir('bajar', i);
  }

  private async correccionInmediata(i: number, l: LineaCaja): Promise<void> {
    const accion = l.cantidad > 1 ? 'bajar' : 'quitar';
    if (!(await this.anotar(actoRenglonQuitado(this.yo, this.ticketId, this.folio(), l, { accion, motivo: 'Corrección inmediata', inmediata: true })))) return;
    this.ultimo.update((u) => (u && u.indice === i ? { ...u, pendiente: accion === 'quitar' ? 0 : (u.pendiente ?? 1) - 1 } : u));
    if (accion === 'bajar') this.cambiarLinea(i, { cantidad: l.cantidad - 1 });
    else this.cambiarLinea(i, { quitado: { motivo: 'Corrección inmediata', quien: 'sin supervisor, menos de 15 s' } });
    this.avisar('aviso', 'Corrección inmediata (menos de 15 s del escaneo).');
  }

  private cambiarPresentacion(): void {
    const i = this.sel(), l = this.lineas()[i];
    if (!l || l.quitado) return;
    if (l.presentaciones.length < 2) return this.avisar('aviso', 'Este producto tiene una sola presentación.');
    // [PDV.SEG] F4 bajaba la cantidad a 1 sin supervisor y sin dejar nada en el libro (10 PAQ de $219 → 1 PAQ de $23.48).
    // Ahora sólo corrige lo recién escaneado, en sus 15 s, y conserva la cantidad; después se quita con supervisor (F10).
    if (!esCorreccionInmediata(this.ultimo(), i, Date.now())) return this.avisar('aviso', 'La presentación se cambia en los 15 s del escaneo. Ahora: quita el renglón (F10) y escanéalo de nuevo.');
    const k = l.presentaciones.findIndex((p) => p.unidad === l.unidad);
    const n = l.presentaciones[(k + 1) % l.presentaciones.length];
    const granel = /^KG/i.test(n.unidad);
    if (!granel && l.cantidad % 1) return this.avisar('aviso', n.unidad + ' va por pieza y este renglón trae ' + l.cantidad + ': quítalo (F10) y escanéalo de nuevo.');
    this.cambiarLinea(i, { unidad: n.unidad, lista: n.lista, escalera: n.escalera, granel });
    this.avisar('aviso', 'Presentación cambiada a ' + n.unidad + ': ' + l.cantidad + ' ' + n.unidad + '.');
  }

  private cambiarLinea(i: number, cambio: Partial<LineaCaja>): void {
    this.renglones.update((ls) => ls.map((l, j) => (j === i ? { ...l, ...cambio } : l)));
    this.tocar(i);
  }

  private tocar(i: number): void {
    this.sel.set(i);
    this.destello.set(i);
    setTimeout(() => { if (this.destello() === i) this.destello.set(-1); }, 400);
  }

  seleccionar(i: number, e: MouseEvent): void { e.preventDefault(); if (this.estado() === 'venta' && !this.auth()) this.sel.set(i); this.enfocar(); }

  // ── Búsqueda por nombre (sobre el respaldo de la sucursal) ──
  private async buscarTexto(texto: string, todo: boolean): Promise<void> {
    const s = this.suc();
    if (!s) return;
    const id = ++this.busquedaId;
    this.buscandoTexto.set(true);
    const r = await this.svc.buscarEnCatalogo(s, todo ? texto.trim() || 'a' : texto, 8);
    if (id !== this.busquedaId) return;
    this.buscandoTexto.set(false);
    this.hit.set(0);
    this.resultados.set(r ?? []);
    if (r === null) this.avisar('aviso', 'Aún no está el catálogo de la sucursal para buscar por nombre. Usa el código.');
  }

  elegir(i: number, e: MouseEvent): void {
    e.preventDefault();
    if (this.verificando()) { const h = this.resultados()[i]; this.cerrarResultados(); if (h) void this.verificar(h.codigo); return; }
    this.hit.set(i);
    void this.entrar(this.texto().trim());
  }
  private cerrarResultados(): void { this.busquedaId++; this.resultados.set([]); this.buscandoTexto.set(false); }
  unidadesTexto(h: HalladoCatalogo): string { return h.unidades.map((u) => u.u + ' ' + pesos(u.precio_con_iva)).join(' · '); }

  // ── Autorización (PDV.23 la valida en el servidor; aquí se practica el flujo) ──
  private pedir(accion: Autorizacion['accion'], indice: number): void {
    if (accion === 'cancelar' ? !this.tot().renglones : !this.lineas()[indice] || this.lineas()[indice].quitado) return;
    this.cerrarResultados();
    this.limpiar();
    this.auth.set({ accion, indice, motivo: 0 });
  }

  private teclaAutorizacion(e: KeyboardEvent, k: string): void {
    const a = this.auth()!;
    if (k === 'Escape') { e.preventDefault(); this.auth.set(null); this.limpiar(); return; }
    if (!a.motivo) { if (k.length === 1) e.preventDefault(); if (/^[1-4]$/.test(k)) this.auth.set({ ...a, motivo: Number(k) }); return; }
    if (this.pideQuedan()) {
      if (k === 'Enter') {
        e.preventDefault();
        const t = this.texto().trim(), hay = this.lineas()[a.indice].cantidad;
        if (!/^\d+$/.test(t) || Number(t) >= hay) return this.avisar('error', 'Teclea cuántas se lleva el cliente: de 0 a ' + (hay - 1) + '.');
        this.auth.set({ ...a, quedan: Number(t) });
        this.limpiar();
        return;
      }
      if (k.length === 1 && !/\d/.test(k)) e.preventDefault();
      return;
    }
    if (k === 'Enter') {
      e.preventDefault();
      if (this.texto().trim().length < 4) return this.avisar('error', 'El PIN del supervisor lleva al menos 4 dígitos.');
      void this.aplicarAutorizacion(a);
      return;
    }
    // El lector teclea el QR con letras y números; un PIN con letras lo rechaza la comprobación.
    if (k.length === 1 && !/[\da-z]/i.test(k)) e.preventDefault();
  }

  private async aplicarAutorizacion(a: Autorizacion): Promise<void> {
    const aut = await this.autorizar(a.accion);
    if (!aut.ok) return;
    const motivo = MOTIVOS_QUITAR[a.motivo - 1], quien = aut.sello.quien;
    const l = this.lineas()[a.indice];
    const acto = a.accion === 'cancelar'
      ? actoTicketCancelado(this.yo, this.ticketId, this.folio(), this.lineas(), this.tot().total, motivo)
      // [PDV.MOS] Con «quedan», al libro va lo que SALIÓ (sus piezas, al precio que tenían), no el renglón entero.
      : actoRenglonQuitado(this.yo, this.ticketId, this.folio(), a.quedan ? { ...l, cantidad: l.cantidad - a.quedan, cantidadPrecio: cantidadParaPrecio(l) } : l, { accion: a.accion === 'bajar' && l.cantidad > 1 ? 'bajar' : 'quitar', motivo, inmediata: false });
    if (!(await this.anotar(conAutorizacion(marcarDeEspera(acto, this.deEspera()), aut.sello)))) return;
    this.auth.set(null);
    this.limpiar();
    const fue = this.deEspera();
    const conQuien = quien === SIN_VALIDAR ? '' : ' ' + quien[0].toUpperCase() + quien.slice(1) + '.';
    if (a.accion === 'cancelar') { this.siguienteCliente(); return this.avisar('ok', (fue && this.libroActivo() ? 'Ticket cancelado con autorización. Estuvo en espera: el incidente queda para Prevención.' : 'Ticket cancelado con autorización.') + conQuien); }
    if (a.accion === 'bajar' && l.cantidad > 1) this.cambiarLinea(a.indice, { cantidad: l.cantidad - 1 });
    else if (a.quedan) this.cambiarLinea(a.indice, { cantidad: a.quedan });
    else this.cambiarLinea(a.indice, { quitado: { motivo, quien } });
    this.avisar('ok', 'Autorizado: ' + motivo.toLowerCase() + '.' + conQuien);
  }

  /**
   * [PDV.QR] DH — Comprueba a quien autoriza (el QR de su teléfono o su PIN). Si no pasa, lo dice, limpia el campo y el
   * panel sigue abierto para el siguiente intento.
   */
  private async autorizar(acto: ActoAutorizable): Promise<Autorizado> {
    const listo = this.selloListo;
    this.selloListo = null;
    if (listo?.acto === acto) return { ok: true, sello: listo.sello };
    const suc = this.suc();
    if (this.ocupado() || !suc) return { ok: false, mensaje: '' };
    this.ocupado.set(true);
    const r = await this.autorizaciones.pedir({ texto: this.texto(), acto, suc, deviceId: this.libroActivo() ? this.libro.resumen().identidad?.device_id ?? null : null, yo: this.yo })
      .finally(() => this.ocupado.set(false));
    if (r.ok) this.espera.anular(); // la autorizaron en la tienda antes de que contestaran a distancia
    if (!r.ok) { this.limpiar(); this.avisar('error', r.mensaje); }
    else if (!this.autorizaConQr()) void this.refrescarAutorizan(); // alguien acaba de registrarse: el aviso de «nadie» ya no es cierto
    return r;
  }

  /** [PDV.DIS] F9 — Se lo pide a quien no está en la tienda. Lo que va es lo que la ventana ya tiene; no se teclea nada más. */
  async pedirADistancia(): Promise<void> {
    const p = this.porAutorizar(), suc = this.suc();
    if (!p || !suc || this.espera.viva() || this.ocupado()) return;
    if (p.acto === 'devolver') { const g = bloqueoPorGaveta(this.cajon.estado()); if (g) return this.avisar('error', g); }
    this.limpiar();
    const no = await this.espera.pedir(p, { suc, deviceId: this.libro.resumen().identidad?.device_id ?? null }, (f) => void this.contestaron(p, f));
    if (no) this.avisar('error', no);
    this.enfocar();
  }

  anularSolicitud(): void { if (this.espera.anular()) this.avisar('aviso', 'Solicitud anulada. Usa el QR o el PIN, o pídela otra vez.'); this.enfocar(); }

  private async contestaron(p: PorAutorizar, f: FinDeEspera): Promise<void> {
    if (f.fin === 'rechazada') return this.avisar('error', f.quien[0].toUpperCase() + f.quien.slice(1) + ' rechazó la solicitud.');
    if (f.fin === 'vencida') return this.avisar('error', 'Nadie contestó en 5 minutos y la solicitud venció. Pídela otra vez, o usa el QR o el PIN.');
    if (f.fin === 'anulada') return this.avisar('aviso', 'La solicitud quedó anulada. Pídela otra vez, o usa el QR o el PIN.');
    // Si justo se está comprobando un PIN o guardando un acto, se espera: vale lo que llegó primero.
    while (this.ocupado()) await new Promise((r) => setTimeout(r, 50));
    const ahora = this.porAutorizar();
    if (!ahora || claveDe(ahora) !== claveDe(p)) return;
    this.selloListo = { acto: p.acto, sello: f.sello };
    const c = this.conteo(), a = this.auth(), tk = this.tickets();
    if (c) await this.confirmarConteo(c, '');
    else if (a) await this.aplicarAutorizacion(a);
    else if (tk?.devolver) await this.devolver(tk.lista[tk.i], MOTIVOS_DEVOLUCION[tk.devolver.motivo - 1]);
    this.selloListo = null; // si no se llegó a usar, no queda para otra cosa
  }

  /** Las llaves de quienes autorizan en la sucursal: al abrir la caja y cada 30 min, para comprobar sin red. */
  private async refrescarAutorizan(): Promise<void> {
    const s = this.suc();
    if (!s) return;
    const poner = () => { this.autorizaConQr.set(this.autorizaciones.configurada(s)); this.distanciaPrendida.set(this.autorizaciones.aDistancia(s)); };
    poner();
    await this.autorizaciones.bajar(s);
    if (this.suc() === s) poner();
  }

  // ── Cobro ──
  /**
   * [PDV.AGT] R3: al abrir «Turno y equipo» se vuelve a saludar al programa, para que lo que el menú dice de él y de su
   * impresora sea de ahora. Sólo si esta PC ya se emparejó: donde no hay programa, buscarlo haría que Chrome pidiera permiso.
   */
  alternarMenu(): void {
    this.menu.set(!this.menu());
    if (this.menu() && this.agente.emparejada()) void this.agente.detectar();
  }

  async conectarGaveta(): Promise<void> {
    const err = await this.cajon.conectar();
    if (err) this.avisar('aviso', err); else this.avisar('ok', 'Gaveta conectada: se abrió para calibrarla, ciérrala para cobrar. Se abre sola al cobrar en efectivo, y abierta no deja cobrar.');
    this.enfocar();
  }

  async cobrar(v: string): Promise<void> {
    if (!this.tot().renglones) return this.avisar('aviso', 'El ticket está vacío.');
    if (this.frenaBloqueo()) return;
    const g = bloqueoPorGaveta(this.cajon.estado());
    if (g) return this.avisar('error', g);
    // [PDV.SEG] El turno lo dice el libro del equipo, no la memoria de esta ventana: en la prueba de romper, otra pestaña
    // entregó el corte y ésta siguió vendiendo en efectivo, y esa venta no entró en ningún esperado.
    if (this.libroActivo()) {
      // [PDV.SEG] Doble F12 (batería e2e, 2026-12-18): mientras se lee el turno, la pantalla sigue en venta con el importe
      // en el campo, y un segundo F12 cobraba otra vez (dos tickets, el cambio de más y un faltante falso en el corte).
      // Ocupado desde ANTES de esperar: las teclas esperan, y un segundo F12 antes de un segundo se descarta (S18).
      if (this.ocupado()) return;
      this.ocupado.set(true);
      const t = await this.libro.turnoAbierto().catch(() => undefined).finally(() => this.ocupado.set(false));
      if (t === undefined) return this.avisar('error', 'No pude leer el turno guardado en este equipo: no se cobró. Reintenta; si sigue, avisa a Sistemas.');
      if (!t) {
        this.turno.set(null);
        this.efectivoVendido.set(0);
        return this.avisar('error', 'Este turno ya se cortó (en otra ventana o equipo). Abre turno (cuenta el fondo) y vuelve a cobrar: el ticket sigue aquí.');
      }
    }
    if (!v) { this.estado.set('cobro'); this.limpiar(); return; }
    const imp = leerImporte(v);
    if (imp === null) return this.avisar('error', 'Para cobrar con importe teclea sólo el número, por ejemplo 250, y F12.');
    const err = errorEfectivo(imp, this.saldo());
    if (err) return this.avisar('error', err);
    this.estado.set('cobro');
    this.pagar('Efectivo', imp);
  }

  /** [PDV.SIM] El dinero de un turno sólo lo mueve quien lo abrió: si aquí no se vende, lo dice y devuelve true. */
  private frenaBloqueo(): boolean {
    const b = this.bloqueo();
    if (b) this.avisar('error', b.titulo + '. ' + b.texto);
    return !!b;
  }

  private teclaCobro(e: KeyboardEvent, k: string, v: string): void {
    if (k !== 'Escape' && this.bloqueo()) { e.preventDefault(); this.frenaBloqueo(); return; }
    // Pagado completo pero sin guardar (falló el libro): Enter vuelve a intentar cerrar el ticket.
    if (this.pagos().length && this.saldo() <= 0.004) { if (k === 'Enter') { e.preventDefault(); void this.cerrarTicket(); } return; }
    // [PDV.TPV] Esperando la referencia del comprobante: Enter la aplica, Esc deja ese pago sin aplicar.
    const ref = this.refPendiente();
    if (ref) {
      if (k === 'Escape') { e.preventDefault(); this.refPendiente.set(null); this.limpiar(); return; }
      if (k !== 'Enter') return;
      e.preventDefault();
      const err = errorReferencia(ref.forma, v);
      if (err) return this.avisar('error', err);
      this.refPendiente.set(null);
      this.pagar(ref.forma.etiqueta, ref.importe, { referencia: normalizarReferencia(v), origen: 'manual', terminal: null });
      return;
    }
    if (k === 'Enter' || k === 'F2' || k === 'F3' || k === 'F4') {
      e.preventDefault();
      const rapido = this.teclas.length >= 4 && (this.teclas[this.teclas.length - 1] - this.teclas[0]) / (this.teclas.length - 1) < 35;
      this.teclas = [];
      if (k === 'Enter' && rapido && /^\d{4,}$/.test(v)) {
        if (this.pagos().length) return this.avisar('error', 'Hay un pago aplicado: termina el cobro antes de agregar productos.');
        this.estado.set('venta'); this.limpiar(); void this.agregarPorCodigo(v, 1, false); return;
      }
      const imp = v ? leerImporte(v) : this.saldo();
      if (imp === null) return this.avisar('error', 'En el cobro sólo va el importe recibido.');
      const forma = formaPorTecla(k)!;
      if (!forma.pideReferencia) { this.pagar(forma.etiqueta, imp); return; }
      if (imp > this.saldo()) return this.avisar('error', forma.etiqueta + ' no puede ser mayor que lo que falta (' + pesos(this.saldo()) + ').');
      void this.cobrarConComprobante(forma, imp);
      return;
    }
    if (k === 'Escape') {
      e.preventDefault();
      if (this.aviso()) this.aviso.set(null);
      else if (v) this.limpiar();
      else if (!this.pagos().length) this.estado.set('venta');
      else this.avisar('aviso', 'Ya hay un pago aplicado: completa el saldo.');
      return;
    }
    if (k.length === 1 && !/[\d.,$]/.test(k) && !e.ctrlKey) { e.preventDefault(); this.avisar('aviso', 'En el cobro sólo va el importe recibido.'); }
  }

  /**
   * `[PDV.TPV]` Tarjeta o transferencia. Con terminal conectada, cobra ella y dice crédito o débito y la autorización;
   * sin terminal (hoy), la cajera cobra en la terminal suelta y teclea la referencia del comprobante.
   */
  private async cobrarConComprobante(forma: FormaDePago, importe: number): Promise<void> {
    if (forma.tarjeta && (await this.terminal.disponible().catch(() => false))) {
      if (this.ocupado()) return;
      this.ocupado.set(true);
      this.avisar('aviso', 'Cobrando ' + pesos(importe) + ' en la terminal: que el cliente pase su tarjeta.');
      try {
        const r = await this.terminal.cobrar({ importe, ticketId: this.ticketId, folio: this.folio() });
        const p = pagoDesdeTerminal(r, importe);
        if (!p.ok) return this.avisar('error', p.motivo);
        this.pagar(p.forma.etiqueta, importe, { referencia: p.referencia, origen: 'terminal', terminal: p.datos });
      } catch {
        this.avisar('error', 'La terminal no contestó. Cobra en la terminal suelta y teclea la referencia.');
        this.refPendiente.set({ forma, importe });
        this.limpiar();
      } finally {
        this.ocupado.set(false);
      }
      return;
    }
    this.refPendiente.set({ forma, importe });
    this.limpiar();
  }

  private pagar(forma: EtiquetaForma, recibido: number, comprobante?: Pick<Pago, 'referencia' | 'origen' | 'terminal'>): void {
    const g = bloqueoPorGaveta(this.cajon.estado());
    if (g) return this.avisar('error', g);
    const saldo = this.saldo();
    // [PDV.SEG] Ya pagado: un pago más sólo podía ser una tecla repetida (quedaba aplicado en $0 con todo de cambio).
    if (saldo <= 0.004) return;
    if (forma === 'Efectivo') { const err = errorEfectivo(recibido, saldo); if (err) return this.avisar('error', err); }
    else if (recibido > saldo) return this.avisar('error', forma + ' no puede ser mayor que lo que falta (' + pesos(saldo) + ').');
    // [PDV.SEG] Un pago con comprobante de $0.00 se aceptaba (y dejaba el cobro trabado: con un pago aplicado no hay Esc).
    else if (!(recibido > 0)) return this.avisar('error', 'Teclea el importe que pagó con ' + forma.toLowerCase() + ': no puede ser cero.');
    const aplicado = Math.min(recibido, saldo);
    const c = comprobante ?? { referencia: null, origen: 'manual' as const, terminal: null };
    this.pagos.update((p) => [...p, { forma, recibido, aplicado, cambio: forma === 'Efectivo' ? r2(recibido - aplicado) : 0, ...c }]);
    this.limpiar();
    this.aviso.set(null);
    if (this.saldo() <= 0.004) void this.cerrarTicket();
  }

  /** El ticket queda «cobrado» sólo después de guardarse en el libro de la caja. */
  private cerrando = false;
  private async cerrarTicket(): Promise<void> {
    // [PDV.SEG] Un solo cierre por ticket: entre calcular la huella y guardar, una segunda llamada anotaba otro ticket_cerrado.
    if (this.cerrando || this.estado() === 'cobrado') return;
    this.cerrando = true;
    try { await this.cerrarTicketUnaVez(); } finally { this.cerrando = false; }
  }

  private async cerrarTicketUnaVez(): Promise<void> {
    // [PDV.VAL] R1a: el código del QR de factura. Al libro va sólo su huella; el código vive aquí, para el F9 de este ticket.
    // Si este navegador no puede calcular la huella (sin https), el ticket se cierra igual y sin QR.
    // [PDV.SEG] Un ticket recuperado tras recargar se revisa contra el libro: si ya se cobró, no se cobra otra vez.
    // [PDV.MOS] Y cualquier otro: con la caja abierta en dos pestañas, la otra pudo cobrarlo primero.
    if (this.libroActivo()) {
      // Ocupado desde ANTES de leer y hasta que `anotar` termine: sin esto, la tecla que llega en ese hueco se pierde (S18).
      this.ocupado.set(true);
      const ev = await this.libro.eventosDelTurno().catch(() => null);
      const asentado = ev ? asentadoEnElLibro(this.ticketId, ev) : null;
      if (asentado) {
        const r = decidirRecuperacion({ ticket_id: this.ticketId, folio: this.folio(), lineas: this.lineas(), pagos: this.pagos(), estado: this.estado() }, ev!);
        this.siguienteCliente();
        this.ocupado.set(false);
        return this.avisar(asentado === 'cerrado' ? 'ok' : 'aviso', r.aviso);
      }
    }
    const token = this.tokenFactura() ?? nuevoTokenFactura();
    const huella = await huellaTokenFactura(token).catch(() => null);
    if (!(await this.anotar(actoTicketCerrado(this.yo, this.ticketId, this.folio(), this.lineas(), this.tot().total, this.pagos(), this.cliente() ? clienteDelTicket(this.cliente()!) : null, huella)))) { this.tokenFactura.set(token); return; }
    this.tokenFactura.set(huella ? token : null);
    this.cobradoEn = Date.now();
    this.impreso.set(false);
    this.estado.set('cobrado');
    this.efectivoVendido.update((v) => r2(v + this.pagos().filter((p) => p.forma === 'Efectivo').reduce((a, p) => a + p.aplicado, 0)));
    if (abreGavetaAlCobrar(this.pagos())) this.abrirGaveta('cobro_efectivo');
    this.tono(1320, 60);
    // [PDV.ESP] El que estuvo en espera no se entrega sin su ticket: con el programa de la caja sale solo.
    if (this.deEspera() && this.agente.estado() === 'listo') await this.imprimirTicket();
    // [PDV.AUT.5] Cerrado el ticket, se revisan los precios mientras el cliente se va: el siguiente ya cobra al día.
    void this.revisarPrecios();
  }

  /**
   * `[PDV.CLI]` F9 al terminar de cobrar: el ticket en el rollo de 80 mm, con el cliente y cómo pagó.
   * `[PDV.SEG]` PDV.25: cada impresión queda en el libro ANTES de mandarse, y desde la segunda el papel dice «COPIA n».
   */
  async imprimirTicket(): Promise<void> {
    if (this.estado() !== 'cobrado') return;
    const s = this.suc();
    const datos: DatosTicketCaja = {
      folio: this.folio(), fecha: todayMx(), sucursal: s || null, sucursalNombre: s ? warehouseName(s) : null, cajero: this.yo || null,
      cliente: this.cliente() ? clienteDelTicket(this.cliente()!) : null, lineas: this.lineas(),
      pagos: this.pagos().map((p) => ({ forma: p.forma, recibido: p.recibido, referencia: p.referencia, cambio: p.cambio })),
    };
    const copia = this.impresionesActual;
    if (!(await this.anotar(actoTicketImpreso(this.yo, { ticket_id: this.ticketId, folio: this.folio() }, copia)))) return;
    this.impresionesActual++;
    this.impreso.set(true);
    this.mandarAImprimir(datos, copia, ligaFactura(this.tokenFactura()));
  }

  /**
   * Manda el ticket ya anotado: al programa de la caja si está listo, si no por el navegador. `listo` es el aviso cuando la
   * impresora lo recibió (uno solo: el del programa llega después y taparía otro que se pusiera antes).
   */
  private mandarAImprimir(datos: DatosTicketCaja, copia: number, urlFactura: string | null, listo = 'Ticket enviado a la impresora.'): void {
    const ticket = { ...ticketDeCaja(datos), marca: marcaConCopia(MARCA_PRACTICA, copia) };
    // `[PDV.AGT]` R1: con el programa de la caja, el mismo texto va directo a la impresora y corta. Si falla NO se manda
    // por el navegador: la impresora por omisión de Windows podría ser otra, y el ticket saldría dos veces o donde no es.
    if (this.agente.estado() === 'listo') {
      // [PDV.TKT] La opción B (Edgar, 2026-12-18): marca, totales grandes, folio en código de barras. Sin página para
      // facturar todavía, sin QR (urlFactura nula): el ticket dice que la factura se pide en caja.
      const ancho = this.agente.columnas();
      const bytes = escPosDeBloques(bloquesTicketMostrador({
        ...datos, caja: this.libro.resumen().identidad?.label ?? null, ahora: new Date(), marca: marcaConCopia(MARCA_PRACTICA, copia), pie: PIE_PRACTICA_CORTO,
        fiscal: null, urlFactura,
      }, ancho), ancho);
      void this.agente.enviar(crypto.randomUUID(), bytes).then((err) =>
        err ? this.avisar('error', err + ' Luego vuelve a dar F9.') : this.avisar('ok', listo));
      return;
    }
    const ok = imprimirTicketVenta(ticket, { mostrador: true });
    if (!ok) this.avisar('error', 'No se pudo preparar la impresión. Vuelve a dar F9.');
    else if (copia) this.avisar('ok', listo);
  }

  private siguienteCliente(): void {
    this.numeroTope = Math.max(this.numeroTope, this.numero);
    this.numero = numeroSiguiente(this.numero, this.numeroTope, this.esperando());
    this.deEspera.set(false);
    this.ticketId = uuidV4();
    this.folio.set(this.folioDe(this.numero));
    this.renglones.set([]);
    this.pagos.set([]);
    this.cliente.set(null);
    this.sel.set(-1);
    this.ultimo.set(null);
    this.tokenFactura.set(null);
    this.impresionesActual = 0;
    this.sumandoPeso.set(false);
    this.pesoPreguntado = null;
    this.estado.set('venta');
    this.aviso.set(null);
  }

  // ── [PDV.ESP] Tickets en espera (F3) ──
  /** F3 al vender: con productos, pone el ticket en espera; vacío, abre la lista. */
  teclaEspera(): void {
    if (this.verEspera() !== null) { this.verEspera.set(null); this.enfocar(); return; }
    if (this.faltaSuTicket()) return;
    if (this.estado() === 'cobrado') this.siguienteCliente();
    if (this.estado() !== 'venta' || this.auth() || this.conteo() || this.tickets() || this.buscandoCliente() || this.verificando() || this.sumandoPeso()) return;
    if (!this.turno()) return this.avisar('aviso', 'Primero abre el turno.');
    this.cerrarResultados(); this.limpiar();
    this.leerEspera();
    if (this.lineas().length) { if (!this.frenaBloqueo()) void this.ponerEnEspera(); return; }
    if (!this.esperando().length) return this.avisar('aviso', 'No hay tickets en espera. Con productos en el ticket, F3 lo pone en espera.');
    this.verEspera.set(0);
    this.enfocar();
  }

  private teclaListaEspera(e: KeyboardEvent, k: string): void {
    const n = this.esperando().length, i = this.verEspera() ?? 0;
    if (k.length === 1 || k === 'Enter' || k === 'Escape' || k.startsWith('Arrow')) e.preventDefault();
    if (k === 'Escape' || k === 'F3' || !n) { this.verEspera.set(null); return; }
    if (k === 'ArrowDown' || k === 'ArrowUp') { this.verEspera.set((i + (k === 'ArrowDown' ? 1 : -1) + n) % n); return; }
    if (k === 'Enter') void this.retomar(this.esperando()[i].ticket.ticket_id);
  }

  private async ponerEnEspera(): Promise<void> {
    const s = this.suc();
    if (!s) return;
    const no = porQueNoEspera({ vivos: this.tot().renglones, pagos: this.pagos().length, refPendiente: !!this.refPendiente(), esperando: this.esperando().length });
    if (no) return this.avisar('aviso', no);
    const antes = this.esperando(), folio = this.folio(), ahora = new Date().toISOString();
    const ticket: TicketEnCurso<Pago, ClienteCaja, { forma: FormaDePago; importe: number }> = {
      v: 1, sucursal: s, ticket_id: this.ticketId, numero: this.numero, folio, lineas: this.lineas(), pagos: [], cliente: this.cliente(),
      estado: 'venta', ref_pendiente: null, token_factura: this.tokenFactura(), impresiones: 0, guardado_at: ahora, de_espera: true,
    };
    // Primero en el equipo y luego en el libro: si algo falla, el ticket sigue en la pantalla.
    if (!this.escribirEspera(s, [...antes, { desde: ahora, ticket }])) return this.avisar('error', 'Este equipo no deja guardar tickets en espera: termina de cobrar éste. Avisa a Sistemas.');
    if (!(await this.anotar(actoTicketEnEspera(this.yo, this.ticketId, folio, this.lineas())))) { this.escribirEspera(s, antes); return; }
    this.siguienteCliente();
    this.guardarTicket();
    this.avisar('aviso', 'Ticket ' + folio + ' en espera, sin cobrar: no entregues la mercancía. F3 lo retoma.');
  }

  private async retomar(id: string): Promise<void> {
    const s = this.suc();
    if (!s || this.lineas().length) return;
    await this.depurarEspera();
    const x = this.esperando().find((y) => y.ticket.ticket_id === id);
    if (!x) { this.verEspera.set(null); return this.avisar('aviso', 'Ese ticket ya no está en espera: se cobró o se canceló en otra pestaña de la caja.'); }
    const t = x.ticket;
    if (!(await this.anotar(actoTicketRetomado(this.yo, t.ticket_id, t.folio, t.lineas, minutosEnEspera(x.desde, Date.now()))))) return;
    this.verEspera.set(null);
    this.numeroTope = Math.max(this.numeroTope, this.numero - 1);
    this.ticketId = t.ticket_id;
    this.numero = t.numero;
    this.folio.set(t.folio);
    this.renglones.set(t.lineas);
    this.pagos.set([]);
    this.cliente.set(t.cliente);
    this.tokenFactura.set(t.token_factura);
    this.impresionesActual = 0;
    this.ultimo.set(null);
    this.deEspera.set(true);
    this.sel.set(t.lineas.length - 1);
    // Queda guardado como ticket en curso ANTES de salir de la espera: una recarga en medio no lo pierde.
    this.guardarTicket();
    this.escribirEspera(s, this.esperando().filter((y) => y.ticket.ticket_id !== id));
    this.avisar('aviso', 'Ticket ' + t.folio + ' de vuelta. Cóbralo y entrega la mercancía con su ticket.');
  }

  /** Lo que hay en espera en este equipo (otra pestaña pudo cambiarlo). */
  private leerEspera(s = this.suc()): void {
    if (!s) return;
    try { this.esperando.set(leerEnEspera(localStorage.getItem(claveEnEspera(s)), s)); } catch { /* sin almacenamiento no hay espera: lo dice ponerEnEspera */ }
  }

  private escribirEspera(s: string, lista: TicketEnEspera<Pago, ClienteCaja, { forma: FormaDePago; importe: number }>[]): boolean {
    try {
      if (lista.length) localStorage.setItem(claveEnEspera(s), JSON.stringify(lista)); else localStorage.removeItem(claveEnEspera(s));
      this.esperando.set(lista);
      return true;
    } catch { return false; }
  }

  /** Saca de la espera lo que el libro ya tiene cobrado o cancelado. */
  private async depurarEspera(): Promise<void> {
    const s = this.suc();
    this.leerEspera();
    if (!s || !this.libroActivo() || !this.esperando().length) return;
    const ev = await this.libro.eventosDelTurno().catch(() => null);
    const quedan = losQueEsperan(this.esperando(), ev);
    if (quedan.length !== this.esperando().length) this.escribirEspera(s, quedan);
  }

  /** El ticket que estuvo en espera no se deja sin imprimir: la mercancía se entrega con él. */
  private faltaSuTicket(): boolean {
    if (!this.faltaImprimir()) return false;
    this.avisar('error', 'Este ticket estuvo en espera: imprímelo con F9 y entrega la mercancía con él.');
    return true;
  }

  minutosEspera(x: TicketEnEspera): number { return minutosEnEspera(x.desde, this.minuto()); }
  totalEspera(x: TicketEnEspera): number { return totalesCaja(x.ticket.lineas).total; }
  productosEspera(x: TicketEnEspera): string { return productosDeLaEspera(x.ticket.lineas); }

  // ── Tickets del turno (F2): reimprimir con registro y devolver (`[PDV.SEG]` D9 y PDV.25) ──
  async abrirTickets(): Promise<void> {
    if (this.estado() === 'cobro' || this.faltaSuTicket()) return;
    if (this.estado() === 'cobrado') this.siguienteCliente();
    if (this.lineas().length) return this.avisar('aviso', 'Termina o cancela el ticket en curso antes de ver los tickets del turno.');
    if (this.frenaBloqueo()) return;
    if (!this.turno()) return this.avisar('aviso', 'Sin turno abierto no hay tickets que ver.');
    this.cerrarResultados(); this.limpiar();
    this.ocupado.set(true);
    const ev = await this.libro.eventosDelTurno().catch(() => null).finally(() => this.ocupado.set(false));
    if (!ev) return this.avisar('error', 'No pude leer los tickets guardados en este equipo. Reintenta; si sigue, avisa a Sistemas.');
    this.tickets.set({ lista: ticketsDelTurno(ev), i: 0, devolver: null });
  }

  private teclaTickets(e: KeyboardEvent, k: string): void {
    const tk = this.tickets()!;
    const t = tk.lista[tk.i];
    if (k === 'Escape') {
      e.preventDefault();
      if (tk.devolver) { this.tickets.set({ ...tk, devolver: null }); this.limpiar(); return; }
      this.tickets.set(null); this.limpiar(); return;
    }
    if (tk.devolver) {
      if (!tk.devolver.motivo) { if (k.length === 1) e.preventDefault(); if (/^[1-4]$/.test(k)) this.tickets.set({ ...tk, devolver: { motivo: Number(k) } }); return; }
      if (k === 'Enter') {
        e.preventDefault();
        if (this.texto().trim().length < 4) return this.avisar('error', 'El PIN del supervisor lleva al menos 4 dígitos.');
        void this.devolver(t, MOTIVOS_DEVOLUCION[tk.devolver.motivo - 1]);
        return;
      }
      if (k.length === 1 && !/[\da-z]/i.test(k)) e.preventDefault();
      return;
    }
    if (k.length === 1) e.preventDefault();
    if ((k === 'ArrowDown' || k === 'ArrowUp') && tk.lista.length) {
      e.preventDefault();
      const n = tk.lista.length;
      this.tickets.set({ ...tk, i: (tk.i + (k === 'ArrowDown' ? 1 : -1) + n) % n });
      setTimeout(() => (globalThis.document?.querySelector('.cj-tk-on') as HTMLElement | null)?.scrollIntoView?.({ block: 'nearest' }), 0);
      return;
    }
    if (!t) return;
    if (k === 'F9' || k === 'Enter') { e.preventDefault(); void this.reimprimir(t); return; }
    if (k === 'F10') {
      e.preventDefault();
      const no = porQueNoSeDevuelve(t);
      if (no) return this.avisar('error', no);
      this.tickets.set({ ...tk, devolver: { motivo: 0 } });
    }
  }

  /** Reimprime un ticket del turno: se anota ANTES (con su número de copia) y el papel dice «COPIA n». */
  private async reimprimir(t: TicketDelTurno): Promise<void> {
    const s = this.suc();
    const datos: DatosTicketCaja = {
      folio: t.folio, fecha: todayMx(), sucursal: s || null, sucursalNombre: s ? warehouseName(s) : null, cajero: this.yo || null,
      cliente: t.cliente, lineas: lineasDelTicket(t),
      pagos: t.pagos.map((p) => ({ forma: formaPorCodigo(p.forma)?.etiqueta ?? p.forma, recibido: p.aplicado, referencia: p.referencia, cambio: 0 })),
    };
    const copia = t.impresiones;
    if (!(await this.anotar(actoTicketImpreso(this.yo, t, copia)))) return;
    const tk = this.tickets();
    if (tk) this.tickets.set({ ...tk, lista: tk.lista.map((x) => (x.ticket_id === t.ticket_id ? { ...x, impresiones: x.impresiones + 1 } : x)) });
    // La copia no lleva el QR de factura: el código vive sólo en la pantalla del cobro, y al libro va su huella.
    this.mandarAImprimir(datos, copia, null, copia
      ? 'Copia ' + copia + ' del ticket ' + t.folio + ' enviada a la impresora; quedó anotada.'
      : 'Ticket ' + t.folio + ' enviado a la impresora; quedó anotado.');
  }

  /**
   * `[PDV.SEG]` D9 — Devuelve el ticket entero. Se anota primero; el efectivo sale de la gaveta (se abre sola) y baja lo
   * esperado del corte; lo pagado con tarjeta o transferencia se regresa por el banco, con su referencia.
   */
  private async devolver(t: TicketDelTurno, motivo: string): Promise<void> {
    const efectivo = efectivoDelTicket(t);
    if (efectivo > 0) { const g = bloqueoPorGaveta(this.cajon.estado()); if (g) return this.avisar('error', g); }
    if (this.libroActivo()) {
      this.ocupado.set(true);
      const turno = await this.libro.turnoAbierto().catch(() => undefined).finally(() => this.ocupado.set(false));
      if (turno === undefined) return this.avisar('error', 'No pude leer el turno guardado en este equipo: no se devolvió. Reintenta; si sigue, avisa a Sistemas.');
      if (!turno) { this.tickets.set(null); this.limpiar(); return this.avisar('error', 'Este turno ya se cortó: la devolución se hace en Kepler.'); }
    }
    const aut = await this.autorizar('devolver');
    if (!aut.ok) return;
    if (!(await this.anotar(conAutorizacion(actoTicketDevuelto(this.yo, t, motivo), aut.sello)))) return;
    this.limpiar();
    this.tickets.set(null);
    if (efectivo > 0) { this.efectivoVendido.update((v) => r2(v - efectivo)); this.abrirGaveta('devolucion'); }
    this.avisar('ok', 'Ticket ' + t.folio + ' devuelto. ' + reembolsosEnPalabras(t).join('. ') + '.');
  }

  reembolsos(t: TicketDelTurno): string[] { return reembolsosEnPalabras(t); }
  formasDe(t: TicketDelTurno): string { return t.pagos.map((p) => formaPorCodigo(p.forma)?.etiqueta ?? p.forma).join(' + '); }
  hora(iso: string): string { return horaDelActo(iso); }

  // ── Cliente del ticket (F5) ──
  abrirClientes(): void {
    if (this.faltaSuTicket()) return;
    // Con el ticket ya cobrado, el cliente es del siguiente: se empieza como al escanear su primer producto.
    if (this.estado() === 'cobrado') this.siguienteCliente();
    if (this.estado() !== 'venta') return this.avisar('aviso', 'El cliente se elige antes de cobrar.');
    this.cerrarResultados(); this.limpiar(); this.clientesHit.set([]); this.clientesTotal.set(0); this.hitCliente.set(0);
    this.buscandoCliente.set(true); this.enfocar();
    if (!this.clientesCaja.generado()) void this.clientesCaja.cargar();
  }

  private cerrarClientes(): void { this.buscandoCliente.set(false); this.clientesHit.set([]); this.clientesTotal.set(0); this.limpiar(); }

  elegirCliente(i: number, e?: Event): void {
    e?.preventDefault();
    const c = this.clientesHit()[i];
    if (!c) return;
    // [PDV.AUT] AUT.4 (D2): la caja no revisa el maestro de clientes de Kepler; ese choque se revisa al copiar a Kepler.
    this.cliente.set(c);
    this.cerrarClientes();
    this.avisar('ok', 'Ticket a nombre de ' + c.nombre + '.');
  }

  private teclaCliente(e: KeyboardEvent, k: string, v: string): void {
    if (k === 'Escape') { e.preventDefault(); if (v) { this.limpiar(); this.clientesHit.set([]); this.clientesTotal.set(0); } else this.cerrarClientes(); return; }
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      const n = this.clientesHit().length;
      if (n) this.hitCliente.set((this.hitCliente() + (k === 'ArrowDown' ? 1 : -1) + n) % n);
      return;
    }
    if (k !== 'Enter') return;
    e.preventDefault();
    if (!v) { const habia = !!this.cliente(); this.cliente.set(null); this.cerrarClientes(); if (habia) this.avisar('ok', 'Ticket de público en general.'); return; }
    if (!this.clientesHit().length) {
      if (!this.clientesPorCelular()) return this.avisar('error', 'Ningún cliente registrado con «' + v + '».');
      // Sin las huellas en el equipo, «ninguno» sería falso: se dice que no se pudo buscar por celular.
      return this.avisar('error', this.clientesCaja.celulares().length
        ? 'Ningún cliente registrado con ese celular. Pídele su nombre o su RFC.'
        : 'Este equipo todavía no tiene los celulares de los clientes: busca por nombre o RFC.');
    }
    this.elegirCliente(this.hitCliente());
  }

  // ── Verificador (F6) ──
  abrirVerificador(): void {
    // [PDV.MOS] Contando el fondo sí se puede preguntar un precio, y al salir el conteo sigue donde iba. En el retiro y el corte no:
    // la gaveta está abierta.
    const c = this.conteo();
    if (c && c.tipo !== 'apertura') return this.avisar('aviso', 'Termina el conteo antes de verificar un precio.');
    this.sumandoPeso.set(false);
    this.cerrarResultados(); this.limpiar(); this.verificado.set(null); this.verificadoRespaldo.set(null); this.verificando.set(true); this.enfocar(); }
  private async verificar(v: string): Promise<void> {
    const s = this.suc();
    if (!v || !s) return;
    this.limpiar();
    let codigo = v;
    const c = leerComando(v);
    if (c.tipo === 'texto') {
      const r = await this.svc.buscarEnCatalogo(s, c.texto, 1);
      if (!r?.length) return this.avisar('error', 'No encontrado: ' + v + '.');
      codigo = r[0].codigo;
    } else if (c.tipo === 'codigo') codigo = c.codigo;
    const r = await this.precioDe(codigo, s);
    if (r.estado !== 'encontrado') return this.avisar('error', 'No encontrado: ' + v + '.');
    this.verificado.set(r.producto);
    this.verificadoRespaldo.set(r.origen === 'respaldo' ? edadTexto(r.snapshotAl, Date.now()) : null);
  }

  // ── Pantalla del cliente ──
  abrirCliente(): void { window.open('/tienda/caja/cliente', 'md-caja-cliente', 'popup'); this.enfocar(); }
  private paraCliente() {
    const l = this.lineaSel();
    const p = l && !l.quitado && !l.granel ? precioRenglon(l) : null;
    return {
      estado: this.estado(), total: this.tot().total, ahorro: this.tot().ahorro, saldo: this.saldo(), recibido: this.recibidoTotal(), cambio: this.cambioTotal(),
      efectivo: this.hayEfectivo(), formas: this.formasTexto(),
      verificador: this.paraClienteVerificador(),
      sucursal: this.suc() ? warehouseName(this.suc()) : '',
      cliente: this.cliente() ? { nombre: this.cliente()!.nombre, rfc: this.cliente()!.rfc } : null,
      empujon: p?.siguiente ? 'Llevando ' + (p.siguiente.desde - cantidadParaPrecio(l!)) + ' más de ' + l!.nombre + ', te quedan en ' + pesos(p.siguiente.precio) + ' cada uno.' : '',
      // El cliente lo ve como la cajera: lo último que entra, arriba.
      lineas: this.lineas().map((x, i) => ({ nombre: x.nombre, cantidad: x.granel ? x.cantidad.toFixed(3) + ' kg' : x.cantidad + ' ' + x.unidad.toLowerCase(), importe: importeRenglon(x), quitado: !!x.quitado, sel: i === this.sel() })).reverse(),
    };
  }

  /** [PDV.33] Lo que el cliente ve mientras la cajera le verifica un precio: el mismo dato del panel, en grande. */
  private paraClienteVerificador() {
    if (!this.verificando()) return null;
    const p = this.verificado();
    if (!p) return { nombre: '', unidades: [], mayoreo: [], respaldo: null };
    return {
      nombre: p.nombre,
      unidades: p.unidades.map((u) => ({ nombre: nombreDe(u.u), precio: u.precio_con_iva })),
      mayoreo: p.mayoreo.map((t) => ({ texto: 'Llevando ' + t.desde + ' o más ' + t.palabra, precio: t.precio_con_iva })),
      respaldo: this.verificadoRespaldo(),
    };
  }

  // ── Turno: apertura, retiro y cierre ──
  // La apertura y el retiro se cuentan con el MISMO catálogo que el arqueo (`DENOMINACIONES_MXN`: billetes de $1,000 a
  // $20 y monedas de $20 a 50¢), pieza por pieza. Antes cada uno traía su lista escrita aquí: la apertura juntaba las
  // monedas en un solo importe y el retiro no aceptaba billetes de $50 ni de $20.

  private abrirApertura(): void {
    if (this.turno() || this.conteo() || this.bloqueo()) return;
    this.conteo.set({ tipo: 'apertura', i: 0, vals: [], pin: false });
    this.limpiar();
    this.enfocar();
  }

  /** F8 y el botón «Retiro»: el retiro de la caja, contado a ciegas y anotado en su libro. */
  async retiro(): Promise<void> {
    await this.abrirRetiro();
  }

  async abrirRetiro(): Promise<void> {
    if (this.conteo() || this.ocupado()) return;
    if (this.frenaBloqueo()) return;
    if (!this.turno()) return this.avisar('aviso', 'Primero abre el turno.');
    if (this.lineas().length && this.estado() !== 'cobrado') return this.avisar('aviso', 'Termina o cancela el ticket en curso antes del retiro.');
    if (this.faltaSuTicket()) return;
    if (this.estado() === 'cobrado') this.siguienteCliente();
    this.cerrarResultados();
    this.verificando.set(false);
    // [PDV.SEG] S2: la orden queda en el libro ANTES de abrir; si el retiro no llega (Esc o recargar), la encargada lo ve.
    if (!(await this.anotar(actoGavetaAbierta(this.yo, 'retiro', true)))) return;
    this.conteo.set({ tipo: 'retiro', i: 0, vals: [], pin: false });
    this.abrirGaveta('retiro');
    this.limpiar();
    this.enfocar();
  }

  /**
   * [PDV.AUT] AUT.2 (DT2) — F7, el botón «Corte» y «Corte y cierre del turno»: el conteo ciego de toda la gaveta. Al
   * entregarlo se anota el corte (con lo esperado según el libro) y el turno se cierra. La cajera no ve la diferencia.
   */
  async cerrarTurno(): Promise<void> {
    // [PDV.SIM] El corte de un turno ajeno sí se hace aquí (con la encargada); lo demás que bloquea la caja también lo frena.
    if (this.bloqueo() && this.bloqueo()!.clave !== 'turno_ajeno') { this.frenaBloqueo(); return; }
    if (!this.turno()) return this.avisar('aviso', 'No hay turno abierto que cortar.');
    if (this.conteo() || this.ocupado()) return;
    if (this.lineas().length && this.estado() !== 'cobrado') return this.avisar('aviso', 'Termina o cancela el ticket en curso antes del corte.');
    if (this.faltaSuTicket()) return;
    this.leerEspera();
    if (this.esperando().length) return this.avisar('aviso', (this.esperando().length === 1 ? 'Hay 1 ticket' : 'Hay ' + this.esperando().length + ' tickets') + ' en espera: cóbralo antes del corte (F3), o que la encargada, el jefe de zona o Dirección autorice cancelarlo.');
    if (this.estado() === 'cobrado') this.siguienteCliente();
    this.cerrarResultados();
    this.verificando.set(false);
    // [PDV.SEG] S2: igual que el retiro, la orden de abrir para el corte queda en el libro antes de abrir.
    if (!(await this.anotar(actoGavetaAbierta(this.yo, 'arqueo', true)))) return;
    this.conteo.set({ tipo: 'corte', i: 0, vals: [], pin: false });
    this.abrirGaveta('arqueo');
    this.limpiar();
    this.enfocar();
  }

  /** [PDV.AUT] AUT.3 — Pide el límite a la central; si no contesta, se queda lo guardado (la caja sigue sin red). */
  private async refrescarLimite(): Promise<void> {
    const id = this.libro.resumen().identidad?.device_id;
    if (!this.libroActivo() || !id) return;
    try {
      this.limiteCaja.set(await this.limites.bajar(id));
    } catch {
      /* sin respuesta: lo guardado sigue rigiendo */
    }
  }

  /** [PDV.AUT] AUT.3 (DL4) — El límite que rige hoy para este equipo, para anotarlo en el turno que se abre. */
  private limiteParaAbrir(): LimiteDelTurno | null {
    const id = this.libro.resumen().identidad?.device_id;
    return this.libroActivo() && id ? limiteQueRige(this.limiteCaja(), id, todayMx()) : null;
  }

  /**
   * [PDV.AUT] AUT.2 — Al abrir la pantalla con el libro activo, el turno sale del libro del equipo: una recarga ya no
   * pierde el fondo ni los retiros. Si el libro no se puede leer, se dice y no se inventa un turno.
   */
  /** [PDV.SEG] Al abrir la caja: el ticket que quedó en este equipo, tal como estaba (renglones, cliente, pagos, folio). */
  private recuperarTicket(s: string): void {
    let raw: string | null = null;
    try { raw = localStorage.getItem(claveTicketEnCurso(s)); } catch { /* sin almacenamiento: lo dice guardarTicket */ }
    this.ticketGuardado = raw;
    this.leerEspera(s);
    const t = leerTicketEnCurso<Pago, ClienteCaja, { forma: FormaDePago; importe: number }>(raw, s);
    if (t && t.estado === 'cobrado') {
      // Ya está en el libro (F2 lo reimprime): no vuelve, y la caja sigue con el siguiente folio.
      try { localStorage.removeItem(claveTicketEnCurso(s)); } catch { /* nada que hacer */ }
    } else if (t && !this.lineas().length && this.estado() === 'venta') {
      const r = decidirRecuperacion(t, null);
      this.ticketId = t.ticket_id;
      this.numero = t.numero;
      this.folio.set(t.folio);
      this.renglones.set(t.lineas);
      this.pagos.set(t.pagos);
      this.cliente.set(t.cliente);
      this.refPendiente.set(t.ref_pendiente);
      this.tokenFactura.set(t.token_factura);
      this.impresionesActual = t.impresiones;
      this.deEspera.set(t.de_espera === true || this.esperando().some((x) => x.ticket.ticket_id === t.ticket_id));
      // La recarga cayó a medio poner o retomar: está en los dos lados, y manda el de la pantalla.
      if (this.esperando().some((x) => x.ticket.ticket_id === t.ticket_id)) this.escribirEspera(s, this.esperando().filter((x) => x.ticket.ticket_id !== t.ticket_id));
      this.estado.set(t.estado);
      this.sel.set(t.lineas.length - 1);
      this.ticketRecuperado = t.ticket_id;
      this.avisar('aviso', r.aviso);
    }
    this.ticketLeidoEn.set(s);
  }

  /** Lo que se guarda en el equipo: el ticket en curso entero, o nada si no hay ticket. */
  private guardarTicket(): void {
    const s = this.suc();
    if (!s || this.ticketLeidoEn() !== s) return;
    const t: TicketEnCurso<Pago, ClienteCaja, { forma: FormaDePago; importe: number }> = {
      v: 1, sucursal: s, ticket_id: this.ticketId, numero: this.numero, folio: this.folio(), lineas: this.lineas(),
      pagos: this.pagos(), cliente: this.cliente(), estado: this.estado(), ref_pendiente: this.refPendiente(),
      token_factura: this.tokenFactura(), impresiones: this.impresionesActual, guardado_at: new Date().toISOString(),
      ...(this.deEspera() ? { de_espera: true } : {}),
    };
    try {
      if (hayQueGuardar(t)) { this.ticketGuardado = JSON.stringify(t); localStorage.setItem(claveTicketEnCurso(s), this.ticketGuardado); }
      else if (this.ticketGuardado !== null) { this.ticketGuardado = null; localStorage.removeItem(claveTicketEnCurso(s)); }
    } catch {
      if (this.avisoSinGuardar) return;
      this.avisoSinGuardar = true;
      this.avisar('aviso', 'Este equipo no deja guardar el ticket en curso: si recargas la página, se pierde. Avisa a Sistemas.');
    }
  }

  /** Ya con el libro leído: lo que el libro asentó de ese ticket manda sobre lo guardado (cobrado no se cobra otra vez). */
  private async revisarTicketRecuperado(): Promise<void> {
    const id = this.ticketRecuperado;
    if (!id || id !== this.ticketId || !this.libroActivo()) return;
    if (this.estado() === 'cobrado') return;
    const ev = await this.libro.eventosDelTurno().catch(() => null);
    if (id !== this.ticketId) return;
    const r = decidirRecuperacion({ ticket_id: id, folio: this.folio(), lineas: this.lineas(), pagos: this.pagos(), estado: this.estado() }, ev);
    if (r.accion !== 'retomar') { this.siguienteCliente(); return this.avisar(r.accion === 'cobrado' ? 'ok' : 'aviso', r.aviso); }
    if (this.lineas().length || this.pagos().length) this.avisar('aviso', r.aviso);
  }

  /**
   * [PDV.MOS] Al volver a esta pestaña: si la caja se usó en otra, el ticket y el turno quedaron distintos en el equipo. Se
   * toma lo del equipo; si el ticket de aquí ya no está, se cobró o se canceló allá y se empieza el siguiente.
   */
  private sincronizarConOtraPestana(): void {
    const s = this.suc();
    if (!s || this.ticketLeidoEn() !== s || this.avisoSinGuardar || this.ocupado() || this.cerrando) return;
    let raw: string | null;
    try { raw = localStorage.getItem(claveTicketEnCurso(s)); } catch { return; }
    this.leerEspera(s);
    if (raw !== this.ticketGuardado && this.estado() !== 'cobrado') {
      const habia = this.renglones().length > 0 || this.pagos().length > 0, folio = this.folio();
      this.auth.set(null); this.sumandoPeso.set(false);
      this.ticketGuardado = raw;
      if (habia) { this.siguienteCliente(); this.avisar('aviso', 'El ticket ' + folio + ' cambió en otra pestaña de la caja: aquí queda como lo dejaste allá.'); }
      this.recuperarTicket(s);
    }
    if (this.libroActivo()) {
      // Allá pudieron cobrarse varios: el folio sigue al último del libro.
      void this.libro.siguienteFolio().catch(() => null).then((n) => { if (n) this.numeroTope = Math.max(this.numeroTope, n - 1); if (n && n > this.numero && !this.renglones().length) { this.numero = n; this.folio.set(this.folioDe(n)); } });
    }
  }

  private async recuperarTurno(): Promise<void> {
    // El folio sigue al último que esta caja anotó: al abrirla ya no vuelve a P-000001 (medido en prod el 2026-12-21:
    // P-000001 trece veces en el mismo equipo). Sólo si no hay un ticket empezado: sus actos ya llevan su folio.
    const n = await this.libro.siguienteFolio().catch(() => null);
    if (n !== null) this.numeroTope = Math.max(this.numeroTope, n - 1);
    void this.depurarEspera();
    if (n !== null && n > this.numero && !this.lineas().length) { this.numero = n; this.folio.set(this.folioDe(n)); }
    let t: TurnoDelLibro | null;
    try {
      t = await this.libro.turnoAbierto();
    } catch {
      return this.avisar('error', 'No pude leer el turno guardado en este equipo. Avisa a Sistemas antes de abrir otro.');
    }
    if (!t) {
      // Sin turno en el libro: se abre contando (si los precios siguen bajando, lo abre `prepararSucursal` al terminar).
      this.turno.set(null);
      this.efectivoVendido.set(0);
      if (!this.cargando()) this.abrirApertura();
      return;
    }
    this.turno.set({
      desde: horaDelActo(t.abierto_at), cajera: t.cajera, fondo: t.fondo,
      retiros: t.retiros.map((r) => ({ folio: r.folio, monto: r.monto, hora: horaDelActo(r.at) })),
      limite: t.limite,
    });
    this.efectivoVendido.set(r2(t.efectivo_cobrado - t.efectivo_devuelto));
    const c = this.conteo();
    if (c?.tipo === 'apertura') { this.conteo.set(null); this.limpiar(); }
    this.avisar('ok', 'Turno de ' + t.cajera + ' abierto desde ' + horaDelActo(t.abierto_at) + (t.cajera === this.yo ? ': sigue vendiendo.' : '.'));
  }

  private teclaConteo(e: KeyboardEvent, k: string, v: string): void {
    const c = this.conteo()!;
    if (k === 'Escape') {
      e.preventDefault();
      this.limpiar();
      if (c.tipo === 'apertura') this.conteo.set({ tipo: 'apertura', i: 0, vals: [], pin: false });
      else this.conteo.set(null);
      return;
    }
    if (k === 'ArrowUp' || k === 'ArrowDown') { e.preventDefault(); this.irADenominacion(moverConteo(c.i, this.denomsMx.length, k === 'ArrowUp' ? -1 : 1), v); return; }
    const pideQuien = c.i >= this.denomsMx.length;
    if (k !== 'Enter') { if (k.length === 1 && !(pideQuien ? /[\da-z]/i : /\d/).test(k) && !e.ctrlKey) e.preventDefault(); return; }
    e.preventDefault();
    if (c.i < this.denomsMx.length) {
      const n = v === '' ? 0 : Number(v);
      if (!Number.isInteger(n) || n < 0) return this.avisar('error', 'Teclea cuántas piezas (número entero).');
      if (n > PIEZAS_MAXIMAS) { this.limpiar(); return this.avisar('error', v + ' piezas de ' + this.denomsMx[c.i].label + ' no puede ser: parece un código. Teclea cuántas hay. Para ver un precio: F6.'); }
      const vals = [...c.vals]; vals[c.i] = n;
      this.conteo.set({ ...c, i: siguienteSinContar(vals, c.i, this.denomsMx.length), vals });
      this.limpiar();
      return;
    }
    const falta = siguienteSinContar(c.vals, -1, this.denomsMx.length);
    if (falta < this.denomsMx.length) {
      this.conteo.set({ ...c, i: falta });
      this.limpiar();
      return this.avisar('aviso', 'Falta contar ' + (this.denomsMx[falta].familia === 'moneda' ? 'las monedas de ' : 'los billetes de ') + this.denomsMx[falta].label + '.');
    }
    void this.confirmarConteo(c, v);
  }

  /** `[PDV.CLI]` Clic en una denominación del conteo: se vuelve a ella para corregirla. */
  elegirDenominacion(j: number, e: MouseEvent): void { e.preventDefault(); if (this.conteo()) this.irADenominacion(j, this.texto().trim()); this.enfocar(); }

  /**
   * `[PDV.CLI]` Va a la denominación `j` del conteo con su número ya puesto. Lo tecleado en la actual se guarda si es un
   * número entero; al avanzar sin teclear, la actual cuenta 0, como con Enter vacío. Al subir sin teclear, se queda sin
   * contar, y Enter en el paso de confirmar lleva primero a la que falte.
   */
  private irADenominacion(j: number, v: string): void {
    const c = this.conteo();
    if (!c) return;
    const vals = [...c.vals];
    if (c.i < this.denomsMx.length) {
      const n = v === '' ? (j > c.i && vals[c.i] === undefined ? 0 : undefined) : Number(v);
      if (n !== undefined && Number.isInteger(n) && n >= 0 && n <= PIEZAS_MAXIMAS) vals[c.i] = n;
    }
    this.conteo.set({ ...c, i: j, vals });
    this.limpiar();
    const previo = j < this.denomsMx.length ? vals[j] : undefined;
    if (previo !== undefined) { this.texto.set(String(previo)); if (this.cmd) this.cmd.nativeElement.value = String(previo); }
  }

  private async confirmarConteo(c: Conteo, v: string): Promise<void> {
    const total = this.sumaConteo();
    const piezas: Record<string, number> = {};
    this.denomsMx.forEach((d, i) => { piezas[d.key] = c.vals[i] ?? 0; });
    if (c.tipo === 'apertura') {
      if (!(total > 0)) return this.avisar('error', 'El fondo no puede ser cero: vuelve a contar (Esc).');
      if (v.length < 4 && !this.selloListo) return this.avisar('error', 'Quien autoriza confirma el fondo: pasa el QR de su teléfono, o teclea su PIN de respaldo.');
      const aut = await this.autorizar('apertura');
      if (!aut.ok) return;
      const limite = this.limiteParaAbrir();
      if (!(await this.anotar(conAutorizacion(actoTurnoAbierto(this.yo, piezas, limite), aut.sello)))) return;
      this.turno.set({ desde: new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false }), cajera: this.yo, fondo: total, retiros: [], limite });
      this.conteo.set(null);
      this.limpiar();
      this.abrirGaveta('apertura_turno');
      // [PDV.AUT.5] Al abrir el turno, la copia completa: la red de seguridad de la puesta al día por ticket.
      void this.actualizarPrecios(true);
      return this.avisar('ok', 'Turno abierto con ' + pesos(total) + ' de fondo. Escanea el primer producto.');
    }
    if (c.tipo === 'corte') return this.entregarCorte(piezas, total, v);
    if (!(total > 0)) return this.avisar('error', 'El retiro está en cero: cuenta lo que vas a retirar (Esc para no retirar).');
    if (v.length < 4) return this.avisar('error', 'Quien recibe el dinero pasa el QR de su teléfono, o teclea su PIN de respaldo.');
    // [PDV.SEG] S19 — No se retira más de lo que debe haber en la gaveta. A ciegas: no se dice cuánto hay, y se vuelve
    // al conteo con lo tecleado para corregirlo.
    const hay = await this.efectivoEnGaveta();
    if (hay === undefined) return this.avisar('error', 'No pude leer el turno guardado en este equipo: no se registró el retiro. Reintenta; si sigue, avisa a Sistemas.');
    if (!retiroCabe(total, hay)) {
      this.irADenominacion(0, '');
      return this.avisar('error', 'Ese retiro es mayor que el efectivo que debe haber en la gaveta. Cuenta otra vez lo que vas a retirar (Esc para no retirar).');
    }
    const t = this.turno()!;
    const folio = 'R-' + String(t.retiros.length + 1).padStart(4, '0');
    const aut = await this.autorizar('retiro');
    if (!aut.ok) return;
    if (!(await this.anotar(conAutorizacion(actoRetiro(this.yo, folio, piezas), aut.sello)))) return;
    this.turno.set({ ...t, retiros: [...t.retiros, { folio, monto: total, hora: new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false }) }] });
    this.conteo.set(null);
    this.limpiar();
    this.avisar('ok', 'Retiro ' + folio + ' por ' + pesos(total) + ' registrado: entra al corte del turno.');
  }

  /** El efectivo que debe haber en la gaveta, del LIBRO (como el corte); sin libro en esta sucursal, el de la pantalla. */
  private async efectivoEnGaveta(): Promise<number | undefined> {
    if (!this.libroActivo()) return this.gaveta();
    this.ocupado.set(true);
    try {
      const t = await this.libro.turnoAbierto();
      return t ? esperadoEnGaveta(t) : undefined;
    } catch {
      return undefined;
    } finally {
      this.ocupado.set(false);
    }
  }

  /**
   * [PDV.AUT] AUT.2 — Lo esperado sale del LIBRO (fondo + efectivo cobrado − retiros), no de lo que la pantalla trae en
   * memoria: una sola fuente.
   * El corte cierra el turno por sí solo; `turno_cerrado` va después, y si no alcanza a guardarse el turno ya quedó cerrado.
   */
  private async entregarCorte(piezas: Record<string, number>, total: number, v: string): Promise<void> {
    if (!(total > 0)) return this.avisar('error', 'El conteo está en cero: cuenta otra vez (Esc para no cortar).');
    if (v.length < 4 && !this.selloListo) return this.avisar('error', 'Quien autoriza confirma el corte: pasa el QR de su teléfono, o teclea su PIN de respaldo.');
    if (this.libroActivo()) {
      let t: TurnoDelLibro | null;
      try {
        t = await this.libro.turnoAbierto();
      } catch {
        return this.avisar('error', 'No pude leer el turno guardado en este equipo: no se guardó el corte. Avisa a Sistemas.');
      }
      if (!t) return this.avisar('error', 'Este equipo no tiene un turno abierto en su libro: no se guardó el corte. Avisa a Sistemas.');
      const aut = await this.autorizar('corte');
      if (!aut.ok) return;
      if (!(await this.anotar(conAutorizacion(actoCorte(this.yo, piezas, { seq: t.seq, cajera: t.cajera, esperado: esperadoEnGaveta(t) }), aut.sello)))) return;
      await this.anotar(actoTurnoCerrado(this.yo, 'corte entregado'));
    }
    this.turno.set(null);
    this.efectivoVendido.set(0);
    this.conteo.set(null);
    this.limpiar();
    this.avisar('ok', 'Corte entregado: contaste ' + pesos(total) + '. La diferencia la ve tu encargada. Para vender otra vez, abre turno.');
    this.abrirApertura();
  }

  // ── [PDV.R1b] Libro de la caja ──
  /**
   * Guarda el acto en el libro de la caja. Devuelve false (y lo dice) si no se pudo: la pantalla no confirma nada que
   * no quedó guardado. [PDV.SIM] Sin registro en esta sucursal no hay libro, así que tampoco hay acto: la caja no vende (`bloqueo`).
   */
  private async anotar(acto: Acto): Promise<boolean> {
    if (!this.libroActivo()) return false;
    this.ocupado.set(true);
    try {
      await this.libro.anotar(acto);
      return true;
    } catch {
      this.avisar('error', 'No se guardó en la caja. Reintenta; si sigue, avisa a Sistemas.');
      return false;
    } finally {
      this.ocupado.set(false);
    }
  }

  async registrarCaja(): Promise<void> {
    const s = this.suc();
    if (!s || this.registrando()) return;
    this.registrando.set(true);
    try {
      const id = await this.libro.registrarEn(s);
      this.avisar('ok', (id.label ?? 'La caja') + ' registrada en ' + warehouseName(s) + '.');
    } catch (e) {
      this.avisar('error', 'No se registró la caja. ' + motivoHttp(e as ErrorHttpLike, 'registrar la caja'));
    } finally {
      this.registrando.set(false);
      this.enfocar();
    }
  }

  // ── Ayudas ──
  precio(l: LineaCaja): number { return precioRenglon(l).precio; }
  importe(l: LineaCaja): number { return importeRenglon(l); }
  tasaTexto(l: LineaCaja): string { return l.ivaPct ? 'IVA ' + l.ivaPct + ' %' : l.iepsPct ? 'IEPS ' + l.iepsPct + ' %' : 'Tasa 0 %'; }
  tasaProducto(p: ProductoPrecio): string { return p.iva_pct ? 'IVA ' + p.iva_pct + ' % incluido' : p.ieps_pct ? 'IEPS ' + p.ieps_pct + ' % incluido' : 'Tasa 0 %'; }
  empujon(l: LineaCaja): string {
    if (l.quitado || l.granel) return '';
    const s = precioRenglon(l).siguiente;
    return s ? 'Lleva ' + (s.desde - cantidadParaPrecio(l)) + ' más y queda en ' + pesos(s.precio) + ' c/u' : '';
  }
  claseAviso(t: Aviso['tipo']): string { return t === 'error' ? 'cj-error' : t === 'aviso' ? 'cj-warn' : 'cj-ok'; }
  private folioDe(n: number): string { return 'P-' + String(n).padStart(6, '0'); }
  /** [PDV.SEG] R5 — Manda abrir la gaveta y, si la orden no llegó a la impresora, lo dice: antes la cajera esperaba sin saber. */
  private abrirGaveta(motivo: OrdenGaveta['motivo']): void {
    void this.cajon.abrir(motivo).then((err) => { if (err) this.avisar('error', 'No se abrió la gaveta. ' + err); });
  }

  /**
   * [PDV.SEG] R9 — La gaveta lleva 30 s «abierta» y la cajera dice que está cerrada: el sensor falla (corto o cable). La caja
   * sigue sin sensor y lo anota (G3, causa «declarado»), para que no quede bloqueado el cobro y la encargada lo vea.
   */
  gavetaYaCerrada(): void {
    this.cajon.declararCerrada();
    this.avisar('aviso', 'La caja sigue sin sensor de gaveta; quedó anotado. Avisa a Sistemas para revisar su cable.');
  }

  private avisar(tipo: Aviso['tipo'], texto: string, escaneo = false): void { this.aviso.set({ tipo, texto, escaneo }); if (tipo === 'error') this.tono(180, 260, 'square'); }
  /** El aviso de un escaneo: el siguiente producto que entra al ticket lo quita (`avisoTrasEntrar`). */
  private avisarEscaneo(tipo: Aviso['tipo'], texto: string): void { this.avisar(tipo, texto, true); }
  private limpiar(): void { this.texto.set(''); this.teclas = []; if (this.cmd) this.cmd.nativeElement.value = ''; }
  private enfocar(): void { setTimeout(() => this.cmd?.nativeElement.focus(), 0); }
  reenfocar(): void { this.enfocar(); }

  private audio?: AudioContext;
  private tono(f: number, ms: number, forma: OscillatorType = 'sine'): void {
    try {
      this.audio ??= new AudioContext();
      const o = this.audio.createOscillator(), g = this.audio.createGain();
      o.type = forma; o.frequency.value = f; g.gain.value = 0.07;
      o.connect(g); g.connect(this.audio.destination);
      o.start(); o.stop(this.audio.currentTime + ms / 1000);
    } catch { /* sin audio: la confirmación visual basta */ }
  }
}
