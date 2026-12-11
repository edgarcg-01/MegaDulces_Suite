import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import { CANCELACION_MOTIVO_MAX, CANCELACION_MOTIVO_MIN, motivoDeCancelacion, type CancelacionDecidida, type CancelacionPedida } from '@megadulces/contracts';
import { ComprobacionesService, type ValeGasto } from '../comprobaciones.service';
import { money } from '../../../shared/util';
import { motivoDeFalla } from './cancelacion-solicitud.ayudas';

/**
 * `[PGP.122.23]` **Cancelar la solicitud (o pedir que la cancelen), con su motivo.** Lo abre «Mis gastos» desde el panel
 * del vale. La puerta la decide el servidor (`cancelacion.camino`): sin firmar se cancela al confirmar; firmada queda
 * pedida y la autoriza quien firma gastos. El motivo tiene la MISMA regla que el servidor (`motivoDeCancelacion`).
 *
 * DS76 (`modo = quien_autoriza`): lo abre Aprobación para que quien autoriza la cancele en el acto, firmada o no; a
 * quien la pidió le llega el aviso. Es el mismo diálogo para que el motivo tenga la misma regla y la misma forma.
 *
 * Sin cierre implícito: Esc o la X tirando un motivo escrito es la pérdida silenciosa que DESIGN.md §8 prohíbe.
 */
