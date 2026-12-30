import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import type { BandejaDeEntregaHttp, LiquidacionParaLaCajaHttp, PrestamoHttp, ResultadoDeEntregaHttp } from '@megadulces/contracts';
import { ConteoCajonComponent } from '../../finanzas/components/conteo-cajon.component';
import { FirmaTrazoComponent } from '../../vales/components/firma-trazo.component';
import { diaMesHoraMx } from '../../../core/utils/mx-date';
import { uuidV4 } from '../../../core/utils/uuid';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { pesos } from '../caja-de-ahorro-formato';
import { cuentaPropuesta, porQueNoSeEntrega } from '../caja-de-ahorro-entregar-formato';
import {
  MOTIVO_MAXIMO, REFERENCIA_DE_CAJA_MAXIMA, centavosDePiezas, estadoDeLaCaja, faltaParaDevolver, faltaParaElCheque,
  faltaParaEntregarEnEfectivo, movimientoEnPalabras, sinEfectivo, sumaDe, veredictoDelConteo,
} from '../caja-de-ahorro-efectivo-formato';

/**
 * Lo que se escoge en un diálogo: lo que cubre un cheque o lo que regresa al banco. `folio` es como lo reconoce
 * la caja (el folio del préstamo, o la clave de la baja o del cierre); `detalle` es como se lee.
 */
interface Opcion { folio: string; nombre: string; importeMinor: string; razon: string | null; detalle: string }

/** A quién se le entrega en efectivo, como lo pinta el diálogo: un préstamo, una baja o lo de un socio en el cierre. */
interface ARecibir { titulo: string; nombre: string; employeeCode: string; importeMinor: string; nota: string }

/** `[CAH.1.7]` Cómo se lee una baja o un cierre en la caja. */
const detalleDe = (l: { tipo: 'baja' | 'cierre'; folio: string }): string => (l.tipo === 'baja' ? `Baja ${l.folio}` : `Cierre ${l.folio}`);
type Dialogo = 'cheque' | 'efectivo' | 'devolver' | 'arqueo';

/** La misma llave que «Entregar préstamos»: la cuenta de la empresa que usó la última vez quien entrega. */
const LLAVE_CUENTA = 'cah.entrega.cuenta';
/** El primer campo de cada diálogo: ahí cae el foco al abrir. */
const PRIMER_CAMPO: Record<Dialogo, string> = { cheque: 'cc-1000', efectivo: 'ce-ef-motivo', devolver: 'cc-1000', arqueo: 'cc-1000' };

/**
 * `[CAH.1.4e]` **La caja de efectivo de la caja de ahorro**, dentro de «Entregar préstamos». Es una caja
 * aparte de Caja General (Edgar, 2026-12-28): la guarda Tesorería, cada entrega y cada arqueo los
 * atestigua alguien de Servicios al Personal, y no tiene fondo fijo: el efectivo entra con un cheque de
 * la cuenta de la empresa sólo por préstamos autorizados, y lo que no se entrega regresa al banco el
 * mismo día. Cada peso de la caja es de un préstamo.
 *
 * No es una pantalla: es una sección de la bandeja de entrega, porque entregar en efectivo es entregar.
 * El efectivo es la excepción: se empieza desde la fila del préstamo («En efectivo…»), nunca es la acción
 * principal de la bandeja y el cheque no propone préstamos por su cuenta.
 *
 * ── Las cinco preguntas (skill `diseno` §0b) ─────────────────────────────────────────────────────
 *
 * 1. **Ve, en orden:** cómo está la caja en una frase (lo que le falta, en rojo, primero); la acción
 *    que sigue, si hay una; los movimientos de hoy; el último arqueo.
 * 2. **No ve:** cuánto hay adentro ni por pieza, ni lo que esperaba el último arqueo: el arqueo es a
 *    ciegas y el servidor ni siquiera lo manda. Lo entregado en efectivo va al final de la bandeja.
 * 3. **Alcance:** cada diálogo pone arriba del conteo lo que tiene que dar y si cuadra, dice qué falta
 *    antes de dejar registrar, no se cierra con lo capturado sin preguntar, y el Enter de la última
 *    pieza lleva al botón principal. Las firmas se abren con «Firmar» para que deslizar no firme.
 * 4. **Ligas:** el folio del préstamo en cada movimiento; el cheque y la ficha, con su número.
 * 5. **Le toca:** a Tesorería con `HR_CAJA_AHORRO_PRESTAMO_ENTREGAR`; el testigo necesita
 *    `HR_CAJA_AHORRO_TESTIGO`. Si nadie la tiene, la sección lo dice y no deja empezar el efectivo.
 *
 * `[CAH.1.7]` La misma caja entrega en efectivo la liquidación de una baja y lo de un socio en el cierre (Edgar,
 * 2026-12-29: a quien no cobra por banco). El cheque «para varios» también los ofrece, después de los préstamos;
 * y lo que ya tiene su efectivo adentro se lista aquí, con su «Entregar en efectivo…», porque su fila vive en
 * otra pantalla (Bajas, Cierre del ciclo), que remite a esta caja.
 *
 * Jerarquía (Q.5): primario = el estado de la caja; secundario = los movimientos de hoy; terciario = quién y a qué hora.
 * ⚠️ Deuda: el testigo del arqueo se escoge de una lista y no firma ni confirma con su contraseña.
 */
