import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { Meta, Title } from '@angular/platform-browser';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { FacturaPorQrTicket, FacturaQrCatalogos } from '@megadulces/contracts/pos/protocolo-caja';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FacturaQrApi } from './factura-qr.api';
import {
  AVISO_PRIVACIDAD_FACTURA, Captura, capturaVacia, cuerpoDelPedido, fechaLegible, guardarRecordados, leerFalla, leerRecordados,
  normalizarRfc, pesos, puedeEnviar, regimenesPara, textoRecibido, tipoPorRfc, usoPropuesto, usosPara,
} from './factura-qr.logica';

type Paso = 'cliente' | 'rfc' | 'datos';
type Vista = 'form' | 'ya_tiene' | 'vencida' | 'recibido';

const almacen = (): Storage | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/**
 * `[PDV.VAL]` R1d — **El cliente pide la factura de su compra desde el QR de su ticket.** Página pública, sin cuenta, en
 * el celular de quien tenga el papel (anexo de la factura por QR, §4b y S1–S12; D1 a: el QR sale sólo en el ticket de la
 * caja de la Suite). Tipo captura.
 *
 * Prueba de la frase: «¿cómo pido la factura de este ticket?».
 *
 * Cuestionario de diseño (skill diseno §0b):
 *  1. **Qué ve, en orden:** su compra (total con impuestos, sucursal y fecha: lo que ya trae el papel), y abajo UNA acción
 *     según lo que el sistema ya sabe: si la cajera puso al cliente, sólo el botón; si no, sólo el RFC; si ese RFC no ha
 *     facturado con nosotros, los cinco datos. El aviso de privacidad, visible antes del botón.
 *  2. **Qué no ve:** artículos, cajera, folio interno ni el cliente del ticket; nunca los datos guardados de un RFC (S4);
 *     nada de la Suite (menú, módulos). La página no repite los datos al confirmar.
 *  3. **Accesibilidad:** celular a 390 px, objetivos de 48 px, teclado numérico en el CP, correo con su teclado, el botón
 *     pegado abajo al alcance del pulgar; todo con texto, nada sólo por color; el aviso de error con role=alert.
 *  4. **Ligas:** viene del QR del ticket de la caja (el código es la llave); va a la sucursal del ticket, que hace la
 *     factura (D5 a; su bandeja es R2).
 *  5. **¿Le toca?** Sí: es el único lugar donde el cliente pide la factura del ticket de la caja.
 *
 * Seguridad: sin índice para buscadores y sin mandar la liga a otro sitio (meta robots y referrer); el título no lleva
 * datos; el código nunca se muestra ni se guarda en el teléfono.
 */
