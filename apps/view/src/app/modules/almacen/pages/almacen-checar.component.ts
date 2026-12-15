import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SelectModule } from 'primeng/select';
import { Router, RouterLink } from '@angular/router';
import { PermissionsService } from '../../../core/services/permissions.service';
import { destinoDeSalida, puedeAbrirTablero, urlPrevia } from '../salida-de-foco';
import { ButtonModule } from 'primeng/button';
import { MOTIVOS_CAJA, errorDeMotivo } from '@megadulces/contracts';
import type {
  ChecadoCajaP,
  ChecadoCambio,
  ChecadoEscaneoResultado,
  ChecadoEtiquetaCJ,
  ChecadoEtiquetaP,
  ChecadoPedido,
  ChecadoRenglon,
  ChecadoTerminarResponse,
  ConsolaSurtidoAlmacen,
} from '@megadulces/contracts';
import { PickingService } from '../../reparto/picking.service';
import { AuthService } from '../../../core/services/auth.service';
import { type Etiqueta, etiquetaDeCaja, etiquetaDeCajaP, imprimirEtiquetas } from '../checado-etiquetas';
import { type EtiquetaBulto, bultoDeCajaP, bultoDeCerrada, imprimirEtiquetasBulto } from '../etiqueta-bulto';
import type { RolloAmarillo } from '../anden/etiqueta-ubicacion';
import { HapticService } from '../../../core/services/haptic.service';
import { MotivoChipsComponent } from '../shared/motivo-chips.component';
import type { MotivoLinea } from '../shared/motivos-preventa';
import { motivoHttp } from '../shared/http-motivo';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { tocarSenal, type Reproductor } from '../../../shared/senal-de-escaneo';
import type { TipoDeSenal } from '../../comercial/pages/conteo-senal';

/**
 * `[GP.ST.9]` El papel de las etiquetas lo elige CADA EQUIPO, porque depende del rollo que tenga puesto su
 * impresora: el rollo de 3 de siempre (GP.4, `checado-etiquetas.ts`) o el amarillo de las ubicaciones con la
 * etiqueta del bulto (GP.ST.8, `etiqueta-bulto.ts`). Sin elegir, sale la de siempre: si esto llega a un equipo
 * cuya TSC sigue con el rollo de 3, no imprime en el papel equivocado. Si el amarillo queda para todos es D-T15.
 */
type Papel = 'tres' | RolloAmarillo;
const PAPELES: readonly { v: Papel; l: string }[] = [
  { v: 'tres', l: 'Rollo de 3' },
  { v: '55x25', l: 'Amarillo 55 × 25' },
  { v: '60x29', l: 'Amarillo 60 × 29' },
];
const PREF_PAPEL = 'gp.checar.papel';

type Fase = 'cargando' | 'listo' | 'checando' | 'terminado';
type Origen = '' | 'TELEMARK' | 'SUCURSAL';
type Tono = 'ok' | 'warn' | 'bad';
/** Un escaneo esperando turno: el escáner no espera al servidor, la pantalla sí. */
interface EnCola {
  code: string;
  cantidad: number;
  /** `[GP.ST.15]` «Va suelta»: aunque el pedido sea en cajas, la lectura va a la caja P. */
  sueltas: boolean;
}

const PREF_ALMACEN = 'gp.checar.almacen';
const PREF_ORIGEN = 'gp.checar.origen';
/** El último pedido checado, para reimprimir sus etiquetas aunque se haya recargado la página. */
const PREF_ULTIMO = 'gp.checar.ultimo';
/** Medido: un pedido de ruta típico (30 renglones) metió 38 artículos en UNA caja P. */
const CAJA_P_LLENA = 20;
const NOMBRE_CERRADA: Record<string, [string, string]> = { CJA: ['caja', 'cajas'], BTO: ['bulto', 'bultos'], CUB: ['cubeta', 'cubetas'] };

/** "7 cajas y 3 bultos": las etiquetas 1/N cuentan cajas, bultos y cubetas, no sólo cajas. */
export function cerradasTexto(etiquetas: Array<{ unidad: string | null }>): string {
  if (!etiquetas.length) return '0 cajas';
  const porUnidad = new Map<string, number>();
  for (const e of etiquetas) {
    const u = String(e.unidad ?? 'CJA').toUpperCase();
    porUnidad.set(u, (porUnidad.get(u) ?? 0) + 1);
  }
  // Primero cajas, luego bultos y cubetas; otra unidad, al final.
  const orden = (u: string) => { const i = Object.keys(NOMBRE_CERRADA).indexOf(u); return i < 0 ? 99 : i; };
  const partes = [...porUnidad].sort((a, b) => orden(a[0]) - orden(b[0])).map(([u, n]) => {
    const [uno, varios] = NOMBRE_CERRADA[u] ?? [u.toLowerCase(), u.toLowerCase()];
    return `${n} ${n === 1 ? uno : varios}`;
  });
  return partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : partes[0];
}

const plural = (n: number, uno: string, varios: string): string => `${n} ${n === 1 ? uno : varios}`;
const junto = (...partes: Array<string | number | null | undefined>): string =>
  partes.filter((p) => p !== null && p !== undefined && String(p).trim() !== '').join(' ');
const TONO: Record<ChecadoEscaneoResultado, Tono> = {
  ok: 'ok', sobra: 'warn', pide_peso: 'warn', no_es_caja: 'warn', ajeno: 'bad', desconocido: 'bad', ambiguo: 'bad',
};
/** `[GP.13.3]` (UI.8) Cada aviso suena y vibra distinto: la checadora mira la mercancía, no la pantalla. */
const SENAL: Record<Tono, TipoDeSenal> = { ok: 'anotado', warn: 'pregunta', bad: 'error' };
const ORDEN_ESTADO: Record<ChecadoRenglon['estado'], number> = { sobra: 0, falta: 1, pendiente: 2, completo: 3 };

/**
 * `[GP.4]` **Checar** (`FASE_GP` §9): pantalla de foco del checador, para celular y handheld.
 *
 * "Tomar siguiente" da un pedido surtido que Facturación ya pasó a SURTIDO en Kepler y que quien
 * checa no surtió (P4, lo cuida el servidor). Luego se **rastrilla**: lo que viene en caja cerrada
 * (CJA/BTO/CUB) cuenta una caja, y desde `[GP.ST.15]` también la pieza de un renglón PEDIDO en cajas (lo
 * decide el servidor por la unidad del pedido); lo demás entra a la caja P abierta. Lo que sobra no se cuenta.
 * `[GP.ST.14]` (D-T17 a): cerrar la caja P sólo la aparta; TODAS las etiquetas salen al terminar, con una sola
 * cuenta de bultos: «1/12 … 10/12» lo cerrado y «11/12 · P1» la paquetería (cada caja P por triplicado).
 *
 * ⭐ El escáner no espera: cada lectura entra a una cola y se manda una tras otra. El campo nunca se
 * bloquea, así que dos cajas pasadas seguidas son dos escaneos, no uno.
 */