@Component({
  selector: 'app-rh-caja-de-ahorro-caja-efectivo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule, ButtonModule, CheckboxModule, DialogModule, InputTextModule, SelectModule, TextareaModule,
    ConteoCajonComponent, FirmaTrazoComponent,
  ],
  template: `
    @if (bandeja()) {
      <section class="ce-bloque" aria-labelledby="ce-h">
        <h2 id="ce-h" class="ce-h2">Caja de efectivo</h2>
        @if (caja(); as c) {
          <p [class]="'ce-estado ce-estado--' + estado().tono" role="status">
            @if (estado().tono === 'alarma') { <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> }
            @if (estado().tono === 'ok') { <i class="pi pi-check-circle" aria-hidden="true"></i> }
            <span>{{ estado().texto }}</span>
          </p>
          @if (!c.testigos.length) {
            <p class="ce-aviso" id="ce-sin-testigo">Nadie tiene todavía la llave de testigo, y sin testigo no se entrega en efectivo ni se arquea.
              Pide a Sistemas que se la dé a alguien de Servicios al Personal.</p>
          }
          <div class="ce-acciones">
            @if (siguiente(); as s) {
              <button pButton type="button" size="small" [id]="'ce-' + s" [disabled]="guardando() || !c.testigos.length && s === 'arquear'"
                      (click)="s === 'devolver' ? abrirDevolver() : abrirArqueo()">{{ s === 'devolver' ? 'Regresar al banco' : 'Arquear' }}</button>
            }
            @if (siguiente() !== 'devolver') {
              <button pButton type="button" size="small" [outlined]="true" id="ce-devolver"
                      [disabled]="guardando() || !c.conEfectivo.length" (click)="abrirDevolver()">Regresar al banco</button>
            }
            @if (siguiente() !== 'arquear') {
              <button pButton type="button" size="small" [outlined]="true" id="ce-arquear"
                      [disabled]="guardando() || !c.testigos.length" (click)="abrirArqueo()">Arquear</button>
            }
            <button pButton type="button" size="small" [text]="true" id="ce-cheque"
                    [disabled]="guardando() || !opcionesCheque().length || !c.testigos.length"
                    [attr.aria-describedby]="c.testigos.length ? null : 'ce-sin-testigo'" (click)="abrirCheque()">Cobrar cheque para varios</button>
          </div>
          @if (conSuEfectivo().length) {
            <ul class="ce-hoy" aria-label="Bajas y cierres con su efectivo en la caja">
              @for (l of conSuEfectivo(); track l.clave; let i = $index) {
                <li class="ce-liq">
                  <span class="ce-mov">{{ l.nombre }} · {{ pesos(l.importeMinor) }}
                    <span class="ce-de">{{ detalleDe(l) }} · su efectivo está en la caja{{ l.razon ? ' · ' + l.razon : '' }}</span></span>
                  <button pButton type="button" size="small" [id]="'ce-entregar-' + i"
                          [disabled]="guardando() || !c.testigos.length || !!l.razon" (click)="abrirEfectivoDe(l)">Entregar en efectivo…</button>
                </li>
              }
            </ul>
          }
          @if (c.hoy.length) {
            <ul class="ce-hoy" aria-label="Movimientos de hoy">
              @for (m of c.hoy; track m.el + m.referencia) {
                <li class="ce-mov">{{ movimientoEnPalabras(m) }}
                  <span class="ce-de">{{ diaMesHoraMx(m.el) }} · {{ m.por ?? 'Usuario que ya no existe' }}</span></li>
              }
            </ul>
          }
          @if (c.ultimoArqueo; as a) {
            <p class="ce-nota">Último arqueo: {{ diaMesHoraMx(a.el) }}, lo contó {{ a.por ?? 'un usuario que ya no existe' }}
              con {{ a.testigo ?? 'un testigo que ya no existe' }}.</p>
          }
        } @else {
          <p class="ce-aviso" role="status">No se pudo leer la caja de efectivo: vuelve a cargar la pantalla.</p>
        }
      </section>
    }

    <p-dialog [visible]="dlg() !== null" (visibleChange)="!$event && cerrar()" [modal]="true" [header]="titulo()"
              [style]="{ width: '40rem' }" [draggable]="false" [closable]="!sucio()" [closeOnEscape]="!guardando() && !sucio()"
              (onShow)="enfocar()">
      @switch (dlg()) {
        @case ('cheque') {
          <div class="ce-dlg">
            <fieldset class="ce-opciones">
              <legend>Qué entregas cubre el cheque</legend>
              @for (o of opcionesCheque(); track o.folio) {
                <div class="ce-opcion">
                  <p-checkbox [binary]="true" [inputId]="'ce-ch-' + o.folio" [disabled]="!!o.razon"
                              [ngModel]="elegidos().has(o.folio)" (ngModelChange)="alternar(o.folio)" />
                  <label [for]="'ce-ch-' + o.folio">
                    {{ o.nombre }} · {{ pesos(o.importeMinor) }}
                    <span class="ce-de">{{ o.detalle }}{{ o.razon ? ' · ' + o.razon : '' }}</span>
                  </label>
                </div>
              }
            </fieldset>
            <p [class]="'ce-veredicto' + (veredicto().ok ? ' ce-veredicto--ok' : '')" role="status">{{ veredicto().texto }}</p>
            <app-conteo-cajon sentido="entra" queSeCuenta="lo que te dieron por el cheque" [total]="0" [conMorralla]="false"
                              [piezas]="piezas()" (piezasChange)="piezas.set($event)" />
            <label for="ce-ch-cuenta">De qué cuenta de la empresa es el cheque</label>
            <p-select inputId="ce-ch-cuenta" [options]="cuentas()" optionLabel="nombre" optionValue="id" appendTo="body"
                      placeholder="Escoge la cuenta" [ngModel]="cuenta()" (ngModelChange)="cuenta.set($event)" />
            <label for="ce-ch-num">Número del cheque</label>
            <input pInputText id="ce-ch-num" type="text" inputmode="numeric" autocomplete="off" [attr.maxlength]="referenciaMaxima + 10"
                   [ngModel]="referencia()" (ngModelChange)="referencia.set($event)" />
          </div>
        }
        @case ('efectivo') {
          @if (aRecibir(); as p) {
            <div class="ce-dlg">
              <dl class="ce-cuenta">
                <div class="ce-renglon"><dt>Para</dt><dd>{{ p.nombre }} · {{ p.employeeCode }}</dd></div>
                <div class="ce-renglon ce-fuerte"><dt>Se le entrega</dt><dd>{{ pesos(p.importeMinor) }}</dd></div>
              </dl>
              <label for="ce-ef-motivo">Por qué en efectivo y no por transferencia</label>
              <textarea pTextarea id="ce-ef-motivo" rows="2" [attr.maxlength]="motivoMaximo"
                        [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"></textarea>
              <p [class]="'ce-veredicto' + (veredicto().ok ? ' ce-veredicto--ok' : '')" role="status">{{ veredicto().texto }}</p>
              <app-conteo-cajon sentido="entra" queSeCuenta="lo que entregas" [total]="0" [conMorralla]="false"
                                [piezas]="piezas()" (piezasChange)="piezas.set($event)" />
              <div class="ce-firma">
                <span class="ce-lbl">Firma de {{ p.nombre }}, que recibe</span>
                @if (firmando().quien) {
                  <app-firma-trazo [etiqueta]="'Firma de ' + p.nombre + ', que recibe'" (cambio)="firmaQuien.set($event)" />
                } @else {
                  <button pButton type="button" size="small" [outlined]="true" id="ce-firmar-quien" (click)="firmar('quien')">Firmar</button>
                }
              </div>
              <label for="ce-ef-testigo">Testigo, de Servicios al Personal</label>
              <p-select inputId="ce-ef-testigo" [options]="testigos()" optionLabel="nombre" optionValue="id" appendTo="body"
                        placeholder="Escoge al testigo" [ngModel]="testigo()" (ngModelChange)="testigo.set($event)" />
              <div class="ce-firma">
                <span class="ce-lbl">Firma del testigo</span>
                @if (firmando().testigo) {
                  <app-firma-trazo etiqueta="Firma del testigo" (cambio)="firmaTestigo.set($event)" />
                } @else {
                  <button pButton type="button" size="small" [outlined]="true" id="ce-firmar-testigo" (click)="firmar('testigo')">Firmar</button>
                }
              </div>
              <p class="ce-nota">{{ p.nota }}</p>
            </div>
          }
        }
        @case ('devolver') {
          <div class="ce-dlg">
            <fieldset class="ce-opciones">
              <legend>De qué entregas es el efectivo que regresa</legend>
              @for (o of opcionesDevolver(); track o.folio) {
                <div class="ce-opcion">
                  <p-checkbox [binary]="true" [inputId]="'ce-dv-' + o.folio" [ngModel]="elegidos().has(o.folio)" (ngModelChange)="alternar(o.folio)" />
                  <label [for]="'ce-dv-' + o.folio">{{ o.nombre }} · {{ pesos(o.importeMinor) }} <span class="ce-de">{{ o.detalle }}</span></label>
                </div>
              }
            </fieldset>
            <p [class]="'ce-veredicto' + (veredicto().ok ? ' ce-veredicto--ok' : '')" role="status">{{ veredicto().texto }}</p>
            <app-conteo-cajon sentido="entra" queSeCuenta="lo que regresa al banco" [total]="0" [conMorralla]="false"
                              [piezas]="piezas()" (piezasChange)="piezas.set($event)" />
            <label for="ce-dv-cuenta">A qué cuenta de la empresa se depositó</label>
            <p-select inputId="ce-dv-cuenta" [options]="cuentas()" optionLabel="nombre" optionValue="id" appendTo="body"
                      placeholder="Escoge la cuenta" [ngModel]="cuenta()" (ngModelChange)="cuenta.set($event)" />
            <label for="ce-dv-ficha">Número de la ficha del depósito</label>
            <input pInputText id="ce-dv-ficha" type="text" autocomplete="off" [attr.maxlength]="referenciaMaxima + 10"
                   [ngModel]="referencia()" (ngModelChange)="referencia.set($event)" />
          </div>
        }
        @case ('arqueo') {
          <div class="ce-dlg">
            <p class="ce-texto">Cuenta lo que hay en la caja, pieza por pieza, delante del testigo. Si está vacía, registra el arqueo sin piezas.</p>
            <app-conteo-cajon sentido="entra" queSeCuenta="lo que hay en la caja" [total]="0" [conMorralla]="false"
                              [piezas]="piezas()" (piezasChange)="piezas.set($event)" />
            <label for="ce-aq-testigo">Testigo, de Servicios al Personal</label>
            <p-select inputId="ce-aq-testigo" [options]="testigos()" optionLabel="nombre" optionValue="id" appendTo="body"
                      placeholder="Escoge al testigo" [ngModel]="testigo()" (ngModelChange)="testigo.set($event)" />
            <p class="ce-nota">Si no cuadra con el libro, queda abierto un hallazgo para aclararlo.</p>
          </div>
        }
      }
      @if (errorDlg(); as e) { <p class="ce-error" role="alert">{{ e }}</p> }
      <ng-template #footer>
        <div class="ce-pie">
          @if (aSalir()) {
            <span class="ce-porque ce-porque--salir" role="status">Lo que capturaste se pierde si sales.</span>
          } @else if (faltaAlPie()) {
            <span class="ce-porque" id="ce-porque">{{ faltaAlPie() }}</span>
          }
          <div class="ce-botones">
            <button pButton type="button" [text]="true" [severity]="aSalir() ? 'danger' : 'secondary'" [disabled]="guardando()"
                    (click)="cerrar()">{{ aSalir() ? 'Descartar y salir' : 'Volver' }}</button>
            <button pButton type="button" data-conteo-siguiente [disabled]="!!falta() || guardando()" [loading]="guardando()"
                    [attr.aria-describedby]="falta() ? 'ce-porque' : null" (click)="registrar()">{{ accion() }}</button>
          </div>
        </div>
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .ce-bloque { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
    .ce-h2 { margin: var(--sp-2) 0 0; font-size: var(--fs-h3); font-weight: var(--fw-medium); color: var(--fg-1); }
    .ce-estado { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0; font-size: var(--fs-md); color: var(--fg-1); }
    .ce-estado--alarma { color: var(--bad-fg); font-weight: var(--fw-medium); }
    .ce-estado--accion { font-weight: var(--fw-medium); }
    .ce-estado--ok { color: var(--fg-2); }
    .ce-aviso { margin: 0; font-size: var(--fs-sm); color: var(--bad-fg); max-width: 60rem; }
    .ce-acciones { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .ce-hoy { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-1); max-width: 44rem; }
    .ce-mov { font-size: var(--fs-sm); color: var(--fg-1); }
    .ce-liq { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--sp-2); flex-wrap: wrap; }
    .ce-de { display: block; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ce-nota { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); max-width: 60rem; }
    .ce-texto { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .ce-dlg { display: flex; flex-direction: column; gap: var(--sp-2); }
    .ce-dlg label, .ce-lbl { font-size: var(--fs-sm); color: var(--fg-2); }
    .ce-dlg input, .ce-dlg textarea, .ce-dlg p-select { width: 100%; }
    .ce-cuenta { margin: 0 0 var(--sp-2); display: flex; flex-direction: column; gap: var(--sp-1); }
    .ce-renglon { display: flex; justify-content: space-between; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--fg-2); }
    .ce-renglon dt { margin: 0; }
    .ce-renglon dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; color: var(--fg-1); }
    .ce-fuerte { font-weight: var(--fw-medium); }
    .ce-firma { display: flex; flex-direction: column; gap: var(--sp-1); align-items: flex-start; }
    .ce-firma app-firma-trazo { align-self: stretch; }
    .ce-veredicto { margin: 0; font-size: var(--fs-md); font-weight: var(--fw-medium); color: var(--fg-1); }
    .ce-veredicto--ok { color: var(--fg-2); }
    .ce-opciones { margin: 0; padding: 0; border: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .ce-opciones legend { margin-bottom: var(--sp-1); font-size: var(--fs-sm); color: var(--fg-2); }
    .ce-opcion { display: flex; gap: var(--sp-2); align-items: flex-start; }
    .ce-opcion label { color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .ce-error { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--bad-fg); }
    .ce-pie { display: flex; flex-direction: column; gap: var(--sp-2); width: 100%; }
    .ce-botones { display: flex; justify-content: flex-end; gap: var(--sp-2); flex-wrap: wrap; }
    .ce-porque { font-size: var(--fs-sm); color: var(--text-muted); text-align: right; }
    .ce-porque--salir { color: var(--bad-fg); }
  `],
})
export class RhCajaDeAhorroCajaEfectivoComponent {
  private readonly svc = inject(CajaDeAhorroService);
  private readonly doc = inject(DOCUMENT);