@Component({
  selector: 'app-cancelar-solicitud-dialog',
  standalone: true,
  imports: [ButtonModule, DialogModule, TextareaModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog [visible]="open()" [modal]="true" [closable]="false" [closeOnEscape]="false" [draggable]="false"
              [style]="{ width: '32rem', maxWidth: '95vw' }" [header]="titulo()">
      @if (vale(); as v) {
        <div class="cs-form" [attr.aria-busy]="enviando() || null">
          <p class="cs-vale">
            <span class="cs-mono">{{ v.folio_solicitud || 'sin folio' }}</span> · {{ v.proveedor || 'sin proveedor' }}
            · <span class="cs-mono">{{ money(v.importe) }}</span> con IVA
          </p>
          <p class="cs-que">{{ queva() }}</p>
          @if (v.cancelacion?.aviso; as a) { <p class="cs-aviso"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ a }}</p> }

          <div class="cs-f">
            <label for="cs-motivo" class="cs-lbl">Motivo</label>
            <textarea pTextarea id="cs-motivo" rows="3" [attr.maxlength]="max" [value]="motivo()" class="cs-txt"
                      (input)="motivo.set($any($event.target).value)" (blur)="tocado.set(true)"
                      [attr.aria-invalid]="corto() ? true : null"
                      [attr.aria-describedby]="corto() ? 'cs-ayuda cs-err' : 'cs-ayuda'"
                      placeholder="Ej. el viaje se canceló y ya no se compra"></textarea>
            <small id="cs-ayuda" class="cs-ayuda">Al menos {{ min }} caracteres. Lo lee quien revise el gasto.</small>
            @if (corto()) { <small id="cs-err" class="cs-err" role="alert">Faltan {{ faltan() }} caracteres.</small> }
          </div>
          @if (error()) { <div class="cs-err cs-err-caja" role="alert">{{ error() }}</div> }
        </div>
      }

      <ng-template #footer>
        @if (confirmarSalir()) {
          <span class="cs-confirm">Hay un motivo escrito. ¿Descartarlo?</span>
          <button pButton type="button" class="p-button-text" (click)="confirmarSalir.set(false)">Seguir</button>
          <button pButton type="button" class="p-button-text p-button-danger" (click)="cerrar()">Descartar</button>
        } @else {
          <button pButton type="button" class="p-button-text" [disabled]="enviando()" (click)="pedirSalir()">No cancelar</button>
          <!-- No se bloquea por validación: al apretar con el motivo corto, se dice qué falta (y el servidor dice lo mismo). -->
          <button pButton type="button" class="p-button-danger" [loading]="enviando()" [disabled]="enviando()" (click)="enviar()">
            {{ boton() }} · {{ money(vale()?.importe) }}<span class="cs-sr"> de la solicitud {{ vale()?.folio_solicitud || 'sin folio' }}</span>
          </button>
        }
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .cs-form { display: flex; flex-direction: column; gap: var(--sp-3); }
    .cs-vale { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .cs-que { margin: 0; font-size: var(--fs-sm); color: var(--fg-2); }
    .cs-aviso { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); display: flex; gap: var(--sp-2); align-items: baseline; }
    .cs-mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .cs-f { display: flex; flex-direction: column; gap: var(--sp-1); }
    .cs-lbl { font-size: var(--fs-sm); font-weight: var(--fw-medium); color: var(--fg-1); }
    .cs-txt { width: 100%; font-size: var(--fs-sm); }
    .cs-ayuda { font-size: var(--fs-xs); color: var(--fg-3); }
    .cs-err { font-size: var(--fs-xs); color: var(--bad-fg); }
    .cs-err-caja { padding: var(--sp-2) var(--sp-3); font-size: var(--fs-sm); border: 1px solid var(--border-color); border-radius: var(--r-sm); }
    .cs-confirm { margin-right: auto; font-size: var(--fs-sm); color: var(--fg-2); }
    .cs-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  `],
})
export class CancelarSolicitudDialogComponent {
  private readonly svc = inject(ComprobacionesService);
  private readonly destroyRef = inject(DestroyRef);

  readonly open = model(false);
  /** El vale cuya solicitud se cancela; trae `cancelacion` (lo manda `/mine`). */
  readonly vale = input<ValeGasto | null>(null);
  /** Quedó cancelada o pedida: la página vuelve a pedir la lista. */
  readonly hecho = output<CancelacionPedida>();
  /** DS76: quién la cancela. `quien_pidio` = «Mis gastos»; `quien_autoriza` = Aprobación (en el acto, avisa a quien la pidió). */
  readonly modo = input<'quien_pidio' | 'quien_autoriza'>('quien_pidio');
  /** DS76: la canceló quien autoriza; la página dice lo que pasó y vuelve a pedir la bandeja. */
  readonly cancelada = output<CancelacionDecidida>();

  readonly min = CANCELACION_MOTIVO_MIN;
  readonly max = CANCELACION_MOTIVO_MAX;
  readonly money = (v: number | string | null | undefined) => money(Number(v ?? 0) || 0);

  readonly motivo = signal('');
  readonly tocado = signal(false);
  readonly enviando = signal(false);
  readonly error = signal('');
  readonly confirmarSalir = signal(false);

  private readonly autoriza = computed(() => this.modo() === 'quien_autoriza');
  private readonly automatica = computed(() => this.autoriza() || this.vale()?.cancelacion?.camino === 'automatica');
  readonly titulo = computed(() => (this.automatica() ? 'Cancelar solicitud' : 'Pedir cancelación'));
  readonly boton = computed(() => (this.automatica() ? 'Cancelar solicitud' : 'Pedir cancelación'));
  /** Qué pasa al confirmar, en una línea. */
  readonly queva = computed(() => {
    if (this.autoriza()) {
      const folio = String(this.vale()?.folio_solicitud ?? '').trim();
      return folio
        ? `Ya está firmada: se cancela al confirmar, también en Kepler (${folio}), y le avisamos a quien la pidió.`
        : 'Nadie la ha firmado: se cancela al confirmar y le avisamos a quien la pidió.';
    }
    return this.automatica()
      ? 'Nadie la ha firmado: se cancela al confirmar.'
      : 'Ya está firmada: la cancela quien autoriza gastos, y te avisa.';
  });
  /** El error del motivo, sólo después de tocar el campo o de intentar mandar. */
  readonly corto = computed(() => this.tocado() && !motivoDeCancelacion(this.motivo()).ok);
  /** Con los espacios como los cuenta el servidor. */
  readonly faltan = computed(() => Math.max(0, this.min - this.motivo().trim().replace(/\s+/g, ' ').length));

  constructor() {
    // Al abrir OTRO vale, lo escrito para el anterior no se arrastra.
    effect(() => { this.vale(); this.limpiar(); }, { allowSignalWrites: true });
  }

  pedirSalir(): void {
    if (this.motivo().trim()) { this.confirmarSalir.set(true); return; }
    this.cerrar();
  }

  cerrar(): void { this.open.set(false); this.limpiar(); }

  private limpiar(): void {
    this.motivo.set(''); this.tocado.set(false); this.enviando.set(false); this.error.set(''); this.confirmarSalir.set(false);
  }

  enviar(): void {
    const v = this.vale();
    if (!v || this.enviando()) return;
    this.tocado.set(true);
    const m = motivoDeCancelacion(this.motivo());
    if (!m.ok) { (document.getElementById('cs-motivo') as HTMLTextAreaElement | null)?.focus(); return; }
    // Idempotencia visual: se apaga en el primer clic, antes de esperar respuesta.
    this.enviando.set(true);
    this.error.set('');
    const fallo = (e: unknown) => { this.enviando.set(false); this.error.set(motivoDeFalla(e, 'cancelar la solicitud')); };
    if (this.autoriza()) {
      this.svc.cancelarDesdeAprobacion(v.id, m.motivo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => { this.enviando.set(false); this.cancelada.emit(r); this.cerrar(); },
        error: fallo,
      });
      return;
    }
    this.svc.pedirCancelacion(v.id, m.motivo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.enviando.set(false); this.hecho.emit(r); this.cerrar(); },
      error: fallo,
    });
  }
}
