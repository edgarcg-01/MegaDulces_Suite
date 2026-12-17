import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import { diaYMes, type PaymentCalendarNoEraEstaSalida, type PaymentCalendarReprogramado } from '@megadulces/contracts';
import { motivoHttp, type ErrorHttpLike } from '../../almacen/shared/http-motivo';
import { money } from '../../../shared/util/money.util';
import { environment } from '../../../../environments/environment';

/** El pago que se abre: lo que el diálogo pinta y su id. */
export interface PagoQueNoEraSuSalida {
  id: string;
  titulo: string;
  importe: number | string;
}

/** Lo que regresa al Calendario: el pago regresado y, si se movió, a qué día y con qué id nuevo. */
export interface PagoRegresado {
  id: string;
  titulo: string;
  fecha: string | null;
  nuevoId: string | null;
  /** Se regresó, pero moverlo falló: queda pendiente en su día. */
  noSeMovio: string | null;
}

/**
 * `[PGP.263]` R3 (D6) — **«No era esta salida»**: el pago que el banco dio por pagado con una comisión o una compra con
 * tarjeta vuelve a pendiente, con motivo, y se mueve al día que se elija (Edgar, 2026-12-17: «quita este movimiento para
 * que se pueda re-agendar, ya que no se pagó»). Componente propio: la página del Calendario ya pasa de 7,000 líneas.
 *
 * Ficha de pantalla (`diseno` §0b):
 *  1. Ve, en orden: el pago (beneficiario e importe con impuestos); la salida que lo marcó pagado (fecha, importe,
 *     concepto) y qué es; lo que hay en Kepler; el motivo; el día para volver a pagarlo; un solo botón principal.
 *  2. No ve: el formulario si no se puede; en su lugar, por qué y «Revisar otra vez».
 *  3. Se abre desde la fila del pago ya pagado, junto a «Rebotó…»; todo con teclado; al cerrar, el foco vuelve a donde estaba.
 *  4. Viene de «pagado por el banco»; queda pendiente en el día elegido (o en el suyo, y la regla de la semana lo libera).
 *  5. Le toca al Calendario: Tesorería con la llave de gestionar pagos; el servidor lo revisa igual.
 */