  /** La bandeja de entrega, como la tiene la pantalla. */
  readonly bandeja = input<BandejaDeEntregaHttp | null>(null);
  /** Lo que devolvió una acción: la pantalla la pinta y mueve el foco. */
  readonly resuelto = output<ResultadoDeEntregaHttp>();
  /** Una acción falló: la pantalla vuelve a leer, porque lo más probable es que algo cambió. */
  readonly fallo = output<void>();

  readonly caja = computed(() => this.bandeja()?.caja ?? null);
  readonly estado = computed(() => { const c = this.caja(); return c ? estadoDeLaCaja(c) : { texto: '', tono: 'ok' as const }; });
  readonly cuentas = computed(() => [...(this.bandeja()?.cuentas ?? [])]);
  readonly testigos = computed(() => [...(this.caja()?.testigos ?? [])]);
  /** ¿Se puede empezar una entrega en efectivo? Sin testigo, no: el efectivo se quedaría en la caja. */
  readonly hayTestigo = computed(() => this.testigos().length > 0);
  /** Los préstamos por entregar que todavía no tienen su efectivo: los que puede cubrir un cheque. */
  readonly paraCheque = computed(() => { const c = this.caja(); return c ? sinEfectivo(this.bandeja()?.porEntregar ?? [], c) : []; });
  /** `[CAH.1.7]` Las bajas y lo de cada socio en un cierre que la caja puede cubrir o entregar. */
  readonly liquidaciones = computed(() => this.caja()?.liquidaciones ?? []);
  /** Las que ya tienen su efectivo en la caja: se entregan desde aquí. */
  readonly conSuEfectivo = computed(() => this.liquidaciones().filter((l) => l.conEfectivo));
  /**
   * La acción de la caja que sigue, si hay una: regresar lo que sobra o arquear. Cobrar un cheque nunca
   * es lo que sigue: el efectivo es la excepción y se empieza desde la fila del préstamo.
   */
  readonly siguiente = computed<'devolver' | 'arquear' | null>(() => {
    const c = this.caja();
    const e = this.estado();   // se lee SIEMPRE: si no, no recalcula
    if (!c || e.tono === 'ok') return null;
    if (c.loQueFalta) return c.conEfectivo.length ? 'devolver' : 'arquear';
    if (c.conEfectivo.length) return null;   // lo que sigue es entregar, desde la fila
    return 'arquear';
  });

