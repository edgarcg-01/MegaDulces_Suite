import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { mesCorto, type ProductoEnCarga } from '@megadulces/contracts';
import { HapticService } from '../../../../core/services/haptic.service';
import { SucursalPipe } from '../../../../shared/pipes/sucursal.pipe';
import { tocarSenal, type Reproductor } from '../../../../shared/senal-de-escaneo';
import type { TipoDeSenal } from '../../../comercial/pages/conteo-senal';
import { CuantasIgualesComponent, pasoDeIguales } from '../../shared/cuantas-iguales.component';
import { motivoHttp, type ErrorHttpLike } from '../../shared/http-motivo';
import { esSinRed } from '../anden-offline';
import { ScanFieldComponent } from '../components/scan-field.component';
import { type AvisoDeCarga, type UltimaLectura, CargaEnCursoService } from './carga-en-curso.service';
import { MAX_IGUALES, type PorResolver, cantidad, contado, equivale, leerCantidad, llaveDe, totalDe } from './conteo-de-carga';

const SENAL: Record<AvisoDeCarga['tipo'] | 'a_mano', TipoDeSenal> = {
  sumada: 'anotado', guardada: 'reconocido', quitada: 'reconocido', rechazada: 'error', no_quitada: 'error', a_mano: 'pregunta',
};

/**
 * `[PQ.190]` Contar la carga, caja por caja y a ciegas (anexo T §10.9, DT11 y DT24).
 *
 * El lector manda el código y Enter: entra a la cola al instante y el campo queda libre para el siguiente. Cada lectura
 * contesta en grande qué fue y cuánto suma, y suena distinto si sumó o no. Nunca dice cuánto venía ni que algo sobra.
 *
 * Termina con «Terminé de contar», que destapa lo embarcado. La primera vez se confirma; con algo por resolver o sin señal
 * no se puede y se dice por qué (DT27).
 */
