import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ConfirmationService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { InputTextModule } from 'primeng/inputtext';
import { LARGO_PIN_RESPALDO, RENOVAR_CODIGO_S, type MiAutorizacion } from '@megadulces/contracts/pos/autorizacion-caja';
import { pintarQr } from '@megadulces/ui-web';
import { AuthService } from '../../../core/services/auth.service';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { TelefonoAutorizaService, firmarCodigo, type LlaveLocal } from '../caja-libro/telefono-autoriza';

/** El código se quita de la pantalla a los dos minutos: un teléfono olvidado en el mostrador no debe seguir autorizando. */
export const OCULTAR_A_S = 120;

/**
 * `[PDV.QR]` DH — **Autorizar en caja**: el QR que la encargada pasa por el lector para autorizar lo que la cajera no puede
 * hacer sola (quitar, cancelar, devolver, retirar). Tipo piso, en su teléfono.
 *
 * Prueba de la frase: «¿con qué autorizo?».
 *
 * Cuestionario de diseño (skill diseno §0b):
 *  1. **Qué ve, en orden:** el QR, grande, en cuanto abre; cuánto falta para que cambie; abajo, su PIN de respaldo.
 *  2. **Qué no ve:** qué se está autorizando (lo dice la caja, frente a las dos) ni la historia de lo autorizado (Arqueos).
 *  3. **Accesibilidad:** teléfono a 390 px, una mano, sin teclear; el QR va en blanco también en modo oscuro para que el lector lo tome;
 *     sin señal sigue sirviendo. Quien no puede usar el QR usa el PIN.
 *  4. **Ligas:** la caja lo lee y anota quién autorizó; Prevención lo ve en Arqueos por cajera.
 *  5. **¿Le toca?** Sí: sólo a quien autoriza en su sucursal.
 */