  // ── El diálogo ──
  readonly dlg = signal<Dialogo | null>(null);
  readonly prestamo = signal<PrestamoHttp | null>(null);
  /** `[CAH.1.7]` La baja o lo del cierre que se entrega en efectivo (en vez de un préstamo). */
  readonly liquidacion = signal<LiquidacionParaLaCajaHttp | null>(null);
  /** A quién se le entrega en el diálogo de efectivo. */
  readonly aRecibir = computed<ARecibir | null>(() => {
    const p = this.prestamo();
    const l = this.liquidacion();
    if (p) {
      return { titulo: p.folio, nombre: p.nombre, employeeCode: p.employeeCode, importeMinor: p.importeMinor,
        nota: 'Al registrarla, el fondo de la caja de ahorro le queda debiendo ese importe a la empresa.' };
    }
    if (!l) return null;
    return {
      titulo: l.tipo === 'baja' ? `de la baja ${l.folio}` : `del cierre ${l.folio}`,
      nombre: l.nombre, employeeCode: l.employeeCode, importeMinor: l.importeMinor,
      nota: l.tipo === 'baja'
        ? 'Al registrarla, el fondo de la caja de ahorro le queda debiendo ese importe a la empresa y se descuenta del siguiente envío.'
        : 'Sale de lo que el fondo regresó a la empresa al cierre del ciclo.',
    };
  });
  readonly elegidos = signal<ReadonlySet<string>>(new Set());
  readonly cuenta = signal<string | null>(null);
  readonly referencia = signal('');
  readonly motivo = signal('');
  readonly piezas = signal<Record<string, number>>({});
  readonly firmaQuien = signal<string | null>(null);
  readonly firmaTestigo = signal<string | null>(null);
  readonly firmando = signal({ quien: false, testigo: false });
  readonly testigo = signal<string | null>(null);
  readonly errorDlg = signal('');
  readonly guardando = signal(false);
  /** Pidió salir con algo capturado: el segundo clic descarta. */
  readonly aSalir = signal(false);
  /** La llave del acto: se genera al abrir el diálogo, así reintentar no duplica. */
  private clave = '';
  /** La cuenta que se propuso al abrir: escogerla no es capturar nada. */
  private readonly cuentaInicial = signal<string | null>(null);
  readonly referenciaMaxima = REFERENCIA_DE_CAJA_MAXIMA;
  readonly motivoMaximo = MOTIVO_MAXIMO;