@Component({
  selector: 'app-no-era-esta-salida-dialog',
  standalone: true,
  imports: [FormsModule, ButtonModule, DialogModule, TextareaModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog [visible]="visible()" (visibleChange)="visible.set($event)" [modal]="true" header="No era esta salida" [style]="{ width: '28rem', maxWidth: 'calc(100vw - 2rem)' }" (onHide)="alCerrar()">
      <div class="nes-cuerpo">
        @if (pago(); as p) {
          <p class="cal-dlg-p"><strong>{{ p.titulo }}</strong> · <b class="comm-num">{{ pesos(p.importe) }}</b> con impuestos</p>
        }
        <div aria-live="polite">
          @if (cargando()) {
            <p class="cal-dlg-hint">Revisando la salida del banco…</p>
          } @else if (vista(); as v) {
            @if (v.salida; as s) {
              <p class="cal-dlg-p">Lo marcó pagado una salida del {{ diaYMes(s.fecha) }} por <b class="comm-num">{{ pesos(s.importe) }}</b>@if (s.clase) {, que es {{ s.clase === 'comision' ? 'una comisión del banco' : 'una compra con tarjeta' }}}:</p>
              <p class="cal-dlg-hint nes-concepto">{{ s.concepto || 'Sin concepto' }}</p>
            }
            @if (v.motivo_no) {
              <p class="cal-dlg-p cal-habito-nm" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ v.motivo_no }}</p>
            } @else {
              <p class="cal-dlg-p">{{ v.kepler.documento ? 'Su X-D-26 ' + v.kepler.documento + ' ya está cancelado en Kepler.' : 'Kepler no tiene un pago de sus facturas.' }} Al regresarlo, vuelve a contar como por pagar.</p>
              <label class="cal-dlg-label" for="nes-motivo">Por qué no era su salida</label>
              <textarea id="nes-motivo" pTextarea rows="2" class="cal-dlg-full" maxlength="300" [ngModel]="motivo()" (ngModelChange)="motivo.set($event); error.set(null)"
                        placeholder="Por ejemplo: no se pagó de otra forma"></textarea>
              <label class="cal-dlg-label" for="nes-fecha">Pagarlo el</label>
              <input id="nes-fecha" type="date" class="cal-date-input cal-dlg-full" [min]="hoy()" [ngModel]="fecha()" (ngModelChange)="fecha.set($event)" />
              <p class="cal-dlg-hint">Si borras la fecha, queda pendiente en su día.</p>
            }
          }
        </div>
        @if (error(); as er) {
          <p class="cal-dlg-hint cal-habito-nm" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ er }}</p>
        }
        <div class="cal-dlg-actions">
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="visible.set(false)">Cancelar</button>
          @if (vista()?.puede) {
            <button pButton type="button" [disabled]="!puedeConfirmar()" [loading]="enviando()" (click)="confirmar()">{{ fecha() ? 'Mover al ' + diaYMes(fecha()) : 'Regresar a pendiente' }}</button>
          } @else if (!cargando() && pago(); as p) {
            <button pButton type="button" class="p-button-outlined p-button-secondary" (click)="cargar(p)">Revisar otra vez</button>
          }
        </div>
      </div>
    </p-dialog>
  `,
  // Los estilos de la página no alcanzan a un componente hijo: las clases que comparte con los otros diálogos del
  // Calendario (cal-dlg-*, cal-habito-nm, cal-date-input) viajan aquí con los mismos valores.
  styles: [`
    .cal-dlg-p { font-size:var(--fs-sm); margin:0 0 var(--sp-2); }
    .cal-dlg-hint { font-size:var(--fs-sm); color:var(--text-muted); margin:0 0 var(--sp-2); }
    .cal-dlg-label { display:block; font-size:var(--fs-sm); color:var(--text-muted); margin:var(--sp-2) 0 var(--sp-1); }
    .cal-dlg-full { width:100%; margin-bottom:var(--sp-2); }
    .cal-dlg-actions { display:flex; gap:var(--sp-2); align-items:center; justify-content:flex-end; margin-top:var(--sp-3); }
    .cal-habito-nm { border-left:2px solid var(--warn-fg); padding-left:var(--sp-2); font-style:italic; }
    .cal-date-input { padding:var(--sp-1) var(--sp-2); border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); color:var(--text-main); font-size:var(--fs-sm); }
    .cal-date-input:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    /* El concepto del banco es largo y sin espacios a veces: se parte, nunca empuja el diálogo de lado. */
    .nes-concepto { font-family:var(--font-mono); overflow-wrap:anywhere; }
    @media (pointer: coarse) {
      .nes-cuerpo .cal-dlg-actions button, .nes-cuerpo textarea, .nes-cuerpo .cal-date-input { min-height:var(--tap-min); }
    }
  `],
})
export class NoEraEstaSalidaDialogComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly base = `${environment.apiUrl}/finance/payment-calendar`;

  /** Se regresó (y quizá se movió): el Calendario ordena el nuevo, recarga y avisa. */
  readonly regresado = output<PagoRegresado>();

  readonly visible = signal(false);
  readonly pago = signal<PagoQueNoEraSuSalida | null>(null);
  readonly vista = signal<PaymentCalendarNoEraEstaSalida | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly enviando = signal(false);
  readonly motivo = signal('');
  readonly fecha = signal('');
  readonly hoy = signal('');
  /** El día como lo dice la pantalla («8 dic»), en la plantilla. */
  readonly diaYMes = diaYMes;
  private disparador: HTMLElement | null = null;
  private seq = 0;

  /** El botón principal: con la vista que dice que sí, con motivo y sin uno en camino. */
  readonly puedeConfirmar = computed(() => !!this.vista()?.puede && this.motivo().trim().length > 0 && !this.enviando());

  pesos(n: number | string | null | undefined): string { return money(Number(n || 0)); }

  /** `fechaSugerida`: el siguiente día hábil, como en «Rebotó…»; `hoy`, el mínimo del calendario. */
  abrir(p: PagoQueNoEraSuSalida, fechaSugerida: string, hoy: string): void {
    this.disparador = (typeof document !== 'undefined' ? document.activeElement : null) as HTMLElement | null;
    // Reabrir el MISMO pago conserva lo escrito: un Esc no tira el motivo.
    if (this.pago()?.id !== p.id) this.motivo.set('');
    this.pago.set(p); this.fecha.set(fechaSugerida); this.hoy.set(hoy); this.error.set(null);
    this.visible.set(true);
    this.cargar(p);
  }

  alCerrar(): void {
    const d = this.disparador;
    setTimeout(() => { if (d && document.contains(d)) d.focus(); });
  }

  cargar(p: PagoQueNoEraSuSalida): void {
    const seq = ++this.seq;
    this.cargando.set(true); this.vista.set(null); this.error.set(null);
    this.http.get<PaymentCalendarNoEraEstaSalida>(`${this.base}/allocations/${p.id}/no-era-esta-salida`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (v) => { if (seq !== this.seq) return; this.vista.set(v); this.cargando.set(false); },
      error: (e) => { if (seq !== this.seq) return; this.error.set(this.motivoDe(e, 'revisar la salida del banco')); this.cargando.set(false); },
    });
  }

  async confirmar(): Promise<void> {
    const p = this.pago();
    // Un doble clic no manda dos: mientras va uno, no sale otro.
    if (!p || !this.puedeConfirmar()) return;
    const motivo = this.motivo().trim();
    const fecha = this.fecha();
    this.enviando.set(true); this.error.set(null);
    try {
      await firstValueFrom(this.http.post(`${this.base}/allocations/${p.id}/no-era-esta-salida`, { reason: motivo }));
    } catch (e) {
      this.enviando.set(false);
      this.error.set(this.motivoDe(e as ErrorHttpLike, 'regresar el pago'));
      // Lo que el servidor negó (Kepler, la salida) se vuelve a leer: el diálogo no se queda con un «sí» viejo.
      this.cargar(p);
      return;
    }
    let nuevoId: string | null = null;
    let noSeMovio: string | null = null;
    if (fecha) {
      try {
        const nuevo = await firstValueFrom(this.http.post<PaymentCalendarReprogramado | null>(`${this.base}/allocations/${p.id}/reprogramar`,
          { date: fecha, reason: 'otro', reason_detail: `No era esta salida: ${motivo}` }));
        nuevoId = nuevo?.id ?? null;
      } catch (e) {
        noSeMovio = motivoHttp(e as ErrorHttpLike, 'moverlo');
      }
    }
    this.enviando.set(false);
    this.motivo.set('');
    this.visible.set(false);
    this.regresado.emit({ id: p.id, titulo: p.titulo, fecha: noSeMovio ? null : (fecha || null), nuevoId, noSeMovio });
  }

  /** Sin red y sin permiso tienen su frase; lo demás, `motivoHttp`. */
  private motivoDe(err: { status?: number } | null | undefined, accion: string): string {
    const st = Number(err?.status ?? 0);
    if (st === 0) return `No se pudo ${accion}: no hay conexión. Revisa la red y reintenta.`;
    if (st === 403) return `No tienes permiso para ${accion}. Lo tiene Tesorería.`;
    return motivoHttp(err, accion);
  }
}