@Component({
  selector: 'app-tienda-autorizar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, ConfirmDialogModule, InputTextModule, LoadStateComponent],
  providers: [ConfirmationService],
  host: { '(document:visibilitychange)': 'alCambiarVista()' },
  template: `
    <section class="surf-page au">
      <header class="surf-page-head"><h1>Autorizar en caja</h1></header>
      <app-load-state [loading]="cargando()" [error]="errorCarga()" [isEmpty]="false" [skeletonRows]="4" (retry)="cargar()">
        @if (llave(); as l) {
          <div class="au-codigo">
            <p class="au-quien">{{ l.nombre || l.username }}</p>
            @if (visible()) {
              <div #qr class="au-qr"></div>
              @if (sinQr()) { <p class="au-mal" role="alert">No se pudo mostrar el código. Usa tu PIN de respaldo.</p> }
              @else {
                <p class="au-que">Pásalo por el lector de la caja</p>
                <p class="au-terc">Cambia en {{ restan() }} s</p>
              }
            } @else {
              <button pButton type="button" class="au-grande" icon="pi pi-qrcode" (click)="mostrar()">Mostrar código</button>
            }
          </div>
        } @else if (!soportado) {
          <p class="au-mal" role="alert">Este navegador no puede crear el código. Usa tu PIN de respaldo.</p>
        } @else {
          <div class="au-codigo">
            <p class="au-que">{{ mia()?.telefono ? 'Hoy autorizas con otro equipo: ' + mia()!.telefono!.label : 'Este teléfono no está registrado' }}</p>
            @if (mia()?.telefono) { <p class="au-terc">Si usas éste, el otro deja de servir.</p> }
            <button pButton type="button" class="au-grande" icon="pi pi-mobile" [disabled]="ocupado()" (click)="registrar()">Usar este teléfono</button>
          </div>
        }
        @if (error(); as e) { <p class="au-mal" role="alert">{{ e }}</p> }
        @if (hecho(); as h) { <p class="au-ok" role="status"><i class="pi pi-check" aria-hidden="true"></i> {{ h }}</p> }

        @if (mia(); as m) {
          <div class="au-resp">
            <div class="au-fila">
              <div><h2>PIN de respaldo</h2><p class="au-terc">{{ m.pin_desde ? 'Creado el ' + dia(m.pin_desde) : 'Para cuando no traigas el teléfono' }}</p></div>
              @if (!editaPin()) { <button pButton type="button" [outlined]="true" (click)="abrirPin()">{{ m.pin_desde ? 'Cambiar PIN' : 'Crear PIN' }}</button> }
            </div>
            @if (editaPin()) {
              <form class="au-form" (ngSubmit)="guardarPin()">
                <label for="au-pin">{{ largoPin }} números, sin seguidos ni repetidos</label>
                <input pInputText id="au-pin" name="pin" inputmode="numeric" autocomplete="off" [attr.maxlength]="largoPin"
                       [ngModel]="pin()" (ngModelChange)="pin.set(soloNumeros($event))" />
                <div class="au-botones">
                  <button pButton type="button" [text]="true" (click)="editaPin.set(false)">Cancelar</button>
                  <button pButton type="submit" [outlined]="true" [disabled]="pin().length !== largoPin || ocupado()">Guardar PIN</button>
                </div>
              </form>
            }
            @if (llave() && m.telefono) {
              <div class="au-fila">
                <div><h2>Este teléfono</h2><p class="au-terc">{{ m.telefono.label }}, desde el {{ dia(m.telefono.registrado_at) }}</p></div>
                <button pButton type="button" severity="danger" [text]="true" [disabled]="ocupado()" (click)="confirmarQuitar()">Quitar teléfono</button>
              </div>
            }
          </div>
        }
      </app-load-state>
      <p-confirmdialog />
    </section>
  `,
  styles: [`
    :host { display: block; }
    .au { max-width: 28rem; margin-inline: auto; padding-bottom: env(safe-area-inset-bottom); }
    .au p { margin: 0; }
    .au-codigo { display: flex; flex-direction: column; align-items: center; gap: var(--sp-2); text-align: center; }
    .au-quien { font-size: var(--fs-h3); font-weight: var(--fw-bold); }
    .au-que { font-size: var(--fs-body); font-weight: 600; }
    .au-terc { color: var(--text-muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
    /* El lector necesita fondo blanco y su margen, también en modo oscuro. */
    .au-qr { background: white; padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-lg); min-height: 20rem; min-width: 20rem; display: grid; place-items: center; forced-color-adjust: none; }
    .au-grande { min-height: 56px; width: 100%; justify-content: center; margin-top: var(--sp-3); }
    .au-mal { margin-top: var(--sp-3); color: var(--bad-soft-fg); background: var(--bad-soft-bg); padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); }
    .au-mal, .au-ok { margin-block: var(--sp-3); }
    .au-ok { font-weight: 600; }
    .au-resp { margin-top: var(--sp-6); border-top: 1px solid var(--border-color); }
    .au-fila { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); padding: var(--sp-3) 0; }
    .au-fila h2 { margin: 0; font-size: var(--fs-body); font-weight: 600; }
    .au-form { display: flex; flex-direction: column; gap: var(--sp-2); padding-bottom: var(--sp-3); }
    .au-form label { font-size: var(--fs-sm); color: var(--text-muted); }
    .au-form input { font-size: var(--fs-h3); letter-spacing: .3em; font-variant-numeric: tabular-nums; }
    .au-botones { display: flex; justify-content: flex-end; gap: var(--sp-2); }
    .au-fila button, .au-botones button { min-height: 44px; flex: none; }
  `],
})
export class TiendaAutorizarComponent {
  private readonly tel = inject(TelefonoAutorizaService);
  private readonly confirmacion = inject(ConfirmationService);
  private readonly yo = (inject(AuthService).user()?.username || '').trim().toUpperCase();
  private readonly lugar = viewChild<ElementRef<HTMLElement>>('qr');

  readonly soportado = this.tel.soportado();
  readonly largoPin = LARGO_PIN_RESPALDO;
  readonly mia = signal<MiAutorizacion | null>(null);
  readonly llave = signal<LlaveLocal | null>(null);
  readonly cargando = signal(true);
  readonly errorCarga = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly hecho = signal<string | null>(null);
  readonly ocupado = signal(false);
  readonly sinQr = signal(false);
  readonly editaPin = signal(false);
  readonly pin = signal('');

  private readonly ahora = signal(Date.now());
  private readonly emitido = signal(0);
  private readonly desde = signal(0);
  readonly visible = signal(false);
  readonly restan = computed(() => Math.max(0, Math.min(RENOVAR_CODIGO_S, Math.ceil((this.emitido() + RENOVAR_CODIGO_S * 1000 - this.ahora()) / 1000))));
  private turno = 0;

  constructor() {
    const reloj = setInterval(() => this.pulso(), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(reloj));
    // Pinta cuando ya hay dónde y con qué: al abrir, al registrar y al volver a mostrarlo.
    effect(() => { if (this.lugar() && this.llave() && this.visible()) void this.renovar(); });
    void this.cargar();
  }

