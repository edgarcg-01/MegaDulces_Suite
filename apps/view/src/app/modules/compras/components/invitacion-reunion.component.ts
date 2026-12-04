import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { LIMITES_REUNION, type DetalleReunion } from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { descargarArchivo } from '../../../shared/util/descargar-archivo';
import { CitasProveedoresService } from '../citas-proveedores.service';
import { CORREO_FORMA } from '../citas-proveedores';
import { faltanEnPalabras, invitacionEnPalabras } from '../invitacion-reunion';

/**
 * `[PQ.3.12]` Compras › Proveedores › Citas › el detalle de una reunión › **Invitación por correo** (anexo C §9.5 y §10.26;
 * DC13, DC42, DC61–DC64).
 *
 * Diseño, por escrito ANTES de la plantilla (skill `diseno` §0b):
 *  1. **Qué ve, en qué orden.** Si la invitación llegó (a cuántas personas, cuándo, por qué cambio) o por qué no salió;
 *     a quién no le llega por no tener correo; y dos actos: «Agregar a mi calendario» (cualquiera que ve la reunión, sirve
 *     HOY sin correo, DC61) y «Mandar la invitación» (quien agenda).
 *  2. **Qué no ve.** Ningún correo (ni el de la gente ni el del proveedor: el de éste se ve en su renglón al editar), el
 *     error crudo del servidor de correo, la secuencia ni el UID del `.ics`.
 *  3. **Accesibilidad.** Todo en palabras (el porqué, a quién no le llega); botones que dicen lo que hacen; 44 px al dedo.
 *  4. **Ligas.** Si a MÍ no me llega por no tener correo, aquí mismo lo escribo (DC63): se guarda en mi usuario por la
 *     misma pantalla de avisos de Mesa de Servicio (una sola fuente), y la reunión se vuelve a leer.
 *  5. **¿Le toca?** Sí: la invitación es de la reunión (DC13). La conexión con Gmail no es de esta pantalla: si no sale,
 *     lo dice («lo arregla Sistemas»), nunca finge que avisó.
 *
 * Jerarquía (§Q.5): primario = si llegó o por qué no; secundario = a quién no le llega; terciario = los botones.
 */