@Component({
  selector: 'app-anden-contar',
  standalone: true,
  imports: [ButtonModule, CuantasIgualesComponent, NgTemplateOutlet, ScanFieldComponent, SucursalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (carga.carga(); as c) {
      <div class="ac">
        <header class="ac-hd">
          <button type="button" class="ac-bt" (click)="salir.emit()">← {{ regreso() }}</button>
          <h2 class="ac-de">De {{ c.origin_name }}</h2>
          <p class="ac-sub">
            {{ c.session_ids.length }} {{ c.session_ids.length === 1 ? 'embarque' : 'embarques' }} · recibe {{ c.warehouse | sucursal }}
          </p>
        </header>

        @if (carga.cerrada()) {
          <section class="ac-card" role="alert">
            <p class="ac-gr">Esta carga ya se cerró</p>
            <p class="ac-tx">Lo que leas aquí ya no cuenta.</p>
            <button pButton type="button" (click)="salir.emit()">Volver</button>
          </section>
        } @else {
          <app-scan-field
            [valor]="codigo()" [soloLector]="true" [refocoTick]="refoco()"
            etiqueta="Código de la caja" placeholder="Escanea la caja"
            (valorChange)="codigo.set($event)" (enter)="leer()" (sinCamara)="sinCamara.set($event)" />
          @if (sinCamara(); as m) { <p class="ac-tx" role="alert">{{ m }}</p> }

          @if (carga.sinRed()) {
            <p class="ac-red" role="status"><b>Sin conexión. Sigue contando:</b> {{ carga.pendientes() }} por mandar.</p>
          }

          <section class="ac-card" [class.ac-mal]="!!rechazo()" aria-live="polite" aria-label="Última lectura">
            @if (rechazo(); as p) {
              <p class="ac-gr">{{ p.razon === 'a_mano' ? 'Falta la cantidad' : 'No se sumó' }}</p>
              <ng-container [ngTemplateOutlet]="pendiente" [ngTemplateOutletContext]="{ $implicit: p }" />
            } @else {
              @if (carga.porRecontar(); as p) {
                <p class="ac-tx"><b>Cuenta de nuevo</b> · {{ p.name || p.sku }}</p>
              }
              @if (aviso(); as a) {
                @if (a.tipo === 'quitada') {
                  <p class="ac-tx"><b>{{ a.lectura.qty === 1 ? 'Se quitó' : 'Se quitaron' }} {{ cantidad(a.lectura.qty, a.lectura.unit) }}</b> · {{ a.lectura.name || a.lectura.sku }}</p>
                } @else if (a.tipo === 'no_quitada') {
                  <p class="ac-tx"><b>No se quitó la lectura.</b> Reintenta.</p>
                }
              }
              @if (carga.ultima(); as u) {
                <h3 class="ac-ult">Última lectura</h3>
                @if (u.lectura; as l) {
                  <p class="ac-gr">+{{ cantidad(l.qty, l.unit) }} @if (equivale(l); as e) { <span class="ac-eq">= {{ e }}</span> }</p>
                  <p class="ac-nm">{{ l.name || l.sku }}</p>
                  @if (l.box; as b) { <p class="ac-tx">Caja {{ b.consecutive }} · {{ b.expiry ? 'Caduca ' + mesCorto(b.expiry) : 'Sin caducidad' }}</p> }
                } @else {
                  <p class="ac-gr">{{ u.qty }} {{ u.qty === 1 ? 'leída' : 'leídas' }}</p>
                  <p class="ac-nm">{{ u.barcode }}</p>
                }
                <p class="ac-va">{{ va() }}</p>
                <div class="ac-fila">
                  <button type="button" class="ac-bt" [disabled]="quitando()" (pointerdown)="$event.preventDefault()" (click)="deshacer(u)">Deshacer</button>
                  @if (!u.aMano && !u.lectura?.box) {
                    <button type="button" class="ac-bt" [attr.aria-expanded]="cuantas() !== null" (pointerdown)="$event.preventDefault()" (click)="alternarCuantas(u)">Varias iguales</button>
                  }
                </div>
                @if (cuantas(); as n) {
                  <div class="ac-cuantas">
                    <p class="ac-tx">¿Cuántas iguales son en total?</p>
                    <div class="ac-fila">
                      @if (escrito() !== null) {
                        <input #numero class="ac-in" type="text" inputmode="numeric" autocomplete="off" aria-label="Cuántas iguales"
                          [value]="n" (keydown.enter)="$event.preventDefault(); guardarTecleado(numero)" (input)="teclear(numero.value)" />
                      } @else {
                        <app-cuantas-iguales [cantidad]="n" [max]="max" (paso)="paso($event)" />
                        <button type="button" class="ac-bt" (click)="abrirNumero()">Escribir número</button>
                      }
                    </div>
                    @if (malo() === u.uuid) { <p class="ac-tx" role="alert">{{ textoMalo }}</p> }
                    <button pButton type="button" class="ac-go" [disabled]="porGuardar() === null" (pointerdown)="$event.preventDefault()" (click)="guardarCuantas()">{{ botonCuantas() }}</button>
                  </div>
                }
              } @else if (!aviso()) {
                <p class="ac-tx">{{ primera() ? 'Escanea la primera caja.' : 'Escanea la siguiente caja.' }}</p>
              }
            }
          </section>
        }

        @if (otros().length) {
          <section aria-labelledby="ac-pr">
            <h3 id="ac-pr" class="ac-h">Por resolver <span>{{ otros().length }}</span></h3>
            <ul class="ac-lista">
              @for (p of otros(); track p.op.uuid) {
                <li class="ac-item ac-item-pr">
                  <ng-container [ngTemplateOutlet]="pendiente" [ngTemplateOutletContext]="{ $implicit: p }" />
                </li>
              }
            </ul>
          </section>
        }

        @if (!carga.cerrada() || carga.leido()) {
          <section aria-labelledby="ac-ct">
            <h3 id="ac-ct" class="ac-h">Contado <span>{{ alDia() }}</span></h3>
            @if (!carga.leido()) {
              @if (carga.errorConteo(); as e) {
                <div class="ac-falla">
                  <p class="ac-tx" role="alert">{{ motivoConteo(e) }}</p>
                  <button type="button" class="ac-bt" (click)="carga.releer()">Reintentar</button>
                </div>
              } @else {
                <p class="ac-tx">{{ carga.sinRed() ? 'Lo contado se ve al volver la conexión.' : 'Cargando lo contado…' }}</p>
              }
            } @else {
              <ul class="ac-lista">
                @for (p of carga.productos(); track llaveDe(p)) {
                  <li class="ac-item">
                    <button type="button" class="ac-prod" [attr.aria-expanded]="abierto() === llaveDe(p)" [disabled]="carga.cerrada()" (click)="abrir(p, $event.detail > 0)">
                      <span class="ac-prod-nm">{{ p.name || p.sku }}</span>
                      <span class="ac-prod-n">{{ contado(p) }}</span>
                      <span class="ac-prod-sku">{{ p.sku }}</span>
                      @if (totalDe(p); as t) { <span class="ac-prod-t">= {{ t }}</span> }
                    </button>
                    @if (abierto() === llaveDe(p)) {
                      <div class="ac-recontar">
                        <p class="ac-tx">{{ errorRecontar() || (carga.pendientes() ? 'Espera a que se guarde lo leído.' : 'Lo contado de este producto vuelve a cero.') }}</p>
                        <div class="ac-fila">
                          <button type="button" class="ac-bt" [disabled]="carga.recontando() || carga.pendientes() > 0" (click)="recontar(p)">Contar de cero</button>
                          <button type="button" class="ac-bt" (click)="abrir(p, true)">Dejar así</button>
                        </div>
                      </div>
                    }
                  </li>
                }
              </ul>
            }
          </section>
        }

        @if (conPie()) {
          <div class="ac-pie">
            @if (errorFin(); as m) { <p class="ac-tx ac-tx-mal" role="alert">{{ m }}</p> }
            @if (noSePuede(); as m) {
              <p class="ac-tx">{{ m }}</p>
            } @else if (confirmando() && !carga.terminando()) {
              <p class="ac-tx" role="status"><b>¿Ya contaste todo lo que bajó?</b> Vas a ver lo que venía.</p>
            }
            <div class="ac-fila">
              @if (confirmando() && !carga.terminando() && !noSePuede()) {
                <button type="button" class="ac-bt ac-no" (pointerdown)="$event.preventDefault()" (click)="confirmar(false)">Seguir contando</button>
              }
              <button pButton type="button" class="ac-go ac-fin" [disabled]="!!noSePuede() || carga.terminando() || carga.recontando() || (porDestapar() && carga.pendientes() > 0)"
                (pointerdown)="$event.preventDefault()" (click)="terminar()">{{ botonFin() }}</button>
            </div>
          </div>
        }
      </div>
    }

    <ng-template #pendiente let-p>
      <p class="ac-nm">{{ p.name || p.op.barcode }}</p>
      <p class="ac-tx">{{ p.texto }}@if (p.op.de !== carga.carga()?.origin_name) { Es de la carga de {{ p.op.de }}. }</p>
      <div class="ac-fila">
        @if (p.razon === 'a_mano') {
          <label class="ac-mano">
            <input #mano class="ac-in" type="text" inputmode="decimal" autocomplete="off"
              (keydown.enter)="$event.preventDefault(); aMano(p, mano)" />
            <span>{{ unidad(p) }}</span>
          </label>
          <button pButton type="button" class="ac-si" (click)="aMano(p, mano)">Guardar</button>
        } @else if (p.razon === 'otra' && !carga.cerrada()) {
          <button type="button" class="ac-bt" (click)="reintentar(p)">Reintentar</button>
        }
        <button type="button" class="ac-bt" (click)="quitar(p)">Quitar</button>
      </div>
      @if (malo() === p.op.uuid) { <p class="ac-tx" role="alert">{{ textoMalo }}</p> }
    </ng-template>
  `,
  styles: [`
    :host { display: block; scroll-margin-top: var(--sp-4); }
    .ac { display: flex; flex-direction: column; gap: var(--sp-3); }
    .ac p { margin: 0; }
    .ac-hd { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-1); }
    .ac-de { margin: var(--sp-1) 0 0; font-size: var(--fs-h2); font-weight: var(--fw-bold); line-height: 1.2; text-wrap: balance; }
    .ac-sub { font-size: var(--fs-sm); font-weight: var(--fw-regular); color: var(--text-muted); }
    .ac-bt {
      min-height: 44px; padding: 0 var(--sp-3); cursor: pointer;
      background: var(--card-bg); color: var(--text-main); border: 1px solid var(--border-color); border-radius: var(--r-md);
      font: inherit; font-size: var(--fs-sm); font-weight: var(--fw-bold);
    }
    .ac-bt:disabled { color: var(--text-faint); cursor: not-allowed; }
    .ac-bt:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    /* Hacia adentro: el renglón no dibuja nada fuera de su caja (content-visibility). */
    .ac-prod:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    .ac-red {
      padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); font-size: var(--fs-sm); font-variant-numeric: tabular-nums;
      background: var(--warn-soft-bg); color: var(--warn-soft-fg);
    }
    .ac-card {
      display: flex; flex-direction: column; gap: var(--sp-2); min-height: 9.5rem; padding: var(--sp-3); box-sizing: border-box;
      background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-lg);
    }
    .ac-mal { border: 2px solid var(--bad-fg); }
    .ac-ult { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-medium); color: var(--text-muted); }
    .ac-va { min-height: 1.5em; font-size: var(--fs-body); line-height: 1.5; font-variant-numeric: tabular-nums; }
    .ac-gr { font-size: var(--fs-h1); font-weight: var(--fw-black); line-height: 1.1; letter-spacing: -0.01em; font-variant-numeric: tabular-nums; }
    .ac-mal .ac-gr { color: var(--bad-soft-fg); }
    .ac-eq { font-size: var(--fs-h3); font-weight: var(--fw-medium); color: var(--text-muted); white-space: nowrap; }
    .ac-nm { font-size: var(--fs-h3); font-weight: var(--fw-medium); line-height: 1.3; overflow-wrap: anywhere; }
    .ac-tx { font-size: var(--fs-sm); line-height: 1.45; color: var(--text-muted); }
    .ac-tx b { color: var(--text-main); }
    .ac-fila { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
    .ac-falla { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-2); }
    .ac-cuantas { display: flex; flex-direction: column; gap: var(--sp-2); padding-top: var(--sp-2); border-top: 1px solid var(--border-color); }
    .ac-si { min-height: 44px; font-weight: var(--fw-bold); }
    .ac-go { width: 100%; min-height: 52px; justify-content: center; font-weight: var(--fw-bold); }
    .ac-in {
      width: 6rem; min-height: 44px; padding: 0 var(--sp-3); box-sizing: border-box;
      background: var(--card-bg); color: var(--text-main); border: 1px solid var(--border-color); border-radius: var(--r-md);
      font: inherit; font-size: var(--fs-lg); font-weight: var(--fw-bold); font-variant-numeric: tabular-nums;
    }
    .ac-in:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    .ac-mano { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-body); }
    .ac-h { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-2); margin: 0 0 var(--sp-2); font-size: var(--fs-body); font-weight: var(--fw-bold); }
    .ac-h span { font-size: var(--fs-sm); font-weight: var(--fw-regular); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ac-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    /* Una carga puede traer cientos de productos: los que no se ven no se dibujan. */
    .ac-item {
      background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md);
      content-visibility: auto; contain-intrinsic-size: auto 60px;
    }
    .ac-item-pr { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3); border-left: 3px solid var(--bad-fg); }
    .ac-prod {
      display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px var(--sp-3); align-items: baseline;
      width: 100%; min-height: 56px; padding: var(--sp-2) var(--sp-3); text-align: left; cursor: pointer;
      background: none; border: 0; color: var(--text-main); font: inherit;
    }
    .ac-prod:disabled { cursor: default; }
    .ac-prod-nm { font-size: var(--fs-sm); font-weight: var(--fw-medium); line-height: 1.3; overflow-wrap: anywhere; }
    .ac-prod-n { font-size: var(--fs-body); font-weight: var(--fw-bold); text-align: right; font-variant-numeric: tabular-nums; }
    .ac-prod-sku, .ac-prod-t { font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ac-prod-t { grid-column: 2; text-align: right; }
    .ac-recontar { display: flex; flex-direction: column; gap: var(--sp-2); padding: 0 var(--sp-3) var(--sp-3); }
    .ac-tx-mal { color: var(--bad-soft-fg); }
    /* La lista crece con la carga: el botón se queda al alcance del pulgar. */
    .ac-pie {
      position: sticky; bottom: 0; z-index: 1; display: flex; flex-direction: column; gap: var(--sp-2);
      padding: var(--sp-2) 0 calc(var(--sp-2) + env(safe-area-inset-bottom)); background: var(--layout-bg);
    }
    .ac-pie .ac-fila { flex-wrap: nowrap; }
    .ac-fin { flex: 1; width: auto; }
    .ac-no { min-height: 52px; }
  `],
})
export class AndenContarComponent {
  readonly carga = inject(CargaEnCursoService);
  private readonly haptic = inject(HapticService);

  /** A dónde lleva el botón de regreso. */
  readonly regreso = input('Sucursales');
  readonly salir = output<void>();

  /** Se tocó «Terminé de contar» y falta decir que sí: destapar lo embarcado no tiene vuelta. */
  readonly confirmando = signal(false);
  readonly codigo = signal('');
  readonly refoco = signal(0);
  readonly sinCamara = signal<string | null>(null);
  /** «Varias iguales» abierto: de qué lectura y cuántas van. */
  private readonly cambio = signal<{ uuid: string; n: number } | null>(null);
  /** Lo tecleado en «Escribir número», tal cual; `null` si no se está escribiendo. */
  readonly escrito = signal<string | null>(null);
  /** El renglón abierto para contarlo de cero (`llaveDe`). */
  readonly abierto = signal<string | null>(null);
  readonly errorRecontar = signal<string | null>(null);
  /** La lectura cuya cantidad escrita no se entendió. */
  readonly malo = signal<string | null>(null);
  readonly textoMalo = 'Escribe una cantidad, hasta 9,999.';
  private readonly numero = viewChild<ElementRef<HTMLInputElement>>('numero');

  readonly max = MAX_IGUALES;
  readonly cantidad = cantidad;
  readonly equivale = equivale;
  readonly mesCorto = mesCorto;
  readonly contado = contado;
  readonly totalDe = totalDe;
  readonly llaveDe = llaveDe;

  readonly aviso = this.carga.aviso;
  /** La lectura que se acaba de rechazar, mientras siga por resolver: es la respuesta en grande. */
  readonly rechazo = computed<PorResolver | null>(() => {
    const a = this.aviso();
    const pendientes = this.carga.porResolver();
    if (this.carga.cerrada() || a?.tipo !== 'rechazada') return null;
    return pendientes.includes(a.pendiente) ? a.pendiente : null;
  });
  readonly otros = computed(() => {
    const r = this.rechazo();
    return this.carga.porResolver().filter((p) => p !== r);
  });
  /** El panel es de UNA lectura: en cuanto la de arriba es otra, se cierra solo. */
  readonly cuantas = computed(() => {
    const c = this.cambio();
    const u = this.carga.ultima();
    return c && c.uuid === u?.uuid ? c.n : null;
  });
  /** Lo que se guardaría: lo tecleado si ya es una cantidad entera. Un código del lector no lo es. */
  readonly porGuardar = computed(() => {
    const t = this.escrito();
    if (t === null) return this.cuantas();
    const n = leerCantidad(t);
    return n !== null && Number.isInteger(n) ? n : null;
  });
  readonly botonCuantas = computed(() => {
    const n = this.porGuardar();
    return n === null ? 'Escribe cuántas son' : `Guardar ${cantidad(n, this.carga.ultima()?.lectura?.unit ?? null)}`;
  });
  /** Bajo la lectura: si ya se guardó, cuánto va de ese producto. Es lo que cambia entre dos cajas iguales. */
  readonly va = computed(() => {
    if (this.carga.ultimaEnCola()) return this.carga.sinRed() ? 'Guardada en este equipo' : 'Guardando…';
    const l = this.carga.ultima()?.lectura;
    const p = l && this.carga.productos().find((x) => llaveDe(x) === llaveDe(l));
    return p ? `Van ${contado(p)}` : '';
  });
  readonly primera = computed(() => this.carga.leido() && !this.carga.productos().length && !this.carga.pendientes());
  readonly quitando = computed(() => {
    const u = this.carga.ultima()?.uuid;
    return this.carga.cola().some((o) => o.tipo === 'deshacer' && o.uuid === u);
  });

  // ── Terminar ─────────────────────────────────────────────────────────────

  /** Mientras se dice cuántas iguales son, el botón principal es el de guardar ésas. */
  readonly conPie = computed(() => this.carga.leido() && !this.carga.cerrada() && this.cuantas() === null && this.carga.productos().length > 0);
  readonly noSePuede = computed<string | null>(() => {
    if (this.carga.sinRed()) return 'Para terminar hace falta conexión.';
    const n = this.carga.sinResolver().length;
    if (!n) return null;
    return n === 1 ? 'Para terminar, resuelve o quita la lectura que no se sumó.' : `Para terminar, resuelve o quita las ${n} lecturas que no se sumaron.`;
  });
  /** El siguiente toque pide las diferencias: ya se confirmó, o alguien ya las había visto. */
  readonly porDestapar = computed(() => this.confirmando() || this.carga.revelada());
  readonly botonFin = computed(() => {
    if (this.carga.terminando()) return 'Buscando diferencias…';
    const p = this.carga.pendientes();
    if (this.porDestapar() && p && !this.noSePuede()) return `Guardando ${p}…`;
    return this.confirmando() && !this.noSePuede() ? 'Ver diferencias' : 'Terminé de contar';
  });
  readonly errorFin = computed(() => {
    const e = this.carga.falla();
    if (!e) return null;
    return esSinRed(e) ? 'Sin conexión. Reintenta al volver la señal.' : motivoHttp(e as ErrorHttpLike, 'buscar las diferencias');
  });

  private readonly reproductor: Reproductor = { audio: null };
  private sonado = this.carga.aviso()?.n ?? 0;

  constructor() {
    // Se llega desde el final de una lista larga: sin esto, el encabezado de la carga queda fuera de la vista.
    const raiz = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterNextRender(() => raiz.scrollIntoView?.({ block: 'start' }));
    effect(() => {
      const a = this.aviso();
      if (!a || a.n === this.sonado) return;
      this.sonado = a.n;
      untracked(() => this.senal(SENAL[a.tipo === 'rechazada' && a.pendiente.razon === 'a_mano' ? 'a_mano' : a.tipo]));
    });
  }

  /** Junto a «Contado»: lo que falta por guardar o, ya todo guardado, cuántos productos van. */
  readonly alDia = computed(() => {
    const p = this.carga.pendientes();
    if (p && !this.carga.sinRed()) return `Guardando ${p}…`;
    const n = this.carga.productos().length;
    return this.carga.leido() ? `${n} ${n === 1 ? 'producto' : 'productos'}` : '';
  });

  /** «paquetes», «kg»: la unidad en que se escribe la cantidad, sin el número. */
  unidad(p: PorResolver): string {
    return cantidad(2, p.unit).replace(/^\d+\s*/, '');
  }

  /** Enter del lector: a la cola, y el campo libre para la siguiente caja. Nada aquí espera al servidor. */
  leer(): void {
    const codigo = this.codigo().trim();
    this.codigo.set('');
    if (!codigo) return;
    this.sinCamara.set(null);
    this.confirmando.set(false);
    this.guardarCuantas();
    this.carga.leer(codigo);
  }

  deshacer(u: UltimaLectura): void {
    this.cambio.set(null);
    this.carga.deshacer(u);
    this.enfocar();
  }

  // ── Varias iguales (DT24) ────────────────────────────────────────────────

  alternarCuantas(u: UltimaLectura): void {
    this.cambio.set(this.cuantas() === null ? { uuid: u.uuid, n: u.qty } : null);
    this.escrito.set(null);
    this.malo.set(null);
    this.enfocar();
  }

  paso(d: number): void {
    this.cambio.update((c) => c && { ...c, n: pasoDeIguales(c.n, d, MAX_IGUALES) });
  }

  abrirNumero(): void {
    this.escrito.set(String(this.cuantas() ?? 1));
    setTimeout(() => {
      this.numero()?.nativeElement.focus();
      this.numero()?.nativeElement.select();
    });
  }

  teclear(t: string): void {
    this.escrito.set(t);
    this.malo.set(null);
  }

  /** Enter en el número. El lector apuntado a ese campo escribe ahí su código: no se guarda, suena y vuelve lo que había. */
  guardarTecleado(campo: HTMLInputElement): void {
    if (this.porGuardar() !== null) {
      this.guardarCuantas();
      return;
    }
    campo.value = String(this.cuantas() ?? 1);
    campo.select();
    this.escrito.set(campo.value);
    this.malo.set(this.carga.ultima()?.uuid ?? null);
    this.senal('error');
  }

  /** Escanear otra caja con el panel abierto guarda la cantidad que ya se había puesto: no se pierde. */
  guardarCuantas(): void {
    const u = this.carga.ultima();
    const n = this.porGuardar();
    this.cambio.set(null);
    this.escrito.set(null);
    this.malo.set(null);
    if (u && n !== null) this.carga.cambiarCantidad(u, n);
    this.enfocar();
  }

  // ── Por resolver ─────────────────────────────────────────────────────────

  aMano(p: PorResolver, campo: HTMLInputElement): void {
    const n = leerCantidad(campo.value);
    if (n === null) {
      this.malo.set(p.op.uuid);
      campo.value = '';
      this.senal('error');
      return;
    }
    this.malo.set(null);
    this.carga.resolver(p, n);
    this.enfocar();
  }

  reintentar(p: PorResolver): void {
    this.carga.resolver(p);
    this.enfocar();
  }

  quitar(p: PorResolver): void {
    this.carga.quitar(p);
    this.enfocar();
  }

  // ── Contar un producto de cero (DT25) ────────────────────────────────────

  /** Con el dedo, el lector sigue listo aunque se abra un renglón. Con el teclado, el foco se queda para llegar a sus botones. */
  abrir(p: ProductoEnCarga, conElDedo: boolean): void {
    this.errorRecontar.set(null);
    const k = llaveDe(p);
    this.abierto.update((a) => (a === k ? null : k));
    if (conElDedo || this.abierto() === null) this.enfocar();
  }

  motivoConteo(e: unknown): string {
    return motivoHttp(e as ErrorHttpLike, 'leer lo contado');
  }

  recontar(p: ProductoEnCarga): void {
    this.errorRecontar.set(null);
    this.carga.recontar(p.sku)?.subscribe({
      next: () => {
        this.abierto.set(null);
        this.enfocar();
      },
      error: (e) => this.errorRecontar.set(motivoHttp(e as ErrorHttpLike, 'contar de cero el producto')),
    });
  }

  // ── Terminar ─────────────────────────────────────────────────────────────

  terminar(): void {
    if (this.porDestapar()) this.carga.terminar();
    else this.confirmar(true);
    this.enfocar();
  }

  confirmar(si: boolean): void {
    this.confirmando.set(si);
    this.enfocar();
  }

  // ── Internos ─────────────────────────────────────────────────────────────

  private enfocar(): void {
    this.refoco.update((n) => n + 1);
  }

  private senal(t: TipoDeSenal): void {
    tocarSenal(t, this.reproductor, (h) => {
      if (h === 'light' || h === 'medium') void this.haptic.impact(h);
      else void this.haptic.notification(h);
    });
  }
}