  /** Los préstamos primero; después las bajas y lo del cierre que todavía no tienen su efectivo. */
  readonly opcionesCheque = computed<Opcion[]>(() => [
    ...this.paraCheque().map((p) => ({ folio: p.folio, nombre: p.nombre, importeMinor: p.importeMinor, razon: porQueNoSeEntrega(p), detalle: p.folio })),
    ...this.liquidaciones().filter((l) => !l.conEfectivo)
      .map((l) => ({ folio: l.clave, nombre: l.nombre, importeMinor: l.importeMinor, razon: l.razon, detalle: detalleDe(l) })),
  ]);
  readonly opcionesDevolver = computed<Opcion[]>(() => {
    const nombres = new Map([...(this.bandeja()?.porEntregar ?? []), ...(this.bandeja()?.vencidos ?? [])].map((p) => [p.folio, p.nombre]));
    return (this.caja()?.conEfectivo ?? []).map((c) => {
      const tipo = c.tipo ?? 'prestamo';
      const folio = tipo === 'prestamo' ? c.folio : c.folio.slice(c.folio.indexOf(':') + 1).split('|')[0];
      return {
        folio: c.folio, importeMinor: c.importeMinor, razon: null,
        nombre: c.nombre || nombres.get(c.folio) || `Préstamo ${c.folio}`,
        detalle: tipo === 'prestamo' ? c.folio : detalleDe({ tipo, folio }),
      };
    });
  });
  private readonly elegidas = computed(() => {
    const lista = this.dlg() === 'devolver' ? this.opcionesDevolver() : this.opcionesCheque();
    const s = this.elegidos();
    return lista.filter((o) => s.has(o.folio));
  });
  readonly sumaElegidos = computed(() => sumaDe(this.elegidas()));
  private readonly contado = computed(() => centavosDePiezas(this.piezas(), this.caja()?.valores ?? {}));
  /** Lo que tiene que dar el conteo, arriba de las piezas. */
  readonly veredicto = computed(() => {
    const d = this.dlg();
    const contado = this.contado();
    const debe = d === 'efectivo' ? Number(this.aRecibir()?.importeMinor ?? 0) : this.sumaElegidos();
    return veredictoDelConteo(contado, debe);
  });