  /** El teléfono ya registrado muestra su código sin esperar a la red; la central sólo confirma que sigue siendo el suyo. */
  async cargar(): Promise<void> {
    this.cargando.set(true); this.errorCarga.set(null);
    const local = await this.tel.leer(this.yo);
    if (local) { this.llave.set(local); this.mostrar(); this.cargando.set(false); }
    try {
      const m = await this.tel.mia();
      this.mia.set(m);
      if (local && m.telefono?.key_code === local.key_code) {
        const alDia = { ...local, nombre: m.nombre, desfase_ms: Date.parse(m.generated_at) - Date.now() };
        await this.tel.guardar(alDia).catch(() => undefined);
        this.llave.set(alDia);
      } else if (local) this.llave.set(null); // registró otro, o lo quitó: este código ya no autoriza
    } catch (e) {
      if (!local) this.errorCarga.set(motivoHttp(e as never, 'cargar tu autorización'));
    } finally { this.cargando.set(false); }
  }

  mostrar(): void { this.desde.set(Date.now()); this.visible.set(true); }

  alCambiarVista(): void {
    if (document.visibilityState === 'visible') { if (this.llave()) this.mostrar(); this.pulso(); }
  }

  private pulso(): void {
    const t = Date.now();
    this.ahora.set(t);
    if (!this.visible() || !this.llave()) return;
    if (t - this.desde() > OCULTAR_A_S * 1000) { this.visible.set(false); return; }
    if (t - this.emitido() >= RENOVAR_CODIGO_S * 1000) void this.renovar();
  }

  private async renovar(): Promise<void> {
    const l = this.llave(), lugar = this.lugar()?.nativeElement, mio = ++this.turno;
    if (!l || !lugar) return;
    const t = Date.now();
    this.emitido.set(t); this.ahora.set(t);
    let bien = false;
    try {
      const codigo = await firmarCodigo(l, t);
      if (mio !== this.turno) return;
      bien = await pintarQr(lugar, codigo, 300);
      lugar.querySelector('svg')?.setAttribute('aria-label', 'Código para autorizar en la caja');
    } catch { /* se dice abajo */ }
    if (mio === this.turno) this.sinQr.set(!bien);
  }

  async registrar(): Promise<void> {
    await this.hacer('registrar este teléfono', async () => {
      const r = await this.tel.registrar(this.yo);
      this.mia.set(r.mia); this.llave.set(r.llave); this.mostrar();
      return 'Listo: ya autorizas con este teléfono.';
    });
  }

  confirmarQuitar(): void {
    this.confirmacion.confirm({
      header: 'Quitar este teléfono', message: 'Su código deja de autorizar en la caja. Puedes volver a registrarlo.',
      acceptLabel: 'Quitar teléfono', rejectLabel: 'Conservarlo', acceptButtonStyleClass: 'p-button-danger', rejectButtonStyleClass: 'p-button-text',
      accept: () => void this.hacer('quitar el teléfono', async () => {
        this.mia.set(await this.tel.quitar());
        await this.tel.borrar(this.yo).catch(() => undefined);
        this.llave.set(null); this.visible.set(false);
        return 'Teléfono quitado.';
      }),
    });
  }

  abrirPin(): void { this.pin.set(''); this.error.set(null); this.hecho.set(null); this.editaPin.set(true); }
  soloNumeros(v: string): string { return String(v ?? '').replace(/\D/g, '').slice(0, LARGO_PIN_RESPALDO); }
  async guardarPin(): Promise<void> {
    if (this.pin().length !== LARGO_PIN_RESPALDO) return;
    await this.hacer('guardar el PIN', async () => {
      this.mia.set(await this.tel.pin(this.pin()));
      this.pin.set(''); this.editaPin.set(false);
      return 'PIN guardado.';
    });
  }

  private async hacer(accion: string, f: () => Promise<string>): Promise<void> {
    if (this.ocupado()) return;
    this.ocupado.set(true); this.error.set(null); this.hecho.set(null);
    try { this.hecho.set(await f()); }
    catch (e) { this.error.set(e instanceof DOMException ? 'Este teléfono no pudo guardar su código. Usa tu PIN de respaldo.' : motivoHttp(e as never, accion)); }
    finally { this.ocupado.set(false); }
  }

  dia(iso: string): string { return new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' }); }
}