@Component({
  selector: 'app-factura-qr',
  standalone: true,
  imports: [FormsModule, LoadStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="fq">
      <header class="fq-head">
        <span class="fq-marca">Mega Dulces</span>
        <span class="fq-sub">Factura de tu compra</span>
      </header>
      <app-load-state [loading]="cargando()" [error]="sinTicket()" errorTitle="No encontramos ese ticket" [skeletonRows]="3" (retry)="cargar()">
        @if (ticket(); as t) {
          <section class="fq-compra" aria-label="Tu compra">
            <p class="fq-total">{{ pesos(t.total_con_impuestos) }} <span class="fq-base">con impuestos</span></p>
            <p class="fq-donde">{{ t.sucursal }} · {{ fecha(t.fecha) }}</p>
            @if (t.estado === 'practica') { <p class="fq-practica">Ticket de práctica: no se factura</p> }
          </section>

          @switch (vista()) {
            @case ('ya_tiene') {
              <section class="fq-card" role="status">
                <h1 class="fq-h">Este ticket ya tiene una solicitud de factura</h1>
                <p class="fq-hint">Si necesitas cambiarla, pídelo en la sucursal {{ t.sucursal }} con tu ticket.</p>
              </section>
            }
            @case ('vencida') {
              <section class="fq-card" role="status">
                <h1 class="fq-h">Ya pasó el plazo para pedirla aquí</h1>
                <p class="fq-hint">Pídela en la sucursal {{ t.sucursal }} con tu ticket.</p>
              </section>
            }
            @case ('recibido') {
              <section class="fq-card fq-ok" role="status">
                <h1 class="fq-h"><i class="pi pi-check" aria-hidden="true"></i> {{ recibido() }}</h1>
                <p class="fq-hint">Guarda tu ticket: es tu comprobante de la compra.</p>
              </section>
            }
            @default {
              <form class="fq-form" (ngSubmit)="enviar()" novalidate>
                <h1 class="fq-h">Pide tu factura</h1>

                @if (paso() === 'cliente') {
                  <p class="fq-txt">Sale a nombre del cliente registrado en tu compra.</p>
                  <button type="button" class="fq-link" (click)="irA('rfc')">Facturar a otro RFC</button>
                } @else {
                  <label class="fq-campo">
                    <span>RFC</span>
                    <input name="rfc" [ngModel]="c().rfc" (ngModelChange)="poner('rfc', $event)" [readonly]="paso() === 'datos' && !!tipo()"
                           autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="15" enterkeyhint="send"
                           [attr.aria-invalid]="rfcMal() ? 'true' : null" aria-describedby="fq-rfc-ayuda" />
                  </label>
                  @if (rfcMal()) { <p class="fq-mal" id="fq-rfc-ayuda">El RFC lleva 12 caracteres si es empresa o 13 si es persona.</p> }
                  @if (paso() === 'datos') {
                    @if (tipo()) { <button type="button" class="fq-link" (click)="irA('rfc')">Cambiar RFC</button> }
                  } @else {
                    @if (tipo()) { <button type="button" class="fq-link" (click)="irA('datos')">Mis datos cambiaron</button> }
                    @if (t.cliente_en_ticket) { <button type="button" class="fq-link" (click)="irA('cliente')">Facturar al cliente de mi compra</button> }
                  }
                }

                @if (paso() === 'datos') {
                  @if (faltaron()) { <p class="fq-txt">Escribe tus datos como vienen en tu constancia de situación fiscal.</p> }
                  <label class="fq-campo">
                    <span>Razón social o nombre</span>
                    <input name="razon" [ngModel]="c().razon_social" (ngModelChange)="poner('razon_social', $event)" autocomplete="organization" autocapitalize="characters" />
                  </label>
                  <label class="fq-campo">
                    <span>Régimen fiscal</span>
                    <select name="regimen" [ngModel]="c().regimen_fiscal" (ngModelChange)="ponerRegimen($event)" [disabled]="!catalogos()">
                      <option value="">{{ catalogos() ? 'Elige tu régimen' : 'Cargando…' }}</option>
                      @for (r of regimenes(); track r.clave) { <option [value]="r.clave">{{ r.clave }} · {{ r.descripcion }}</option> }
                    </select>
                  </label>
                  <label class="fq-campo">
                    <span>Código postal de tu domicilio fiscal</span>
                    <input name="cp" [ngModel]="c().codigo_postal" (ngModelChange)="poner('codigo_postal', $event)" inputmode="numeric" maxlength="5" autocomplete="postal-code" />
                  </label>
                  <label class="fq-campo">
                    <span>Uso del CFDI</span>
                    <select name="uso" [ngModel]="c().uso_cfdi" (ngModelChange)="poner('uso_cfdi', $event)" [disabled]="!c().regimen_fiscal">
                      <option value="">{{ c().regimen_fiscal ? 'Elige el uso' : 'Primero tu régimen' }}</option>
                      @for (u of usos(); track u.clave) { <option [value]="u.clave">{{ u.clave }} · {{ u.descripcion }}</option> }
                    </select>
                  </label>
                }

                <label class="fq-campo">
                  <span>Correo (opcional)</span>
                  <input name="correo" type="email" [ngModel]="c().correo" (ngModelChange)="poner('correo', $event)" inputmode="email" autocomplete="email" />
                </label>
                @if (paso() !== 'cliente') {
                  <label class="fq-check">
                    <input type="checkbox" name="recordar" [ngModel]="recordar()" (ngModelChange)="recordar.set($event)" />
                    <span>Recordar mis datos en este teléfono</span>
                  </label>
                }

                <div class="fq-aviso">
                  @for (l of aviso; track $index) { <p>{{ l }}</p> }
                  <label class="fq-check">
                    <input type="checkbox" name="aviso" [ngModel]="avisoOk()" (ngModelChange)="avisoOk.set($event)" />
                    <span>Acepto el aviso de privacidad</span>
                  </label>
                </div>

                @if (error(); as e) { <p class="fq-mal" role="alert">{{ e }}</p> }
                <div class="fq-accion">
                  <button type="submit" class="fq-btn" [disabled]="!listo() || enviando()">{{ enviando() ? 'Enviando…' : 'Pedir mi factura' }}</button>
                </div>
              </form>
            }
          }
        }
      </app-load-state>
    </main>
  `,
  styles: [`
    :host { display: block; min-height: 100vh; background: var(--surface-ground, var(--layout-bg)); color: var(--text-main); }
    .fq { max-width: 30rem; margin: 0 auto; padding: var(--sp-4) var(--sp-4) 0; }
    .fq-head { display: flex; flex-direction: column; gap: 2px; margin-bottom: var(--sp-4); }
    .fq-marca { font-weight: 700; font-size: var(--fs-lg); }
    .fq-sub { font-size: var(--fs-sm); color: var(--text-muted); }
    .fq-compra { margin-bottom: var(--sp-5); }
    .fq-compra p { margin: 0; }
    .fq-total { font-size: var(--fs-h2); font-weight: 700; font-variant-numeric: tabular-nums; }
    .fq-base { font-size: var(--fs-sm); font-weight: 400; color: var(--text-muted); }
    .fq-donde { font-size: var(--fs-body); color: var(--text-muted); }
    .fq-compra .fq-practica { margin-top: var(--sp-2); font-size: var(--fs-sm); font-weight: 600; }
    .fq-h { margin: 0; font-size: var(--fs-lg); font-weight: 700; }
    .fq-txt, .fq-hint { margin: 0; line-height: 1.45; }
    .fq-hint { font-size: var(--fs-sm); color: var(--text-muted); }
    .fq-card { border: 1px solid var(--border-color); border-radius: var(--r-lg); padding: var(--sp-4); display: flex; flex-direction: column; gap: var(--sp-3); background: var(--surface-card); }
    .fq-ok { border-color: var(--ok-border); background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .fq-form { display: flex; flex-direction: column; gap: var(--sp-3); }
    .fq-campo { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); }
    .fq-campo input, .fq-campo select { min-height: 48px; font-size: 16px; padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--surface-card); color: var(--text-main); font-family: inherit; }
    .fq-campo input[readonly] { background: var(--surface-2); }
    .fq-campo input:focus-visible, .fq-campo select:focus-visible, .fq-check input:focus-visible, .fq-link:focus-visible, .fq-btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .fq-link { align-self: flex-start; min-height: 44px; padding: 0; border: 0; background: none; color: var(--text-main); text-decoration: underline; font: inherit; font-size: var(--fs-sm); cursor: pointer; }
    .fq-check { display: flex; align-items: center; gap: var(--sp-2); min-height: 44px; font-size: var(--fs-sm); }
    .fq-check input { width: 22px; height: 22px; flex: none; }
    .fq-aviso { border-top: 1px solid var(--border-color); padding-top: var(--sp-3); font-size: var(--fs-sm); color: var(--text-muted); }
    .fq-aviso p { margin: 0 0 var(--sp-2); line-height: 1.45; }
    .fq-mal { margin: 0; color: var(--bad-soft-fg); background: var(--bad-soft-bg); padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); font-size: var(--fs-sm); }
    .fq-accion { position: sticky; bottom: 0; padding: var(--sp-3) 0 calc(var(--sp-4) + env(safe-area-inset-bottom)); background: var(--surface-ground, var(--layout-bg)); }
    .fq-btn { width: 100%; min-height: 52px; border: 0; border-radius: var(--r-md); background: var(--action); color: var(--action-ink); font: inherit; font-size: var(--fs-body); font-weight: 700; cursor: pointer; }
    .fq-btn[disabled] { opacity: .55; cursor: default; }
  `],
})
export class FacturaQrComponent implements OnInit {
  private readonly api = inject(FacturaQrApi);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly meta = inject(Meta);
  private readonly title = inject(Title);
  private readonly codigo = this.route.snapshot.paramMap.get('token') ?? '';

  readonly aviso = AVISO_PRIVACIDAD_FACTURA;
  readonly pesos = pesos;
  readonly fecha = fechaLegible;

  readonly cargando = signal(true);
  readonly sinTicket = signal<string | null>(null);
  readonly ticket = signal<FacturaPorQrTicket | null>(null);
  readonly vista = signal<Vista>('form');
  readonly paso = signal<Paso>('rfc');
  readonly c = signal<Captura>(capturaVacia());
  readonly avisoOk = signal(false);
  readonly recordar = signal(false);
  readonly enviando = signal(false);
  readonly error = signal<string | null>(null);
  readonly recibido = signal('');
  readonly faltaron = signal(false);
  readonly catalogos = signal<FacturaQrCatalogos | null>(null);

  readonly tipo = computed(() => tipoPorRfc(normalizarRfc(this.c().rfc)));
  /** El RFC se marca mal sólo cuando ya tiene el largo de uno: mientras se teclea, no se regaña. */
  readonly rfcMal = computed(() => normalizarRfc(this.c().rfc).length >= 12 && !this.tipo());
  readonly regimenes = computed(() => regimenesPara(this.catalogos()?.regimenes ?? [], this.tipo()));
  readonly usos = computed(() => usosPara(this.catalogos()?.usos_cfdi ?? [], this.c().regimen_fiscal));
  readonly listo = computed(() => puedeEnviar(this.paso(), this.c(), this.avisoOk()));

  ngOnInit(): void {
    // S12: la página no se indexa ni manda su dirección (con el código) a otro sitio; el título no lleva datos.
    this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
    this.meta.updateTag({ name: 'referrer', content: 'no-referrer' });
    this.title.setTitle('Factura de tu compra · Mega Dulces');
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.sinTicket.set(null);
    this.api.consultar(this.codigo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (t) => {
        this.ticket.set(t);
        this.vista.set(t.solicitud === 'ya_tiene' ? 'ya_tiene' : t.solicitud === 'vencida' ? 'vencida' : 'form');
        const r = leerRecordados(almacen());
        if (r) { this.c.set(r); this.recordar.set(true); }
        // Lo que el sistema ya sabe se propone hecho (regla 7): el cliente del ticket, luego lo recordado en el teléfono.
        if (t.cliente_en_ticket) this.paso.set('cliente');
        else if (r?.razon_social) this.irA('datos');
        else this.paso.set('rfc');
        this.cargando.set(false);
      },
      error: (e) => {
        const f = leerFalla(e, 'buscar tu ticket');
        this.sinTicket.set('texto' in f ? f.texto : 'No pudimos leer tu ticket. Intenta en unos minutos.');
        this.cargando.set(false);
      },
    });
  }

  poner(campo: keyof Captura, v: string): void {
    this.c.update((x) => ({ ...x, [campo]: campo === 'rfc' ? normalizarRfc(v) : v }));
    this.error.set(null);
  }

  /** Al cambiar el régimen, el uso se vuelve a proponer: uno que ese régimen no admite no se deja puesto. */
  ponerRegimen(v: string): void {
    const usos = usosPara(this.catalogos()?.usos_cfdi ?? [], v);
    this.c.update((x) => ({ ...x, regimen_fiscal: v, uso_cfdi: usos.some((u) => u.clave === x.uso_cfdi) ? x.uso_cfdi : usoPropuesto(usos) }));
    this.error.set(null);
  }

  irA(p: Paso): void {
    this.paso.set(p);
    this.error.set(null);
    if (p !== 'datos') { this.faltaron.set(false); return; }
    if (this.catalogos()) return;
    this.api.catalogos(this.codigo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (k) => {
        this.catalogos.set(k);
        // Un régimen recordado que no es del tipo de persona del RFC no se deja puesto.
        const x = this.c();
        if (x.regimen_fiscal && !regimenesPara(k.regimenes, this.tipo()).some((r) => r.clave === x.regimen_fiscal)) this.ponerRegimen('');
      },
      error: (e) => { const f = leerFalla(e, 'cargar los regímenes'); this.error.set('texto' in f ? f.texto : null); },
    });
  }

  enviar(): void {
    if (!this.listo() || this.enviando()) return;
    this.enviando.set(true); // idempotencia visual: se apaga en el primer clic, antes de la respuesta
    this.error.set(null);
    const paso = this.paso();
    this.api.pedir(this.codigo, cuerpoDelPedido(paso, this.c(), this.avisoOk())).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.enviando.set(false);
        if (r.estado === 'faltan_datos') { this.faltaron.set(true); this.irA('datos'); return; }
        if (paso !== 'cliente') guardarRecordados(almacen(), this.recordar() ? this.c() : null);
        this.recibido.set(textoRecibido(r, this.ticket()?.sucursal ?? ''));
        this.vista.set('recibido');
      },
      error: (e) => {
        this.enviando.set(false);
        const f = leerFalla(e, 'pedir tu factura');
        if (f.tipo === 'ya_tiene' || f.tipo === 'vencida') this.vista.set(f.tipo);
        else this.error.set(f.texto);
      },
    });
  }
}