  readonly faltaCheque = computed(() => {
    const c = this.caja();
    const elegidas = this.elegidas();
    const contado = this.contado();
    return c
      ? faltaParaElCheque({ caja: c, folios: elegidas.map((o) => o.folio), importes: elegidas, cuenta: this.cuenta(), referencia: this.referencia(), contado })
      : 'No se pudo leer la caja.';
  });
  readonly faltaEfectivo = computed(() => {
    const p = this.aRecibir();
    const x = { motivo: this.motivo(), contado: this.contado(), firmaDeQuienRecibe: this.firmaQuien(), testigo: this.testigo(), firmaDelTestigo: this.firmaTestigo() };
    return p ? faltaParaEntregarEnEfectivo({ ...x, importeMinor: p.importeMinor }) : 'Escoge el préstamo.';
  });
  readonly faltaDevolver = computed(() => {
    const elegidas = this.elegidas();
    return faltaParaDevolver({ folios: elegidas.map((o) => o.folio), importes: elegidas, cuenta: this.cuenta(), ficha: this.referencia(), contado: this.contado() });
  });
  readonly faltaArqueo = computed(() => (this.testigo() ? null : 'Escoge al testigo.'));
  /** Qué le falta al diálogo abierto para poder registrar. */
  readonly falta = computed(() => {
    const f = { cheque: this.faltaCheque(), efectivo: this.faltaEfectivo(), devolver: this.faltaDevolver(), arqueo: this.faltaArqueo() };
    const d = this.dlg();
    return d ? f[d] : null;
  });
  /** Lo que se dice al pie: el cuadre ya se dice arriba del conteo, no se repite. */
  readonly faltaAlPie = computed(() => {
    const x = this.falta();
    const v = this.veredicto();   // se lee SIEMPRE
    const delConteo = this.dlg() !== 'arqueo' && x !== null && (x === v.texto || x.startsWith('Cuenta '));
    return delConteo ? 'Falta que cuadre el conteo.' : x;
  });
  readonly titulo = computed(() => {
    switch (this.dlg()) {
      case 'cheque': return 'Cobrar cheque para la caja';
      case 'efectivo': return `Entregar en efectivo ${this.aRecibir()?.titulo ?? ''}`;
      case 'devolver': return 'Regresar efectivo al banco';
      case 'arqueo': return 'Arquear la caja';
      default: return '';
    }
  });
  readonly accion = computed(() =>
    ({ cheque: 'Registrar cheque', efectivo: 'Registrar entrega', devolver: 'Registrar depósito', arqueo: 'Registrar arqueo' })[this.dlg() ?? 'arqueo']);
  /** ¿Hay algo capturado que se perdería al cerrar? */
  readonly sucio = computed(() => {
    const capturado = Object.keys(this.piezas()).length > 0 || !!this.motivo().trim() || !!this.referencia().trim()
      || !!this.firmaQuien() || !!this.firmaTestigo() || !!this.testigo();
    return this.dlg() !== null && (capturado || this.cuenta() !== this.cuentaInicial());
  });