@Component({
  selector: 'app-invitacion-reunion',
  standalone: true,
  imports: [FormsModule, ButtonModule, InputTextModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ir">
      <h3>Invitación por correo</h3>
      <!-- El estado se anuncia al cambiar (después de «Mandar la invitación» no se repite en un aviso aparte). -->
      <p class="ir-estado" role="status">{{ estado() }}</p>
      @if (faltan(); as f) { <p class="ir-sub">{{ f }}</p> }
      @if (noSePuede(); as n) { <p class="ir-sub">{{ n }}</p> }

      @if (yoSinCorreo()) {
        <div class="ir-correo">
          <label class="ir-label" for="ir-mi-correo">Tu correo, para que te lleguen las invitaciones y sus respuestas</label>
          <div class="ir-fila">
            <input pInputText id="ir-mi-correo" type="email" inputmode="email" [(ngModel)]="fCorreo" [maxlength]="limiteCorreo"
                   placeholder="nombre@megadulces.com.mx" autocomplete="email" />
            <button pButton type="button" class="p-button-sm p-button-outlined" (click)="guardarCorreo()" [disabled]="!fCorreo.trim() || guardando()">
              <span class="p-button-label">{{ guardando() ? 'Guardando…' : 'Guardar mi correo' }}</span>
            </button>
          </div>
        </div>
      }

      @if (abierta() || (puedeAgendar() && detalle().invitacion.se_puede_mandar)) {
        <div class="ir-acc">
          @if (abierta()) {
            <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" (click)="agregar()" [disabled]="bajando()">
              <span class="p-button-label">{{ bajando() ? 'Preparando…' : 'Agregar a mi calendario' }}</span>
            </button>
          }
          @if (puedeAgendar() && detalle().invitacion.se_puede_mandar) {
            <button pButton type="button" class="p-button-sm p-button-outlined" (click)="mandar()" [disabled]="guardando()">
              <span class="p-button-label">{{ guardando() ? 'Mandando…' : 'Mandar la invitación' }}</span>
            </button>
          }
        </div>
      }
      @if (aviso()) { <p class="ir-aviso" role="status">{{ aviso() }}</p> }
      @if (error()) { <p class="ir-error" role="alert">{{ error() }}</p> }
    </section>
  `,
  styles: [`
    :host { display: block; }
    .ir { display: flex; flex-direction: column; gap: var(--sp-2); }
    /* El mismo título que las demás secciones del detalle (Cuándo y dónde, Quién va, Acuerdos): el estilo del padre no
       entra a este componente (lo encontró la prueba visual). */
    .ir h3 {
      margin: 0; font-size: var(--fs-micro); font-weight: var(--fw-medium);
      text-transform: uppercase; letter-spacing: 0.06em; color: var(--fg-2);
    }
    .ir p { margin: 0; }
    .ir-estado { font-size: var(--fs-sm); color: var(--fg-1); }
    .ir-sub { font-size: var(--fs-xs); color: var(--fg-2); }
    .ir-label { font-size: var(--fs-sm); font-weight: var(--fw-medium); color: var(--fg-1); }
    .ir-correo { display: flex; flex-direction: column; gap: var(--sp-1); }
    .ir-fila { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
    .ir-fila input { flex: 1 1 14rem; min-width: 0; }
    .ir-acc { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .ir-aviso {
      padding: var(--sp-1) var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md);
      font-size: var(--fs-sm); color: var(--fg-1);
    }
    .ir-error {
      padding: var(--sp-1) var(--sp-2); border: 1px solid var(--bad-border); border-radius: var(--r-md);
      background: var(--bad-soft-bg); color: var(--bad-soft-fg); font-size: var(--fs-xs);
    }
    /* Táctil: objetivos de 44 px. */
    @media (pointer: coarse) {
      button[pButton], input[pInputText] { min-height: var(--tap-min, 44px); }
    }
  `],
})
export class InvitacionReunionComponent implements OnInit {
  private readonly api = inject(CitasProveedoresService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly detalle = input.required<DetalleReunion>();
  /** Quien agenda puede mandarla otra vez; cualquiera que ve la reunión la agrega a su calendario. */
  readonly puedeAgendar = input(false);
  /** Algo cambió (se mandó, o guardé mi correo): Citas vuelve a leer la reunión. */
  readonly cambio = output<void>();

  readonly limiteCorreo = LIMITES_REUNION.correo;
  /** Mi correo: `undefined` = no se sabe (cargando o no se pudo leer: no se pide); `''` = no tengo. */
  readonly miCorreo = signal<string | undefined>(undefined);
  readonly guardando = signal(false);
  readonly bajando = signal(false);
  readonly aviso = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  fCorreo = '';

  readonly estado = computed(() => invitacionEnPalabras(this.detalle().invitacion.ultima));
  /** Abierta y sin terminar: tiene sentido ponerla en el calendario (y mandarla). */
  readonly abierta = computed(() => ['por_confirmar', 'agendada', 'en_curso'].includes(this.detalle().reunion.situacion));
  /** A quién no le llega, sólo mientras está abierta: de una cancelada o realizada ya no le sirve a nadie. */
  readonly faltan = computed(() => (this.abierta() ? faltanEnPalabras(this.detalle().invitacion.sin_correo) : null));
  /** Por qué no se puede mandar, sólo a quien la mandaría y si sigue abierta (si no, el estado ya lo dice). */
  readonly noSePuede = computed(() => {
    const i = this.detalle().invitacion;
    return this.puedeAgendar() && this.abierta() && !i.se_puede_mandar && i.no_se_puede && !i.sin_correo.length ? i.no_se_puede : null;
  });
  /** Yo voy (o la organicé) y no tengo correo: se me pide aquí, una vez (DC63). */
  readonly yoSinCorreo = computed(() => {
    const yo = this.auth.user()?.sub;
    const r = this.detalle().reunion;
    const voy = !!yo && (r.organizer.user_id === yo || r.participants.some((p) => p.side === 'internal' && p.user_id === yo));
    return voy && this.abierta() && this.miCorreo() === '';
  });

  ngOnInit(): void {
    this.api.miCorreo().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => this.miCorreo.set((p?.email ?? '').trim()),
      error: () => this.miCorreo.set(undefined),
    });
  }

  /** «Agregar a mi calendario»: el `.ics` (sin correos) se descarga; el teléfono o la computadora lo abre en su calendario. */
  agregar(): void {
    if (this.bajando()) return;
    const r = this.detalle().reunion;
    this.bajando.set(true);
    this.error.set(null);
    this.api.calendario(r.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (blob) => {
        this.bajando.set(false);
        descargarArchivo(blob, `reunion-${r.date}.ics`);
        this.aviso.set('Se descargó la reunión: ábrela y tu calendario (Google, Outlook o el del teléfono) la agrega.');
      },
      error: (e) => { this.bajando.set(false); this.error.set(motivoHttp(e, 'preparar la reunión para tu calendario')); },
    });
  }

  /**
   * «Mandar la invitación» otra vez (p. ej. después de que alguien registró su correo). Lo que pasó lo dice el estado, que
   * se vuelve a leer con la reunión y se anuncia (`role="status"`): un aviso aparte decía lo mismo dos veces.
   */
  mandar(): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.error.set(null);
    this.aviso.set(null);
    this.api.mandarInvitacion(this.detalle().reunion.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.guardando.set(false); this.cambio.emit(); },
      error: (e) => { this.guardando.set(false); this.error.set(motivoHttp(e, 'mandar la invitación')); },
    });
  }

  guardarCorreo(): void {
    const c = this.fCorreo.trim().toLowerCase();
    if (!c || this.guardando()) return;
    if (!CORREO_FORMA.test(c)) { this.error.set('Tu correo no tiene la forma nombre@dominio.mx.'); return; }
    this.guardando.set(true);
    this.error.set(null);
    this.api.guardarMiCorreo(c).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => {
        this.guardando.set(false);
        this.miCorreo.set((p?.email ?? c).trim());
        this.aviso.set('Tu correo quedó guardado: desde ahora te llegan las invitaciones. Si quieres esta, «Mandar la invitación».');
        this.cambio.emit();
      },
      error: (e) => { this.guardando.set(false); this.error.set(motivoHttp(e, 'guardar tu correo')); },
    });
  }
}