@Component({
  selector: 'app-almacen-checar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterLink, ButtonModule, SelectModule, FreshnessPillComponent, MotivoChipsComponent],
  template: `
    <div class="ck">
      <header class="ck-top">
        <!-- [GP.RF.30] Regresa a donde se llegó; antes iba a /almacen, que brinca a otra pantalla del área. -->
        <a [routerLink]="salida" class="ck-salir"><i class="pi pi-arrow-left" aria-hidden="true"></i><span>Salir</span></a>
        <h1>Checar</h1>
        @if (almacenNombre()) { <span class="ck-alm">{{ almacenNombre() }}</span> }
      </header>

      @if (!enLinea()) {
        <div class="ck-off" role="alert"><i class="pi pi-wifi" aria-hidden="true"></i><span>Sin conexión. Lo que escanees no se va a guardar hasta que vuelva la señal.</span></div>
      }

      @if (error(); as e) {
        <div class="ck-err" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i><span>{{ e }}</span>
          @if (fase() === 'listo') { <button type="button" class="ck-sec" (click)="iniciar()">Reintentar</button> }
        </div>
      }

      @switch (fase()) {
        @case ('cargando') { <p class="ck-muted" aria-busy="true">Cargando…</p> }

        @case ('listo') {
          <section class="ck-card">
            <!-- [GP.RF.11] El almacén por su NOMBRE en un p-select (antes <select> nativo con «06 · Canindo»:
                 la regla es nombrar la sucursal, nunca su número). Con uno solo, sólo el nombre. -->
            @if (almacenes().length > 1) {
              <span class="ck-l" id="ck-alm-l">Almacén donde checas</span>
              <p-select inputId="ck-alm" [options]="almacenes()" optionLabel="nombre" optionValue="id" [ngModel]="almacenId() || null"
                        (ngModelChange)="elegirAlmacen($event ?? '')" placeholder="Elige tu almacén" appendTo="body"
                        class="ck-pselect" ariaLabelledBy="ck-alm-l" />
            } @else if (almacenes().length === 1) {
              <p class="ck-l">Almacén: <b>{{ almacenes()[0].nombre }}</b></p>
            } @else if (!error()) {
              <p class="ck-warn">No tienes una sucursal asignada. Pídele a Sistemas que te asigne tu sucursal.</p>
            }
            <p class="ck-l" id="ck-orig-l">Pedidos de</p>
            <div class="ck-seg" role="radiogroup" aria-labelledby="ck-orig-l">
              @for (o of origenes; track o.v) {
                <button type="button" role="radio" class="ck-seg-b" [class.on]="origen() === o.v" [attr.aria-checked]="origen() === o.v" (click)="elegirOrigen(o.v)">{{ o.l }}</button>
              }
            </div>
            <button type="button" class="ck-go" [disabled]="!almacenId() || ocupado()" (click)="tomar()">
              <i class="pi pi-play" aria-hidden="true"></i><span>{{ ocupado() ? 'Buscando…' : 'Tomar siguiente' }}</span>
            </button>
            @if (!almacenId() && almacenes().length > 1) { <p class="ck-muted">Elige primero tu almacén.</p> }
            <!-- [GP.13.2] La carreta trae su pedido: escanearla lo abre, con las mismas reglas que «Tomar siguiente». -->
            <label class="ck-l" for="ck-carreta">O escanea la carreta</label>
            <input id="ck-carreta" class="ck-input" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false"
                   placeholder="C012" [disabled]="!almacenId() || ocupado()" [ngModel]="carreta()" (ngModelChange)="carreta.set($event)"
                   (keydown.enter)="$event.preventDefault(); tomarCarreta()" />
            @if (ultimo(); as u) {
              <button type="button" class="ck-sec ck-soltar" [disabled]="ocupado()" (click)="reimprimirUltimo()">Reimprimir etiquetas de {{ u.code }}</button>
            }
            <!-- [GP.ST.9] Se elige una vez por equipo (el rollo que tiene puesto su impresora): plegado. -->
            <details class="ck-papel">
              <summary>Papel de etiquetas: <b>{{ papelTexto() }}</b></summary>
              <div class="ck-seg" role="radiogroup" aria-label="Papel de etiquetas">
                @for (o of papeles; track o.v) {
                  <button type="button" role="radio" class="ck-seg-b" [class.on]="papel() === o.v" [attr.aria-checked]="papel() === o.v" (click)="elegirPapel(o.v)">{{ o.l }}</button>
                }
              </div>
              <p class="ck-muted">Elige el rollo que tiene puesto la impresora de este equipo.</p>
            </details>
          </section>
          @if (sinTrabajo(); as s) {
            <section class="ck-card ck-vacio" role="status">
              <h2>{{ carretaSin() ? 'La carreta ' + carretaSin() + ' no abrió un pedido' : 'No hay pedidos por checar' }}</h2>
              <p>{{ s }}</p>
              <!-- [GP.13.3] (UI.7) «No hay trabajo» con Kepler atrasado no es lo mismo: se dice. -->
              @if (keplerAtrasado(); as min) {
                <p class="ck-warn">Kepler tiene {{ min }} min sin llegar: puede haber pedidos surtidos que todavía no se ven. Vuelve a intentar en un momento.</p>
              } @else if (keplerSinMedir()) {
                <p class="ck-muted">No se pudo medir qué tan al día está Kepler.</p>
              }
              @if (keplerAl(); as k) { <app-freshness-pill measures="data" [since]="k" label="Kepler" [staleAfterSec]="900" /> }
            </section>
          }
        }

        @case ('checando') {
          <!-- [GP.CK.1] Al terminar entra solo el siguiente: lo que se acaba de terminar se dice aquí, con su reimpresión. -->
          @if (anterior(); as a) {
            <section class="ck-prev" role="status">
              <p><b>{{ a.order_code }} checado</b> · {{ difsDe(a) ? 'salió con ' + plural(difsDe(a), 'diferencia', 'diferencias') : 'todo cuadró' }}@if (bultosDe(a)) { · se mandaron a imprimir sus {{ bultosDe(a) }} etiquetas}</p>
              @if (difsDe(a)) {
                <ul class="ck-dif">
                  @for (d of a.diferencias; track $index) { <li>{{ d.producto ?? d.sku }}: pedido {{ d.pedido_texto }}, checado {{ d.checado_texto }}</li> }
                  @for (n of a.cambios_no_cuadran ?? []; track $index) { <li>{{ n.producto ?? n.sku }}: surtido {{ n.surtido_texto }} de {{ n.pedido_texto }}, no cuadra ({{ n.motivo_texto }})</li> }
                </ul>
              }
              @if (bultosDe(a)) { <button type="button" class="ck-sec" (click)="imprimirCajas()">Reimprimir etiquetas 1/{{ bultosDe(a) }}</button> }
            </section>
          }
          @if (pedido(); as p) {
            <section class="ck-head">
              <div><span class="ck-code">{{ p.order_code }}</span><span class="ck-dest">{{ p.destino || '—' }}</span></div>
              @if (cambios().length) { <span class="ck-cambios-n">Con cambios ({{ cambios().length }})</span> }
              <span class="ck-prog">{{ completos() }} de {{ plural(p.renglones.length, 'producto', 'productos') }} listos</span>
            </section>

            <!-- [GP.ST.5] Los cambios del surtido, primero: cada uno se confirma antes de poder terminar. -->
            @if (cambios().length) {
              <section class="ck-cambios" aria-labelledby="ck-cambios-t">
                <h2 id="ck-cambios-t" class="ck-cambios-t">Cambios del surtido
                  <span class="ck-cambios-s">{{ cambiosPendientes() ? 'faltan ' + cambiosPendientes() + ' por confirmar' : 'todos confirmados' }}</span>
                </h2>
                <ul class="ck-cambios-l">
                  @for (c of cambios(); track c.product_id) {
                    <li class="ck-cambio" [class.ck-cambio-hecho]="c.revision && abierto() !== c.product_id">
                      <div class="ck-item-t"><span class="ck-prod">{{ c.producto ?? c.sku }}</span><span class="ck-sku">{{ c.sku }}</span></div>
                      <p class="ck-cambio-n">Pedido <b>{{ c.pedido_texto }}</b> <i class="pi pi-arrow-right" aria-hidden="true"></i><span class="ck-sr">, </span> surtido <b>{{ c.surtido_texto }}</b></p>
                      <p class="ck-cambio-m">Motivo del surtidor: {{ c.motivo_texto }}</p>
                      @if (c.revision && abierto() !== c.product_id) {
                        <div class="ck-row ck-cambio-v">
                          <span class="ck-verdict"><i class="pi" [ngClass]="c.revision.verdict === 'cuadra' ? 'pi-check' : 'pi-times'" aria-hidden="true"></i>{{ revisionTexto(c) }}</span>
                          <button type="button" class="ck-sec" [disabled]="ocupado()" (click)="reabrirCambio(c)">Cambiar</button>
                        </div>
                      } @else {
                        <div class="ck-row ck-acciones" role="group" [attr.aria-label]="'¿Cuadra el cambio de ' + (c.producto ?? c.sku) + '?'">
                          <button type="button" class="ck-sec ck-grande" [disabled]="ocupado()" (click)="confirmarCuadra(c)"><i class="pi pi-check" aria-hidden="true"></i> Cuadra</button>
                          <button type="button" class="ck-sec ck-grande" [class.ck-on]="noCuadraDe() === c.product_id" [attr.aria-expanded]="noCuadraDe() === c.product_id" [disabled]="ocupado()" (click)="abrirNoCuadra(c)"><i class="pi pi-times" aria-hidden="true"></i> No cuadra</button>
                        </div>
                        @if (noCuadraDe() === c.product_id) {
                          <app-motivo-chips [opciones]="motivosCaja" [valor]="motivoNoCuadra()" [idBase]="'ck-nc-' + $index"
                                            [etiqueta]="'Por qué no cuadra ' + (c.producto ?? c.sku)" (cambio)="motivoNoCuadra.set($event)" />
                          <button type="button" class="ck-btn ck-nc-ok" [disabled]="ocupado() || !!errorNoCuadra()" (click)="guardarNoCuadra(c)">Guardar «No cuadra»</button>
                        }
                      }
                    </li>
                  }
                </ul>
              </section>
            }

            <form class="ck-scan" (ngSubmit)="enviar()" autocomplete="off">
              @if (pidePeso(); as pp) {
                <label class="ck-l" for="ck-peso">Peso de {{ pp.producto }} en la báscula (kg)</label>
                <div class="ck-row">
                  <input #pesoInput id="ck-peso" name="peso" type="number" step="0.001" min="0" inputmode="decimal" class="ck-input" placeholder="Ej. 2.5" [ngModel]="peso()" (ngModelChange)="peso.set($event)" (keydown.enter)="$event.preventDefault(); enviar()" />
                  <button type="submit" class="ck-btn" [disabled]="!pesoValido()">Agregar</button>
                  <button type="button" class="ck-sec" (click)="cancelarPeso()">Cancelar</button>
                </div>
              } @else {
                <label class="ck-l" for="ck-code">Escanea o escribe el código</label>
                <div class="ck-row">
                  <!-- El Enter del escáner se atiende aquí y no con el envío implícito del formulario: ése no
                       corre si "Agregar" sigue deshabilitado porque la pantalla aún no repinta la lectura. -->
                  <input #codigoInput id="ck-code" name="code" class="ck-input" [ngModel]="codigo()" (ngModelChange)="codigo.set($event)" (keydown.enter)="$event.preventDefault(); enviar()" [attr.inputmode]="teclado() ? 'text' : 'none'" enterkeyhint="send" autocapitalize="characters" />
                  <button type="submit" class="ck-btn" [disabled]="!codigo().trim()">Agregar</button>
                  <button type="button" class="ck-sec" [attr.aria-pressed]="teclado()" (click)="alternarTeclado()">{{ teclado() ? 'Ocultar teclado' : 'Teclado' }}</button>
                </div>
                <!-- Formato (2026-12-14): la instrucción de dos renglones pasó a ser el título del grupo; − 1 + es un
                     solo control; y cuando la próxima lectura va a contar más de una, el grupo se marca y lo dice. -->
                <!-- [GP.ST.15] Ya no se marca «Son cajas cerradas»: si el renglón se pidió en cajas, la pieza cuenta
                     caja (lo decide el servidor). Queda la excepción: «Va suelta». -->
                <fieldset class="ck-varias" [class.ck-armada]="cantidad() > 1 || sueltas()">
                  <legend class="ck-l"><b>¿Varias iguales?</b> Elige cuántas antes de escanear. Si el pedido es en cajas, cuentan cajas</legend>
                  <div class="ck-row">
                    <!-- Ningún control de aquí se queda con el foco: el escáner teclea donde esté el foco, y en un
                         botón la lectura se perdía y su Enter volvía a tocar el botón (prueba visual, 2026-10-10). -->
                    <div class="ck-stepper" role="group" aria-label="Cantidad">
                      <button type="button" class="ck-step" (pointerdown)="$event.preventDefault()" (click)="paso(-1)" [disabled]="cantidad() <= 1" aria-label="Una menos">−</button>
                      <span class="ck-n" aria-live="polite">{{ cantidad() }}</span>
                      <button type="button" class="ck-step" (pointerdown)="$event.preventDefault()" (click)="paso(1)" [disabled]="cantidad() >= 999" aria-label="Una más">+</button>
                    </div>
                    <!-- +5 / +10 y no un campo escribible: con el teclado abierto se tapaba media pantalla y una
                         lectura del escáner caía DENTRO de la cantidad ("20725226003894"; prueba visual 2026-10-10). -->
                    <button type="button" class="ck-step ck-step-w" (pointerdown)="$event.preventDefault()" (click)="paso(5)" [disabled]="cantidad() >= 999" aria-label="Cinco más">+5</button>
                    <button type="button" class="ck-step ck-step-w" (pointerdown)="$event.preventDefault()" (click)="paso(10)" [disabled]="cantidad() >= 999" aria-label="Diez más">+10</button>
                    <label class="ck-check" [class.ck-check-on]="sueltas()"><input type="checkbox" [ngModel]="sueltas()" (ngModelChange)="sueltas.set($event); enfocar()" name="sueltas" /> Va suelta</label>
                  </div>
                  @if (cantidad() > 1 || sueltas()) {
                    <p class="ck-armado">La próxima lectura cuenta <b>{{ cantidad() }} {{ cantidad() === 1 ? 'igual' : 'iguales' }}</b>{{ sueltas() ? ', sueltas a la caja P' : '' }}.</p>
                  }
                </fieldset>
              }
            </form>

            <div class="ck-aviso" [ngClass]="'ck-' + (aviso()?.tono ?? 'ok')" role="status" aria-live="polite">
              <!-- Se vuelve a crear en cada lectura: el destello marca que ESTA lectura entró aunque el texto se parezca. -->
              @for (k of [lecturas()]; track k) {
                @if (aviso(); as a) { <span class="ck-destello">{{ a.texto }}</span> }
              }
              @if (pendientesEnCola() > 0) { <span class="ck-cola"> · guardando {{ pendientesEnCola() }}…</span> }
            </div>

            @if (p.ultimo_escaneo; as u) {
              <div class="ck-ult">
                <span>Último: {{ ultimoTexto(u) }}</span>
                @if (u.deshacible) {
                  <button type="button" class="ck-sec" [disabled]="ocupado()" (click)="deshacer(u.id)">Deshacer</button>
                } @else {
                  <span class="ck-muted ck-fija">Ya va en una caja P cerrada</span>
                }
              </div>
            }

            @if (todoListo() && !confirmando()) {
              <section class="ck-listo" role="status">
                <p><b>Todo listo.</b> {{ cajaAbierta() ? 'Al terminar, la caja P' + cajaAbierta()?.numero + ' se cierra y se imprimen sus etiquetas.' : 'Ya puedes terminar.' }}</p>
                <!-- [GP.CK.1] Con todo cuadrado no hay nada que confirmar: un toque termina. El lugar de espera vive aquí. -->
                <label class="ck-l" for="ck-espera-ok">Dónde queda esperando la unidad (opcional)</label>
                <input id="ck-espera-ok" class="ck-input" [ngModel]="espera()" (ngModelChange)="espera.set($event)" maxlength="40" placeholder="Ej. A2" />
                <button type="button" class="ck-btn ck-grande" [disabled]="ocupado() || pendientesEnCola() > 0 || cambiosPendientes() > 0" (click)="alTerminar()">Terminar checado</button>
                @if (cambiosPendientes()) { <p class="ck-hint">Confirma {{ plural(cambiosPendientes(), 'cambio', 'cambios') }} del surtido para terminar.</p> }
              </section>
            }

            @if (cajaAbierta(); as c) {
              <section class="ck-caja">
                <div><b>Caja P{{ c.numero }} abierta</b> · {{ plural(articulos(c), 'artículo', 'artículos') }}</div>
                @if (articulos(c) >= cajaPLlena) {
                  <p class="ck-llena">Lleva {{ articulos(c) }} artículos. Si ya no caben, ciérrala aquí: lo que sigas escaneando abre la P{{ c.numero + 1 }}.</p>
                }
                <button type="button" class="ck-btn" [disabled]="ocupado() || !c.contenido.length" (click)="cerrarCaja()">Cerrar caja P{{ c.numero }}</button>
              </section>
            } @else {
              <p class="ck-hint">La paquetería que escanees abre la caja P{{ siguienteP() }}.</p>
            }

            <ul class="ck-lista" aria-label="Productos del pedido">
              @for (r of renglonesOrdenados(); track r.id) {
                <li class="ck-item" [ngClass]="'ck-e-' + r.estado">
                  <div class="ck-item-t"><span class="ck-prod">{{ r.producto ?? r.sku }}</span><span class="ck-sku">{{ r.sku }}</span></div>
                  <div class="ck-item-n">
                    <span>Pedido: <b>{{ r.pedido_texto }}</b></span>
                    <span>Llevas: <b class="ck-chk">{{ r.llevas_texto }}</b></span>
                    <span class="ck-badge">{{ estadoTexto(r) }}</span>
                  </div>
                </li>
              }
            </ul>

            @if (cajasCerradas().length) {
              <details class="ck-cerradas">
                <summary>{{ plural(cajasCerradas().length, 'caja P cerrada', 'cajas P cerradas') }} · sus etiquetas salen al terminar</summary>
                @for (c of cajasCerradas(); track c.id) {
                  <div class="ck-cerrada">
                    <p><b>P{{ c.numero }}</b>: {{ contenidoTexto(c) }}</p>
                  </div>
                }
              </details>
            }

            @if (!confirmando()) {
              <button type="button" class="ck-go ck-fin" [disabled]="ocupado() || pendientesEnCola() > 0 || cambiosPendientes() > 0" (click)="alTerminar()"><span>Terminar checado</span></button>
              @if (cambiosPendientes()) { <p class="ck-hint ck-hint-fin">Confirma {{ plural(cambiosPendientes(), 'cambio', 'cambios') }} del surtido para terminar.</p> }
              <button type="button" class="ck-sec ck-soltar" [disabled]="ocupado()" (click)="abrirSoltar()">Soltar este pedido</button>
              @if (soltando()) {
                <section #confirmSoltar class="ck-confirm" role="group" aria-label="Soltar el pedido">
                  <p>¿Soltar {{ p.order_code }}? Vuelve a la fila y otro lo checa desde cero.</p>
                  <div class="ck-row ck-acciones">
                    <button type="button" class="ck-btn ck-grande" [disabled]="ocupado()" (click)="soltar(true)">Soltar y tomar otro</button>
                    <button type="button" class="ck-sec ck-grande" [disabled]="ocupado()" (click)="soltar()">Sí, soltarlo</button>
                    <button type="button" class="ck-sec ck-grande" (click)="soltando.set(false); enfocar()">Volver</button>
                  </div>
                </section>
              }
            } @else {
              <section #confirmTerminar class="ck-confirm" role="group" aria-label="Terminar checado">
                @if (noCuadran().length) {
                  <p class="ck-warn">Si terminas así, lo que falta sale incompleto:</p>
                  <ul class="ck-dif">
                    @for (r of noCuadran(); track r.id) { <li>{{ r.producto ?? r.sku }}: {{ estadoTexto(r) }}</li> }
                  </ul>
                } @else {
                  <p class="ck-ok">Todo cuadra.</p>
                }
                <label class="ck-l" for="ck-espera">Dónde queda esperando la unidad (opcional)</label>
                <input id="ck-espera" class="ck-input" [ngModel]="espera()" (ngModelChange)="espera.set($event)" maxlength="40" placeholder="Ej. A2" />
                <div class="ck-row ck-acciones">
                  <button #siTerminar type="button" class="ck-btn ck-grande" [disabled]="ocupado() || cambiosPendientes() > 0" (click)="terminar()">Sí, terminar</button>
                  <button type="button" class="ck-sec ck-grande" [disabled]="ocupado()" (click)="confirmando.set(false); enfocar()">Volver</button>
                </div>
              </section>
            }
          }
        }

        @case ('terminado') {
          @if (fin(); as f) {
            <section class="ck-card">
              <h2>{{ f.order_code }} checado</h2>
              <p class="ck-muted">{{ f.destino || '—' }} · {{ cargaTexto(f) }}</p>
              @if (difsDe(f)) {
                <p class="ck-warn">Sale con {{ plural(difsDe(f), 'diferencia', 'diferencias') }}:</p>
                <ul class="ck-dif">
                  @for (d of f.diferencias; track $index) { <li>{{ d.producto ?? d.sku }}: pedido {{ d.pedido_texto }}, checado {{ d.checado_texto }}</li> }
                  @for (n of f.cambios_no_cuadran ?? []; track $index) { <li>{{ n.producto ?? n.sku }}: surtido {{ n.surtido_texto }} de {{ n.pedido_texto }}, no cuadra ({{ n.motivo_texto }})</li> }
                </ul>
              } @else {
                <p class="ck-ok">Todo cuadró.</p>
              }
              @if (bultosDe(f)) {
                <p class="ck-muted">Se mandaron a imprimir sus etiquetas, 1/{{ bultosDe(f) }} a {{ bultosDe(f) }}/{{ bultosDe(f) }}@if (cajasPDe(f).length) { (cada caja P por triplicado)}.</p>
                <div class="ck-row">
                  <button type="button" class="ck-sec" (click)="imprimirCajas()">Reimprimir etiquetas 1/{{ bultosDe(f) }}</button>
                </div>
              }
              @if (sinTrabajo(); as s) { <p class="ck-muted" role="status">{{ s }}</p> }
              <!-- [GP.CK.1] Con el foco: el Enter de la pistola o del teclado toma el siguiente sin buscar el botón. -->
              <button #siguienteBtn type="button" class="ck-go" [disabled]="ocupado()" (click)="tomar()"><i class="pi pi-play" aria-hidden="true"></i><span>Tomar siguiente</span></button>
            </section>
          }
        }
      }
    </div>
  `,
  styles: [`
    :host { display:block; }
    .ck { max-width:40rem; margin:0 auto; padding:var(--sp-3) var(--sp-3) var(--sp-6); }
    .ck-top { display:flex; align-items:center; gap:var(--sp-3); margin-bottom:var(--sp-3); flex-wrap:wrap; }
    .ck-prev { display:grid; gap:var(--sp-2); padding:var(--sp-3); margin-bottom:var(--sp-3); border-radius:var(--r-lg);
      background:var(--ok-soft-bg); color:var(--ok-soft-fg); font-size:var(--fs-body); }
    .ck-prev p { margin:0; }
    .ck-prev .ck-sec { justify-self:start; }
    .ck-top h1 { margin:0; font-size:var(--fs-h2); font-weight:700; }
    .ck-alm { margin-left:auto; font-size:var(--fs-sm); color:var(--text-muted); }
    .ck-salir { display:inline-flex; align-items:center; gap:.4rem; min-height:var(--tap-min); color:var(--text-muted); text-decoration:none; font-size:var(--fs-body); }
    .ck-card, .ck-head, .ck-caja, .ck-confirm { border:1px solid var(--border-color); border-radius:var(--r-lg); background:var(--card-bg); padding:var(--sp-3); margin-bottom:var(--sp-3); }
    .ck-card h2 { margin:0 0 .3rem; font-size:var(--fs-h3); }
    .ck-vacio p { margin:0; font-size:var(--fs-body); }
    .ck-head { display:flex; justify-content:space-between; align-items:center; gap:var(--sp-2); flex-wrap:wrap; }
    .ck-code { display:block; font-family:var(--font-mono); font-weight:700; font-size:var(--fs-lg); }
    .ck-dest { display:block; color:var(--text-muted); font-size:var(--fs-sm); }
    .ck-prog { font-size:var(--fs-body); font-weight:700; }
    .ck-l { display:block; font-size:var(--fs-sm); color:var(--text-muted); margin:.4rem 0 .25rem; }
    .ck-l b { color:var(--text-main); }
    .ck-hint { margin:.35rem 0 0; font-size:var(--fs-sm); color:var(--text-muted); }
    /* [GP.RF.11] el p-select: ancho completo y objetivo táctil (la clase va al host de PrimeNG). */
    .ck-pselect { width:100%; min-height:var(--tap-min); align-items:center; }
    .ck-select, .ck-input { width:100%; min-height:var(--tap-min); padding:0 .7rem; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); color:var(--text-main); font:inherit; font-size:var(--fs-lg); box-sizing:border-box; }
    .ck-select:focus-visible, .ck-input:focus-visible { outline:2px solid var(--action-ring); outline-offset:1px; }
    .ck-row { display:flex; align-items:center; gap:.5rem; flex-wrap:wrap; }
    .ck-row .ck-input { flex:1; min-width:10rem; }
    /* El grupo «varias iguales»: un recuadro tenue; se marca con el color de acción cuando la próxima lectura cuenta más de una. */
    .ck-varias { margin:var(--sp-2) 0 0; padding:.35rem var(--sp-2) var(--sp-2); border:1px solid var(--border-color); border-radius:var(--r-lg); min-width:0; }
    .ck-varias legend { padding:0 .3rem; margin:0; }
    .ck-armada { border-color:var(--action); box-shadow:inset 3px 0 0 var(--action); }
    .ck-armado { margin:.45rem 0 0; font-size:var(--fs-body); color:var(--text-main); }
    /* − 1 + es un solo control: un borde, los botones sin el suyo. */
    .ck-stepper { display:inline-flex; align-items:center; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); }
    .ck-stepper .ck-step { border:0; background:transparent; }
    .ck-check-on { border-color:var(--action); font-weight:700; }
    .ck-papel { margin-top:var(--sp-3); }
    .ck-papel summary { min-height:var(--tap-min); display:flex; align-items:center; cursor:pointer; font-size:var(--fs-sm); color:var(--text-muted); }
    .ck-papel summary b { color:var(--text-main); margin-left:.3rem; }
    .ck-papel .ck-seg { margin:.4rem 0 .25rem; }
    /* --tap-min vale 0 con mouse: el botón de un solo signo necesita su propia medida o desaparece. */
    .ck-step { display:inline-flex; align-items:center; justify-content:center; width:max(2.75rem, var(--tap-min)); height:max(2.75rem, var(--tap-min)); padding:0; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); color:var(--text-main); font-size:var(--fs-lg); line-height:1; cursor:pointer; }
    .ck-step:disabled { color:var(--text-muted); cursor:not-allowed; }
    .ck-step-w { width:auto; padding:0 .7rem; font-size:var(--fs-body); font-weight:700; }
    /* Destello de cada lectura: fondo que se aclara y vuelve. Sin movimiento si así lo pide el equipo. */
    .ck-destello { display:block; animation:ck-destello var(--dur-max, 350ms) ease-out; }
    @keyframes ck-destello { from { opacity:.35; } to { opacity:1; } }
    @media (prefers-reduced-motion: reduce) { .ck-destello { animation:none; } }
    .ck-listo { display:flex; flex-direction:column; gap:.5rem; border:1px solid var(--ok-fg); border-radius:var(--r-lg); background:var(--ok-soft-bg); color:var(--ok-soft-fg); padding:var(--sp-3); margin-bottom:var(--sp-3); }
    .ck-listo p { margin:0; font-size:var(--fs-lg); }
    /* [GP.RF.13] texto: el tono para texto (el de relleno no llega a 4.5:1). */ .ck-llena { margin:0; font-size:var(--fs-body); color:var(--warn-soft-fg); font-weight:600; }
    .ck-n { min-width:2.5rem; text-align:center; font-family:var(--font-mono); font-size:var(--fs-lg); font-weight:800; }
    .ck-check { display:inline-flex; align-items:center; gap:.4rem; min-height:max(2.75rem, var(--tap-min)); padding:0 .7rem; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); font-size:var(--fs-body); cursor:pointer; }
    .ck-check input { width:1.25rem; height:1.25rem; }
    .ck-seg { display:flex; gap:.4rem; flex-wrap:wrap; margin-bottom:var(--sp-3); }
    .ck-seg-b { min-height:var(--tap-min); padding:0 1rem; border:1px solid var(--border-color); border-radius:var(--r-pill); background:var(--card-bg); color:var(--text-main); font:inherit; cursor:pointer; }
    .ck-seg-b.on { border-color:var(--action); box-shadow:inset 0 0 0 1px var(--action); font-weight:600; }
    .ck-go { display:flex; align-items:center; justify-content:center; gap:.6rem; width:100%; min-height:4rem; border:0; border-radius:var(--r-lg); background:var(--action); color:var(--action-ink); font:inherit; font-size:var(--fs-h2); font-weight:700; cursor:pointer; margin-top:var(--sp-2); }
    .ck-go:disabled { background:var(--surface-border); color:var(--text-muted); cursor:not-allowed; }
    .ck-fin { background:var(--text-main); color:var(--card-bg); font-size:var(--fs-h3); }
    .ck-btn { min-height:var(--tap-min); padding:0 1rem; border:0; border-radius:var(--r-md); background:var(--action); color:var(--action-ink); font:inherit; font-weight:600; cursor:pointer; }
    .ck-btn:disabled { background:var(--surface-border); color:var(--text-muted); cursor:not-allowed; }
    .ck-sec { min-height:var(--tap-min); padding:0 .9rem; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); color:var(--text-main); font:inherit; font-size:var(--fs-sm); font-weight:600; cursor:pointer; }
    .ck-sec:disabled { color:var(--text-muted); cursor:not-allowed; }
    .ck-soltar { display:block; margin:var(--sp-2) auto 0; }
    .ck-acciones { margin-top:var(--sp-2); }
    .ck-grande { flex:1; min-height:max(3.25rem, var(--tap-min)); font-size:var(--fs-lg); }
    .ck-fija { font-size:var(--fs-sm); text-align:right; }
    .ck-go:focus-visible, .ck-btn:focus-visible, .ck-sec:focus-visible, .ck-step:focus-visible, .ck-seg-b:focus-visible, .ck-salir:focus-visible { outline:2px solid var(--action-ring); outline-offset:2px; }
    .ck-aviso { min-height:2.6rem; margin:var(--sp-2) 0; padding:.55rem .8rem; border-radius:var(--r-md); font-size:var(--fs-lg); font-weight:700; }
    .ck-aviso:empty { padding:0; min-height:0; }
    .ck-cola { font-size:var(--fs-sm); font-weight:600; }
    .ck-ok { background:var(--ok-soft-bg); color:var(--ok-soft-fg); }
    .ck-warn { background:var(--warn-soft-bg); color:var(--warn-soft-fg); padding:.4rem .6rem; border-radius:var(--r-md); }
    .ck-bad { background:var(--bad-soft-bg); color:var(--bad-soft-fg); }
    .ck-ult { display:flex; justify-content:space-between; align-items:center; gap:.5rem; font-size:var(--fs-body); margin-bottom:var(--sp-2); }
    .ck-caja { display:flex; flex-direction:column; gap:.5rem; border-left:3px solid var(--action); }
    .ck-lista { list-style:none; margin:var(--sp-3) 0; padding:0; display:flex; flex-direction:column; gap:.4rem; }
    .ck-item { border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); padding:.6rem .75rem; }
    .ck-item-t { display:flex; justify-content:space-between; gap:.5rem; }
    .ck-prod { font-weight:600; font-size:var(--fs-body); }
    .ck-sku { font-family:var(--font-mono); color:var(--text-muted); font-size:var(--fs-sm); }
    .ck-item-n { display:flex; gap:.4rem 1rem; align-items:center; flex-wrap:wrap; font-size:var(--fs-body); margin-top:.3rem; }
    .ck-chk { font-family:var(--font-mono); font-size:var(--fs-lg); font-weight:800; }
    .ck-badge { margin-left:auto; padding:.15rem .6rem; border-radius:var(--r-pill); font-size:var(--fs-sm); font-weight:700; background:var(--hover-bg); }
    .ck-e-completo .ck-badge { background:var(--ok-soft-bg); color:var(--ok-soft-fg); }
    .ck-e-falta .ck-badge { background:var(--warn-soft-bg); color:var(--warn-soft-fg); }
    .ck-e-sobra { border-left:3px solid var(--bad-fg); }
    .ck-e-sobra .ck-badge { background:var(--bad-soft-bg); color:var(--bad-soft-fg); }
    .ck-cerradas { margin-bottom:var(--sp-3); font-size:var(--fs-sm); }
    .ck-cerradas summary { min-height:var(--tap-min); display:flex; align-items:center; cursor:pointer; font-weight:600; }
    .ck-cerrada { display:flex; justify-content:space-between; align-items:center; gap:.5rem; }
    .ck-muted { color:var(--text-muted); }
    .ck-err, .ck-off { display:flex; align-items:center; gap:.5rem; padding:.6rem .8rem; margin-bottom:var(--sp-3); border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); font-size:var(--fs-sm); }
    .ck-err { border-left:3px solid var(--bad-fg); }
    .ck-err .pi { color:var(--bad-fg); }
    .ck-off { border-left:3px solid var(--warn-fg); }
    .ck-off .pi { color:var(--warn-fg); }
    .ck-dif { margin:0 0 var(--sp-3); padding-left:1.2rem; font-size:var(--fs-body); }
    /* [GP.ST.5] Los cambios del surtido: arriba del escáner, cada uno con su confirmación. */
    .ck-cambios-n { padding:.15rem .6rem; border:1px solid var(--border-color); border-radius:var(--r-pill); font-size:var(--fs-sm); font-weight:700; }
    .ck-cambios { border:1px solid var(--border-color); border-left:3px solid var(--warn-fg); border-radius:var(--r-lg); background:var(--card-bg); padding:var(--sp-3); margin-bottom:var(--sp-3); }
    .ck-cambios-t { margin:0; font-size:var(--fs-h3); font-weight:700; }
    .ck-cambios-s { display:block; font-size:var(--fs-sm); font-weight:400; color:var(--text-muted); }
    .ck-cambios-l { list-style:none; margin:var(--sp-2) 0 0; padding:0; display:flex; flex-direction:column; gap:var(--sp-2); }
    .ck-cambio { border-top:1px solid var(--border-color); padding-top:var(--sp-2); }
    .ck-cambio-n { margin:.3rem 0 0; font-size:var(--fs-body); }
    .ck-cambio-n b { font-family:var(--font-mono); font-size:var(--fs-lg); }
    .ck-cambio-n .pi { margin:0 .3rem; color:var(--text-muted); }
    .ck-cambio-m { margin:.2rem 0 0; font-size:var(--fs-sm); color:var(--text-muted); }
    .ck-cambio-v { justify-content:space-between; margin-top:.3rem; }
    .ck-verdict { display:inline-flex; align-items:center; gap:.35rem; font-size:var(--fs-body); font-weight:700; }
    .ck-cambio-hecho .ck-cambio-n, .ck-cambio-hecho .ck-cambio-m { color:var(--text-muted); }
    .ck-sec.ck-on { border-color:var(--action); box-shadow:inset 0 0 0 1px var(--action); }
    .ck-nc-ok { margin-top:var(--sp-2); min-height:max(2.75rem, var(--tap-min)); }
    .ck-hint-fin { text-align:center; }
    .ck-sr { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
  `],
})
export class AlmacenChecarComponent implements OnInit {
  private readonly api = inject(PickingService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  /**
   * `[GP.RF.30]` A dónde lleva «Salir», calculado al crear la pantalla (la navegación que la abre
   * trae de dónde se llegó). Si el checador no abre el Tablero y no hay pantalla anterior, va a
   * «Mi trabajo» y no a «sin acceso».
   */
  readonly salida = this.router.parseUrl(destinoDeSalida(urlPrevia(this.router), puedeAbrirTablero(inject(PermissionsService))));
  private readonly destroyRef = inject(DestroyRef);
  private readonly haptic = inject(HapticService);
  private readonly reproductor: Reproductor = { audio: null };
  /** `[GP.13.3]` (UI.8) Suena y vibra el aviso de un escaneo. */
  private senal(tono: Tono): void {
    tocarSenal(SENAL[tono], this.reproductor, (h) => {
      if (h === 'light' || h === 'medium') void this.haptic.impact(h);
      else void this.haptic.notification(h);
    });
  }
  private readonly codigoInput = viewChild<ElementRef<HTMLInputElement>>('codigoInput');
  private readonly pesoInput = viewChild<ElementRef<HTMLInputElement>>('pesoInput');
  private readonly confirmTerminar = viewChild<ElementRef<HTMLElement>>('confirmTerminar');
  private readonly siTerminar = viewChild<ElementRef<HTMLButtonElement>>('siTerminar');
  private readonly confirmSoltar = viewChild<ElementRef<HTMLElement>>('confirmSoltar');
  private readonly siguienteBtn = viewChild<ElementRef<HTMLButtonElement>>('siguienteBtn');

  readonly plural = plural;
  readonly junto = junto;
  readonly cerradasTexto = cerradasTexto;
  readonly origenes: Array<{ v: Origen; l: string }> = [
    { v: '', l: 'Todos' },
    { v: 'TELEMARK', l: 'Telemarketing' },
    { v: 'SUCURSAL', l: 'Sucursal' },
  ];

  readonly fase = signal<Fase>('cargando');
  readonly almacenes = signal<ConsolaSurtidoAlmacen[]>([]);
  readonly almacenId = signal('');
  readonly origen = signal<Origen>('');
  readonly pedido = signal<ChecadoPedido | null>(null);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<{ tono: Tono; texto: string } | null>(null);
  readonly sinTrabajo = signal<string | null>(null);
  /** `[GP.13.2]` Lo que va escaneando el campo de la carreta. */
  readonly carreta = signal('');
  /** `[GP.13.3]` (UI.7) Hasta cuándo trae el ODS los pedidos de Kepler, cuando no hubo trabajo. `undefined` = no aplica. */
  readonly keplerAl = signal<string | null | undefined>(undefined);
  readonly keplerSinMedir = computed(() => this.keplerAl() === null);
  /** Minutos sin llegar Kepler, si pasan de 15 (umbral de esta pantalla, no medido contra el feed). */
  readonly keplerAtrasado = computed(() => {
    const k = this.keplerAl();
    if (!k) return null;
    const min = Math.floor((Date.now() - Date.parse(k)) / 60000);
    return Number.isFinite(min) && min > 15 ? min : null;
  });
  /** La carreta cuyo pedido no se abrió: el aviso habla de ella, no de toda la sucursal. */
  readonly carretaSin = signal<string | null>(null);
  readonly ocupado = signal(false);
  readonly enLinea = signal(typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  readonly codigo = signal('');
  readonly cantidad = signal(1);
  /** `[GP.ST.15]` «Va suelta» para la próxima lectura. */
  readonly sueltas = signal(false);
  readonly teclado = signal(false);
  readonly pidePeso = signal<{ code: string; producto: string } | null>(null);
  /** Vacío al pedirlo: con un 0 puesto, teclear 2.5 dejaba "02.5". */
  readonly peso = signal<number | null>(null);
  readonly pesoValido = computed(() => {
    const p = this.peso();
    return p !== null && Number(p) > 0;
  });
  readonly confirmando = signal(false);
  readonly soltando = signal(false);
  readonly espera = signal('');
  readonly fin = signal<ChecadoTerminarResponse | null>(null);
  /** `[GP.CK.1]` El pedido recién terminado cuando ya entró el siguiente: se dice arriba, con su reimpresión. */
  readonly anterior = signal<ChecadoTerminarResponse | null>(null);
  readonly ultimo = signal<{ id: string; code: string } | null>(null);
  private readonly cola = signal<EnCola[]>([]);
  private enviando = false;

  readonly pendientesEnCola = computed(() => this.cola().length);
  /** Cuenta las respuestas del servidor: cada lectura vuelve a pintar (y destellar) el aviso. */
  readonly lecturas = signal(0);
  /** Artículos a partir de los cuales se sugiere cerrar la caja P (sugerencia, no tope: el tamaño real varía). */
  readonly cajaPLlena = CAJA_P_LLENA;
  readonly todoListo = computed(() => {
    const rs = this.pedido()?.renglones ?? [];
    return rs.length > 0 && rs.every((r) => r.estado === 'completo');
  });
  readonly almacenNombre = computed(() => {
    const a = this.almacenes().find((x) => x.id === this.almacenId());
    return a ? a.nombre : ''; // [GP.RF.11] por nombre, nunca el número
  });
  readonly completos = computed(() => (this.pedido()?.renglones ?? []).filter((r) => r.estado === 'completo').length);
  readonly noCuadran = computed(() => (this.pedido()?.renglones ?? []).filter((r) => r.estado !== 'completo'));
  readonly renglonesOrdenados = computed(() =>
    [...(this.pedido()?.renglones ?? [])].sort((a, b) => ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado]),
  );
  readonly cajaAbierta = computed(() => (this.pedido()?.cajas_p ?? []).find((c) => c.status === 'abierta') ?? null);
  readonly cajasCerradas = computed(() => (this.pedido()?.cajas_p ?? []).filter((c) => c.status === 'cerrada'));
  readonly siguienteP = computed(() => (this.pedido()?.cajas_p ?? []).reduce((m, c) => Math.max(m, c.numero), 0) + 1);

  readonly papeles = PAPELES;
  readonly papel = signal<Papel>('tres');
  readonly papelTexto = computed(() => PAPELES.find((p) => p.v === this.papel())?.l ?? '');

  // ── [GP.ST.5] Los cambios del surtido ────────────────────────────────────────────────────
  /** El catálogo de motivos de quien revisa lo surtido (el de la caja de preventa): no se inventa otro. */
  readonly motivosCaja = MOTIVOS_CAJA;
  /** Los arma el servidor (sólo Telemarketing); ausentes = el pedido se checa como siempre. */
  readonly cambios = computed<ChecadoCambio[]>(() => this.pedido()?.cambios ?? []);
  /** Los que el servidor trae sin revisión. Con uno, «Terminar» no se habilita (y el servidor tampoco lo deja). */
  readonly cambiosPendientes = computed(() => this.cambios().filter((c) => !c.revision).length);
  /** El cambio ya confirmado que se volvió a abrir con «Cambiar». */
  readonly abierto = signal<string | null>(null);
  /** El cambio que tiene abiertos los motivos de «No cuadra». */
  readonly noCuadraDe = signal<string | null>(null);
  readonly motivoNoCuadra = signal<MotivoLinea>({ reason: '', note: '' });
  /** El mismo validador que el servidor: sin motivo elegido no se guarda (no hay uno por omisión). */
  readonly errorNoCuadra = computed(() => {
    const m = this.motivoNoCuadra();
    return errorDeMotivo(MOTIVOS_CAJA, { reason_code: m.reason, note: m.note });
  });

  ngOnInit(): void {
    this.origen.set(this.leer(PREF_ORIGEN) as Origen);
    const papel = this.leer(PREF_PAPEL);
    // Se valida contra la lista: un valor viejo o manipulado no manda una medida inventada a la TSC.
    if (PAPELES.some((p) => p.v === papel)) this.papel.set(papel as Papel);
    try {
      const u = JSON.parse(this.leer(PREF_ULTIMO) || 'null') as { id?: string; code?: string } | null;
      if (u?.id && u.code) this.ultimo.set({ id: u.id, code: u.code });
    } catch {
      /* preferencia dañada: se ignora */
    }
    if (typeof window !== 'undefined') {
      const on = () => this.enLinea.set(true);
      const off = () => this.enLinea.set(false);
      window.addEventListener('online', on);
      window.addEventListener('offline', off);
      this.destroyRef.onDestroy(() => {
        window.removeEventListener('online', on);
        window.removeEventListener('offline', off);
      });
    }
    this.iniciar();
  }

  /** Almacenes (con la clave del checado) + el pedido que ya traía, si cerró la app a medias. */
  iniciar(): void {
    this.error.set(null);
    this.fase.set('cargando');
    this.api.checadoAlmacenes().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (ws) => {
        this.almacenes.set(ws || []);
        const guardado = this.leer(PREF_ALMACEN);
        const delUsuario = this.auth.user()?.warehouse_code;
        const def = ws.find((w) => w.id === guardado) ?? ws.find((w) => w.code === delUsuario) ?? (ws.length === 1 ? ws[0] : undefined);
        this.almacenId.set(def?.id ?? '');
        this.api.checadoMio().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
          next: (p) => {
            if (p) this.entrar(p, 'Retomaste el pedido que traías.');
            else this.fase.set('listo');
          },
          error: () => {
            this.error.set('No se pudo revisar si ya traías un pedido.');
            this.fase.set('listo');
          },
        });
      },
      error: () => {
        this.error.set('No se pudo leer la lista de almacenes.');
        this.fase.set('listo');
      },
    });
  }

  elegirAlmacen(id: string): void {
    this.almacenId.set(id);
    this.guardar(PREF_ALMACEN, id);
    this.sinTrabajo.set(null);
  }

  elegirPapel(p: Papel): void {
    this.papel.set(p);
    this.guardar(PREF_PAPEL, p);
  }

  elegirOrigen(o: Origen): void {
    this.origen.set(o);
    this.guardar(PREF_ORIGEN, o);
    this.sinTrabajo.set(null);
  }

  /**
   * `saltar`: el checado recién soltado («Soltar y tomar otro»); `antes`: lo que se dice si ya no hay otro.
   * `[GP.CK.1]` `previo`: el pedido que se acaba de terminar. Si entra otro, se dice arriba; si no, queda su tarjeta.
   */
  /** `[GP.13.2]` El escáner manda el código de la carreta y Enter: se abre el pedido que trae. */
  tomarCarreta(): void {
    const c = this.carreta().trim().toUpperCase();
    if (!c) return;
    this.carreta.set('');
    this.tomar(undefined, undefined, undefined, c);
  }

  tomar(saltar?: string, antes?: string, previo?: ChecadoTerminarResponse, carreta?: string): void {
    const alm = this.almacenId();
    if (!alm || this.ocupado()) return;
    this.ocupado.set(true);
    this.error.set(null);
    this.sinTrabajo.set(null);
    this.carretaSin.set(null);
    this.keplerAl.set(undefined);
    const pedir = carreta
      ? this.api.checadoSiguiente(alm, undefined, undefined, carreta)
      : saltar ? this.api.checadoSiguiente(alm, this.origen() || undefined, saltar) : this.api.checadoSiguiente(alm, this.origen() || undefined);
    pedir.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        if (r.estado === 'asignado') {
          this.entrar(r.pedido, r.ya_era_tuyo ? 'Retomaste el pedido que traías.' : previo ? `Ya va el siguiente: ${r.pedido.order_code}. Empieza a escanear.` : 'Empieza a escanear.');
          this.anterior.set(previo ?? null);
        } else if (previo) {
          // No hay otro: se queda la tarjeta del que se terminó, con el porqué y «Tomar siguiente» a la mano.
          this.fase.set('terminado');
          this.sinTrabajo.set(r.motivo);
        } else {
          this.fase.set('listo');
          this.carretaSin.set(r.carreta ?? null);
          this.keplerAl.set(r.kepler_al);
          this.sinTrabajo.set(antes ? `${antes} ${r.motivo}` : r.motivo);
        }
      },
      error: (e: unknown) => {
        this.ocupado.set(false);
        this.fase.set(previo ? 'terminado' : 'listo');
        this.error.set(this.mensaje(e, 'No se pudo tomar un pedido.'));
      },
    });
  }

  paso(d: number): void {
    // +5 / +10 desde el 1 inicial dan 5 y 10, no 6 y 11: "+10 +10" son 20 (con 11 se terminaba en 21 y sobraba).
    const base = d > 1 && this.cantidad() === 1 ? 0 : this.cantidad();
    this.cantidad.set(Math.min(999, Math.max(1, base + d)));
    this.enfocar();
  }

  alternarTeclado(): void {
    this.teclado.set(!this.teclado());
    this.enfocar();
  }

  /** El escáner manda el código y Enter: entra a la cola al instante y el campo queda libre. */
  enviar(): void {
    const pp = this.pidePeso();
    if (pp) {
      if (!this.pesoValido()) return;
      this.mandar({ code: pp.code, cantidad: 1, sueltas: false }, Number(this.peso()));
      return;
    }
    const code = this.codigo().trim();
    if (!code || !this.pedido()) return;
    this.cola.update((c) => [...c, { code, cantidad: this.cantidad(), sueltas: this.sueltas() }]);
    this.codigo.set('');
    this.cantidad.set(1);
    this.sueltas.set(false);
    this.siguienteDeLaCola();
    this.enfocar();
  }

  cancelarPeso(): void {
    this.pidePeso.set(null);
    this.aviso.set({ tono: 'warn', texto: 'No se agregó: falta el peso.' });
    this.siguienteDeLaCola();
    this.enfocar();
  }

  deshacer(scanId: string): void {
    const p = this.pedido();
    if (!p || this.ocupado()) return;
    this.ocupado.set(true);
    this.api.checadoDeshacer(p.id, scanId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (np) => {
        this.ocupado.set(false);
        this.pedido.set(np);
        this.aviso.set({ tono: 'warn', texto: 'Se deshizo el último escaneo.' });
        this.enfocar();
      },
      error: (e: unknown) => {
        this.ocupado.set(false);
        this.aviso.set({ tono: 'bad', texto: this.mensaje(e, 'No se pudo deshacer.') });
        this.enfocar();
      },
    });
  }

  cerrarCaja(): void {
    const p = this.pedido();
    if (!p || this.ocupado()) return;
    this.ocupado.set(true);
    this.api.checadoCerrarCaja(p.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        this.pedido.set(r.pedido);
        // [GP.ST.14] (D-T17 a) Su número «n/N» depende del total del pedido: la etiqueta sale al terminar.
        this.aviso.set({ tono: 'ok', texto: `Caja P${r.etiqueta.numero} cerrada: apártala con el pedido. Sus etiquetas salen al terminar, con las de todo el pedido.` });
        this.enfocar();
      },
      error: (e: unknown) => {
        this.ocupado.set(false);
        this.aviso.set({ tono: 'bad', texto: this.mensaje(e, 'No se pudo cerrar la caja.') });
        this.enfocar();
      },
    });
  }

  /**
   * La confirmación sale al final de la lista: se lleva la vista a ella y el foco al botón. Antes
   * el foco volvía al escáner (arriba) y la confirmación quedaba fuera de la pantalla. El aviso
   * del último escaneo se borra: ya no aplica y confundía ("ya no se deshace" junto a "Todo cuadra").
   */
  /** `[GP.CK.1]` Todo cuadra: termina en un toque. Con algo pendiente o de más, pide confirmar y enseña qué. */
  alTerminar(): void {
    // [GP.ST.5] Con un cambio del surtido sin confirmar no se termina (el botón ya no se habilita).
    if (this.cambiosPendientes() > 0) return;
    if (this.noCuadran().length) this.abrirTerminar();
    else this.terminar();
  }

  abrirTerminar(): void {
    this.confirmando.set(true);
    this.soltando.set(false);
    this.aviso.set(null);
    this.mostrar(this.confirmTerminar, this.siTerminar);
  }

  abrirSoltar(): void {
    this.soltando.set(true);
    this.aviso.set(null);
    this.mostrar(this.confirmSoltar);
  }

  private mostrar(seccion: () => ElementRef<HTMLElement> | undefined, boton?: () => ElementRef<HTMLButtonElement> | undefined): void {
    setTimeout(() => {
      seccion()?.nativeElement.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      boton?.()?.nativeElement.focus({ preventScroll: true });
    });
  }

  terminar(): void {
    const p = this.pedido();
    if (!p || this.ocupado()) return;
    this.ocupado.set(true);
    this.api.checadoTerminar(p.id, this.espera().trim() || null).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        this.fin.set(r);
        this.ultimo.set({ id: p.id, code: r.order_code });
        this.guardar(PREF_ULTIMO, JSON.stringify({ id: p.id, code: r.order_code }));
        this.pedido.set(null);
        this.confirmando.set(false);
        this.espera.set('');
        this.fase.set('terminado');
        this.anterior.set(null);
        // [GP.ST.14] Todas las etiquetas del pedido en UNA impresión: las cajas P (por triplicado) y lo cerrado.
        this.imprimirTodo(r.etiquetas_cj, this.cajasPDe(r), r.order_code, r.destino);
        // [GP.CK.1] Un toque: terminado, entra solo el siguiente (almacén, 2026-12-14). Si no hay, queda la tarjeta.
        this.tomar(undefined, undefined, r);
        if (this.fase() === 'terminado') this.mostrar(() => undefined, this.siguienteBtn);
      },
      error: (e: unknown) => {
        this.ocupado.set(false);
        this.aviso.set({ tono: 'bad', texto: this.mensaje(e, 'No se pudo terminar el checado.') });
        this.enfocar();
      },
    });
  }

  /** `[GP.CK.1]` `yOtro`: suelta y toma el siguiente en el mismo toque, sin que le vuelva a tocar el mismo pedido. */
  soltar(yOtro = false): void {
    const p = this.pedido();
    if (!p || this.ocupado()) return;
    this.ocupado.set(true);
    this.api.checadoSoltar(p.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.ocupado.set(false);
        this.soltando.set(false);
        this.anterior.set(null);
        this.pedido.set(null);
        this.cola.set([]);
        this.fase.set('listo');
        this.sinTrabajo.set(`Soltaste ${p.order_code}: volvió a la fila.`);
        if (yOtro) this.tomar(p.id, `Soltaste ${p.order_code}: volvió a la fila.`);
      },
      error: (e: unknown) => {
        this.ocupado.set(false);
        this.aviso.set({ tono: 'bad', texto: this.mensaje(e, 'No se pudo soltar el pedido.') });
      },
    });
  }

  /** Reimprime todo el último pedido (cada caja P por triplicado y las cajas 1/N), desde el servidor. */
  reimprimirUltimo(): void {
    const u = this.ultimo();
    if (!u || this.ocupado()) return;
    this.ocupado.set(true);
    this.api.checadoEtiquetas(u.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        if (!r.cajas_p.length && !r.etiquetas_cj.length) {
          this.sinTrabajo.set(`${r.order_code} no tiene etiquetas que imprimir.`);
          return;
        }
        this.imprimirTodo(r.etiquetas_cj, r.cajas_p, r.order_code, r.destino);
      },
      error: (e: unknown) => {
        this.ocupado.set(false);
        this.error.set(this.mensaje(e, 'No se pudieron leer las etiquetas.'));
      },
    });
  }

  /** Reimprime todas las etiquetas del pedido recién terminado. */
  imprimirCajas(): void {
    const f = this.fin() ?? this.anterior();
    if (f) this.imprimirTodo(f.etiquetas_cj, this.cajasPDe(f), f.order_code, f.destino);
  }

  /** `[GP.ST.14]` Cuántos bultos lleva el pedido terminado: lo cerrado más las cajas P. */
  bultosDe(f: ChecadoTerminarResponse): number {
    return f.etiquetas_cj.length + this.cajasPDe(f).length;
  }

  /** «12 en total: 10 cajas y 2 cajas P». No dice «bultos»: así se llama también una unidad (BTO). */
  cargaTexto(f: ChecadoTerminarResponse): string {
    const n = this.bultosDe(f);
    if (!n) return 'Sin etiquetas que imprimir';
    const partes: string[] = [];
    if (f.etiquetas_cj.length) partes.push(cerradasTexto(f.etiquetas_cj));
    const p = this.cajasPDe(f).length;
    if (p) partes.push(plural(p, 'caja P', 'cajas P'));
    return `${n} en total: ${partes.join(' y ')}`;
  }

  /** Las cajas P con su lugar «n/N». Un servidor anterior a GP.ST.14 sólo manda la que se cerró al terminar. */
  cajasPDe(f: ChecadoTerminarResponse): ChecadoEtiquetaP[] {
    return f.etiquetas_p ?? (f.etiqueta_p ? [f.etiqueta_p] : []);
  }

  /**
   * `[GP.ST.14]` Todas las etiquetas del pedido, en el papel de este equipo y en una sola impresión: primero cada
   * caja P por triplicado (dos en lados distintos de la caja y la tercera en la hoja del pedido; D-T18 decide si en
   * el amarillo sigue siendo así), luego lo cerrado. En el rollo de 3 cada caja P llena una fila.
   */
  private imprimirTodo(cj: readonly ChecadoEtiquetaCJ[], cajasP: readonly ChecadoEtiquetaP[], orderCode: string, destino: string | null): void {
    const listo = () => this.enfocar();
    const papel = this.papel();
    if (papel === 'tres') {
      const lista: Etiqueta[] = [];
      for (const p of cajasP) {
        const et = etiquetaDeCajaP(p);
        lista.push(et, et, et);
      }
      lista.push(...cj.map((e) => etiquetaDeCaja(e, orderCode, destino)));
      if (lista.length) imprimirEtiquetas(lista, listo);
      return;
    }
    const amarillas: EtiquetaBulto[] = [];
    for (const p of cajasP) {
      const b = bultoDeCajaP(p);
      amarillas.push(b, b, b);
    }
    amarillas.push(...cj.map((e) => bultoDeCerrada(e, orderCode, destino)));
    if (amarillas.length) this.imprimirAmarillas(amarillas, papel, listo);
  }

  /** `[GP.ST.9]` La etiqueta amarilla del bulto (GP.ST.8). El QR de la paquetería se dibuja antes: es diferido. */
  private imprimirAmarillas(es: EtiquetaBulto[], rollo: RolloAmarillo, despues?: () => void): void {
    imprimirEtiquetasBulto(es, rollo, despues).catch(() => {
      this.aviso.set({ tono: 'bad', texto: 'No se pudieron preparar las etiquetas amarillas. Cambia a «Rollo de 3» en «Papel de etiquetas» y reimprime.' });
      despues?.();
    });
  }

  // ── [GP.ST.5] Confirmar los cambios del surtido ──────────────────────────────────────────

  confirmarCuadra(c: ChecadoCambio): void {
    this.revisar(c, { verdict: 'cuadra' });
  }

  abrirNoCuadra(c: ChecadoCambio): void {
    if (this.noCuadraDe() === c.product_id) {
      this.noCuadraDe.set(null);
      return;
    }
    this.noCuadraDe.set(c.product_id);
    // Sin motivo por omisión: se elige (si ya tenía uno, se propone el suyo).
    this.motivoNoCuadra.set({ reason: c.revision?.verdict === 'no_cuadra' ? (c.revision.reason_code ?? '') : '', note: '' });
  }

  guardarNoCuadra(c: ChecadoCambio): void {
    if (this.errorNoCuadra()) return;
    const m = this.motivoNoCuadra();
    this.revisar(c, { verdict: 'no_cuadra', reason_code: m.reason, note: m.note.trim() || null });
  }

  reabrirCambio(c: ChecadoCambio): void {
    this.abierto.set(c.product_id);
    this.noCuadraDe.set(null);
  }

  revisionTexto(c: ChecadoCambio): string {
    if (!c.revision) return '';
    return c.revision.verdict === 'cuadra' ? 'Cuadra' : `No cuadra: ${c.revision.motivo_texto ?? ''}`;
  }

  /** Lo que salió distinto: lo contado que no cuadra y los cambios marcados «No cuadra». */
  difsDe(f: ChecadoTerminarResponse): number {
    return f.diferencias.length + (f.cambios_no_cuadran?.length ?? 0);
  }

  private revisar(c: ChecadoCambio, dto: { verdict: 'cuadra' | 'no_cuadra'; reason_code?: string; note?: string | null }): void {
    const p = this.pedido();
    if (!p || this.ocupado()) return;
    this.ocupado.set(true);
    this.api.checadoRevisarCambio(p.id, c.product_id, dto).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (np) => {
        this.ocupado.set(false);
        this.pedido.set(np);
        this.abierto.set(null);
        this.noCuadraDe.set(null);
        this.aviso.set({ tono: 'ok', texto: `${c.producto ?? c.sku}: ${dto.verdict === 'cuadra' ? 'cuadra' : 'no cuadra'}.` });
        this.enfocar();
      },
      error: (e: unknown) => {
        this.ocupado.set(false);
        this.aviso.set({ tono: 'bad', texto: motivoHttp(e as never, 'confirmar el cambio') });
      },
    });
  }

  // ── Textos ───────────────────────────────────────────────────────────────────────────────

  // Los textos de cantidad los arma el servidor, en la unidad pedida ("2 BOL"): así la lista, el
  // aviso de lo que sobra y las diferencias al terminar dicen lo mismo.

  estadoTexto(r: ChecadoRenglon): string {
    if (r.estado === 'completo') return 'Listo';
    if (r.estado === 'pendiente') return 'Pendiente';
    return r.diferencia_texto ?? (r.estado === 'falta' ? 'Falta' : 'Sobra');
  }

  ultimoTexto(u: NonNullable<ChecadoPedido['ultimo_escaneo']>): string {
    return junto(this.num(u.cantidad), u.unidad, '·', u.producto);
  }

  contenidoTexto(c: ChecadoCajaP): string {
    return c.contenido.map((x) => junto(x.cantidad, x.unidad, x.producto ?? x.sku)).join(', ');
  }

  articulos(c: ChecadoCajaP): number {
    return c.contenido.reduce((s, x) => s + x.cantidad, 0);
  }

  // ── Internos ─────────────────────────────────────────────────────────────────────────────

  private entrar(p: ChecadoPedido, texto: string): void {
    this.pedido.set(p);
    this.fin.set(null);
    this.cola.set([]);
    this.pidePeso.set(null);
    this.confirmando.set(false);
    this.soltando.set(false);
    this.abierto.set(null);
    this.noCuadraDe.set(null);
    this.aviso.set({ tono: 'ok', texto });
    this.fase.set('checando');
    this.enfocar();
  }

  /** Manda el siguiente escaneo de la cola si no hay uno en camino ni se está pidiendo un peso. */
  private siguienteDeLaCola(): void {
    if (this.enviando || this.pidePeso()) return;
    const [primero] = this.cola();
    if (!primero) return;
    this.mandar(primero);
  }

  private mandar(item: EnCola, pesoKg?: number): void {
    const p = this.pedido();
    if (!p) return;
    this.enviando = true;
    this.api
      .checadoEscanear(p.id, { code: item.code, cantidad: item.cantidad, sueltas: item.sueltas || undefined, peso_kg: pesoKg })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.enviando = false;
          this.pedido.set(r.pedido);
          this.aviso.set({ tono: TONO[r.resultado], texto: r.mensaje });
          this.senal(TONO[r.resultado]);
          this.lecturas.update((n) => n + 1);
          if (pesoKg === undefined) this.cola.update((c) => c.slice(1));
          if (r.resultado === 'pide_peso') {
            this.pidePeso.set({ code: item.code, producto: r.producto ?? item.code });
            this.peso.set(null);
            setTimeout(() => this.pesoInput()?.nativeElement.focus());
            return;
          }
          this.pidePeso.set(null);
          this.siguienteDeLaCola();
          this.enfocar();
        },
        error: (e: unknown) => {
          this.enviando = false;
          if (pesoKg === undefined) this.cola.update((c) => c.slice(1));
          this.aviso.set({ tono: 'bad', texto: `${item.code}: ${this.mensaje(e, 'no se registró. Vuelve a escanearlo.')}` });
          this.senal('bad');
          this.siguienteDeLaCola();
          this.enfocar();
        },
      });
  }

  enfocar(): void {
    setTimeout(() => (this.pidePeso() ? this.pesoInput() : this.codigoInput())?.nativeElement.focus());
  }

  private num(n: number): string {
    return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  }

  private mensaje(e: unknown, def: string): string {
    const m = (e as { error?: { message?: unknown } })?.error?.message;
    return typeof m === 'string' && m ? m : def;
  }

  private leer(k: string): string {
    try {
      return localStorage.getItem(k) ?? '';
    } catch {
      return '';
    }
  }

  private guardar(k: string, v: string): void {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* sin almacenamiento: se elige de nuevo la próxima vez */
    }
  }
}