  /** Desde la fila (con su préstamo ya escogido) o desde la caja, para varios (sin escoger ninguno). */
  abrirCheque(folio?: string): void {
    this.abrir('cheque');
    if (folio) this.elegidos.set(new Set([folio]));
  }

  /** Lo abre la fila del préstamo cuyo efectivo ya está en la caja. */
  abrirEfectivo(p: PrestamoHttp): void {
    this.abrir('efectivo');
    this.prestamo.set(p);
  }

  /** `[CAH.1.7]` Lo abre la lista de bajas y cierres con su efectivo en la caja. */
  abrirEfectivoDe(l: LiquidacionParaLaCajaHttp): void {
    this.abrir('efectivo');
    this.liquidacion.set(l);
  }

  abrirDevolver(): void {
    this.abrir('devolver');
    this.elegidos.set(new Set(this.opcionesDevolver().map((o) => o.folio)));
  }

  abrirArqueo(): void {
    this.abrir('arqueo');
  }

  firmar(quien: 'quien' | 'testigo'): void {
    this.firmando.update((f) => ({ ...f, [quien]: true }));
  }

  /** Volver: si hay algo capturado, el primer clic avisa y el segundo descarta. */
  cerrar(): void {
    if (this.guardando()) return;
    if (this.sucio() && !this.aSalir()) { this.aSalir.set(true); return; }
    this.dlg.set(null);
    this.prestamo.set(null);
    this.liquidacion.set(null);
    this.aSalir.set(false);
  }

  alternar(folio: string): void {
    this.aSalir.set(false);
    this.elegidos.update((s) => { const x = new Set(s); if (x.has(folio)) x.delete(folio); else x.add(folio); return x; });
  }

  registrar(): void {
    if (this.falta() || this.guardando()) return;
    this.aSalir.set(false);
    switch (this.dlg()) {
      case 'cheque': return this.cobrar();
      case 'efectivo': return this.entregar();
      case 'devolver': return this.devolver();
      case 'arqueo': return this.arquear();
    }
  }

  cobrar(): void {
    const cuenta = this.cuenta();
    if (!cuenta || this.faltaCheque() || this.guardando()) return;
    this.guardando.set(true);   // síncrono: el doble clic no manda dos
    this.svc.cobrarCheque({ clave: this.clave, folios: this.elegidas().map((o) => o.folio), cuentaId: cuenta, referencia: this.referencia(), piezas: this.piezas() })
      .subscribe({ next: (r) => { this.recordarCuenta(cuenta); this.listo(r); }, error: (e: HttpErrorResponse) => this.mal(e, 'registrar el cheque') });
  }

  entregar(): void {
    const p = this.prestamo();
    const l = this.liquidacion();
    const testigo = this.testigo();
    const firmaQuien = this.firmaQuien();
    const firmaTestigo = this.firmaTestigo();
    if ((!p && !l) || !testigo || !firmaQuien || !firmaTestigo || this.faltaEfectivo() || this.guardando()) return;
    this.guardando.set(true);
    const x = { motivo: this.motivo().trim(), piezas: this.piezas(), firmaDeQuienRecibe: firmaQuien, testigoId: testigo, firmaDelTestigo: firmaTestigo };
    (p ? this.svc.entregarEnEfectivo(p.folio, x) : this.svc.entregarLiquidacionEnEfectivo({ clave: (l as LiquidacionParaLaCajaHttp).clave, ...x }))
      .subscribe({ next: (r) => this.listo(r), error: (e: HttpErrorResponse) => this.mal(e, 'registrar la entrega en efectivo') });
  }

  devolver(): void {
    const cuenta = this.cuenta();
    if (!cuenta || this.faltaDevolver() || this.guardando()) return;
    this.guardando.set(true);
    this.svc.devolverAlBanco({ clave: this.clave, folios: this.elegidas().map((o) => o.folio), cuentaId: cuenta, referencia: this.referencia(), piezas: this.piezas() })
      .subscribe({ next: (r) => { this.recordarCuenta(cuenta); this.listo(r); }, error: (e: HttpErrorResponse) => this.mal(e, 'registrar el depósito') });
  }

  arquear(): void {
    const testigo = this.testigo();
    if (!testigo || this.guardando()) return;
    this.guardando.set(true);
    this.svc.arquearCaja({ clave: this.clave, piezas: this.piezas(), testigoId: testigo })
      .subscribe({ next: (r) => this.listo(r), error: (e: HttpErrorResponse) => this.mal(e, 'registrar el arqueo') });
  }

  enfocar(): void {
    const d = this.dlg();
    if (d) setTimeout(() => this.doc.getElementById(PRIMER_CAMPO[d])?.focus());
  }

  private abrir(d: Dialogo): void {
    this.clave = uuidV4();
    this.prestamo.set(null);
    this.liquidacion.set(null);
    this.elegidos.set(new Set());
    this.referencia.set('');
    this.motivo.set('');
    this.piezas.set({});
    this.firmaQuien.set(null);
    this.firmaTestigo.set(null);
    this.firmando.set({ quien: false, testigo: false });
    this.testigo.set(null);
    this.errorDlg.set('');
    this.aSalir.set(false);
    const inicial = d === 'cheque' || d === 'devolver' ? cuentaPropuesta(this.cuentas(), this.ultimaCuenta()) : null;
    this.cuentaInicial.set(inicial);
    this.cuenta.set(inicial);
    this.dlg.set(d);
  }

  private listo(r: ResultadoDeEntregaHttp): void {
    this.guardando.set(false);
    this.dlg.set(null);
    this.prestamo.set(null);
    this.liquidacion.set(null);
    this.resuelto.emit(r);
  }

  private mal(e: HttpErrorResponse, que: string): void {
    this.guardando.set(false);
    this.errorDlg.set(motivoHttp(e, que));
    this.fallo.emit();
  }

  private ultimaCuenta(): string | null {
    try { return this.doc.defaultView?.localStorage.getItem(LLAVE_CUENTA) ?? null; } catch { return null; }
  }

  private recordarCuenta(id: string): void {
    try { this.doc.defaultView?.localStorage.setItem(LLAVE_CUENTA, id); } catch { /* sin almacenamiento: se escoge cada vez */ }
  }

  // Para la plantilla.
  readonly pesos = pesos;
  readonly diaMesHoraMx = diaMesHoraMx;
  readonly movimientoEnPalabras = movimientoEnPalabras;
  readonly detalleDe = detalleDe;
}
