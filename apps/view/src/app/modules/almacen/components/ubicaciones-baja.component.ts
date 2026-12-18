import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import { MessageService } from 'primeng/api';
import { LOCATION_MOTIVO_MAX, type SetLocationEstadoResult } from '@megadulces/contracts';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';
import { motivoHttp, type ErrorHttpLike } from '../shared/http-motivo';
import {
  avisoDeLaBaja, contarElAlta, contarLaBaja, cuerpo, fraseDeLaCuenta, fraseDelAlta, loQueSeBorra,
  nombreDelAlcance, porQueNoSePuede, porQueNoSePuedeAlta,
  type Alcance, type UbicacionDelAlcance,
} from './ubicaciones-baja.logica';

/**
 * `[UB.VN.9]` **Dar de baja lo que no existe en el piso**, desde donde se ve el error: el nivel
 * abierto en Contenido y el rack en el Mapa. Una sola pieza para los dos (ley 9).
 *
 * Las cinco preguntas, contestadas antes de escribirlo:
 *
 * 1. **Qué ve al entrar, y en qué orden.** Primero la cuenta por delante —cuántas caen, cuántas
 *    traen producto y qué se pierde—, porque es lo que decide si sigue. Después el motivo. El
 *    botón al final.
 * 2. **Qué NO ve.** Ni el id de la ubicación, ni el estado interno, ni la lista completa de
 *    niveles cuando son muchos: la cuenta ya lo dice.
 * 3. **Accesibilidad.** El motivo es un campo de texto con su ayuda ligada (`aria-describedby`),
 *    que dice **por qué** todavía no se puede y cuántos caracteres faltan — no un botón apagado y
 *    mudo. Se cierra con `Esc` y se opera sin mouse.
 * 4. **Ligada a otro proceso.** Sí: la revisión del mapa (`[ICR.Z0.2]`) da de baja un rack dentro
 *    de un recorrido completo. Esto es la acción suelta, con la misma regla del servidor.
 * 5. **Le toca a esta pieza.** Sí: el acto es uno solo y el alcance cambia, así que cambia el
 *    parámetro, no la pantalla.
 *
 * ⛔ **La destructiva se distingue de la navegación**: va en rojo, con su propio renglón, y es la
 * única del diálogo. ⛔ Y el botón de después dice «Volver a darlas de alta», no «Deshacer»:
 * devuelve el LUGAR, no el CONTENIDO.
 *
 * ---
 *
 * `[UB.VN.12]` **Y el alta, para la que no hay vuelta inmediata.** Hasta hoy reactivar sólo existía
 * en la barra de deshacer, que vive mientras la pantalla no se recarga: una ubicación que dio de
 * baja otra persona, o uno mismo la semana pasada, **no tenía salida en ninguna pantalla** y se
 * reactivaba por SQL. Eso es un estado sin salida (ley 3). El servidor ya aceptaba `activa` desde
 * `[UB.VN.3]`; lo que faltaba era la puerta. La misma pieza hace los dos actos (ley 9): cambia el
 * parámetro, no la pantalla.
 *
 * — *Medido en prod el 2026-12-18: **34 ubicaciones** dadas de baja sin forma de volver — 24 en La
 * Piedad Abastos, 9 en el pasillo H de Padre Hidalgo y 1 en su bodega.*
 *
 * ⛔ **El alta BORRA el motivo** (`motivo_estado` vuelve a `null`) y **no hay tabla de historial**:
 * el diálogo lo nombra entero antes de confirmar, porque es la última vez que alguien lo puede
 * leer. Y no se pinta en rojo: devuelve un lugar, no lo quita.
 */
@Component({
  selector: 'app-ubicaciones-baja',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, DialogModule, TextareaModule],
  template: `
    <p-dialog [visible]="!!alcance()" (visibleChange)="!$event && cerrar()" [modal]="true"
      [style]="{ width: '480px' }" [header]="(esAlta() ? 'Dar de alta ' : 'Dar de baja ') + donde()" [dismissableMask]="!guardando()">
      @if (alcance() && esAlta()) {
        <!-- [UB.VN.12] El alta. Mismo orden que la baja: primero la cuenta, que es lo que decide. -->
        <div class="ubb">
          <p class="ubb-cuenta">{{ fraseAlta() }}</p>
          <!--
            ⛔ Lo que se borra, con cada razón escrita entera. El servidor pone el motivo en nulo
            y NO hay historial: después de confirmar, esto no existe en ningún lado.
          -->
          @if (borra(); as b) {
            <p class="ubb-ayuda ubb-bad">{{ b }}</p>
          }
          @if (error(); as e) { <p class="ubb-error" role="alert">{{ e }}</p> }
        </div>
      }
      @if (alcance() && !esAlta()) {
        <div class="ubb">
          <!-- 1 · La cuenta por delante: lo primero, porque es lo que decide si sigue. -->
          <p class="ubb-cuenta" [class.ubb-pierde]="cuenta().conProducto > 0">{{ frase() }}</p>

          @if (cuenta().caen) {
            <!-- 2 · Por qué. Queda escrito en la ubicación y se lee después en el mapa. -->
            <label class="ubb-field" for="ubb-motivo">Por qué se dan de baja
              <textarea pTextarea id="ubb-motivo" name="motivo" rows="2" [maxlength]="MOTIVO_MAX"
                aria-describedby="ubb-ayuda" [disabled]="guardando()"
                placeholder="No existe en el piso: se tiró el anaquel"
                [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"></textarea>
            </label>
            <!-- La ayuda dice POR QUÉ no se puede, no sólo que no se puede. -->
            <p id="ubb-ayuda" class="ubb-ayuda" [class.ubb-bad]="!!falta()" aria-live="polite">
              {{ falta() ?? 'Queda escrito en cada ubicación, con tu nombre y la fecha.' }}
            </p>
          }

          @if (error(); as e) { <p class="ubb-error" role="alert">{{ e }}</p> }
        </div>
      }

      <ng-template #footer>
        <button pButton type="button" [text]="true" severity="secondary" (click)="cerrar()" [disabled]="guardando()">
          <span class="p-button-label">Cancelar</span>
        </button>
        @if (esAlta()) {
          <!-- [UB.VN.12] Devuelve un lugar: NO va en rojo. Lo irreversible (el motivo) ya está dicho arriba. -->
          <button pButton type="button" (click)="confirmarAlta()"
            [disabled]="!!faltaAlta() || guardando()" [attr.aria-disabled]="!!faltaAlta() || guardando()">
            <span class="p-button-label">{{ guardando() ? 'Dando de alta…' : 'Dar de alta' }}</span>
          </button>
        } @else {
          <!-- ⛔ La única destructiva del diálogo, en rojo y separada de la navegación. -->
          <button pButton type="button" severity="danger" (click)="confirmar()"
            [disabled]="!!falta() || guardando()" [attr.aria-disabled]="!!falta() || guardando()">
            <span class="p-button-label">{{ guardando() ? 'Dando de baja…' : 'Dar de baja' }}</span>
          </button>
        }
      </ng-template>
    </p-dialog>

    <!--
      [UB.VN.9] La vuelta atras. Va aca y no en un aviso porque el p-toast de esta app NO pinta
      botones: un mensaje con «Volver a darlas de alta» dentro de un toast habria prometido una
      accion que nunca aparece. Esto es una barra de verdad, con foco y teclado.
    -->
    @if (vuelta(); as v) {
      <div class="ubb-bar" role="status">
        <div class="ubb-bar-txt">
          <strong>{{ v.titulo }}</strong>
          <span class="ubb-bar-sub">{{ v.detalle }}</span>
        </div>
        <div class="ubb-bar-acts">
          <button pButton type="button" size="small" [outlined]="true" (click)="volverAAlta(v.alcance)" [disabled]="reponiendo()">
            <span class="p-button-label">{{ reponiendo() ? 'Dando de alta…' : v.accion }}</span>
          </button>
          <button pButton type="button" size="small" [text]="true" severity="secondary" (click)="vuelta.set(null)" aria-label="Cerrar el aviso">
            <span class="pi pi-times" aria-hidden="true"></span>
          </button>
        </div>
      </div>
    }
  `,
  styles: [`
    .ubb { display: grid; gap: .75rem; }
    .ubb-cuenta { margin: 0; font-size: var(--fs-md, .95rem); color: var(--text-color); }
    .ubb-pierde { font-weight: 600; }
    .ubb-field { display: grid; gap: .3rem; font-size: var(--fs-sm, .85rem); color: var(--text-muted); }
    .ubb-field textarea { width: 100%; resize: vertical; }
    .ubb-ayuda { margin: 0; font-size: var(--fs-xs, .75rem); color: var(--text-muted); }
    .ubb-bad { color: var(--bad-soft-fg, var(--red-700)); }
    .ubb-error { margin: 0; font-size: var(--fs-sm, .85rem); color: var(--bad-soft-fg, var(--red-700)); }
    /* La vuelta atras: visible sin tapar el trabajo, y alcanzable con teclado. */
    .ubb-bar { position: fixed; left: 50%; transform: translateX(-50%); bottom: 1.25rem; z-index: 1200;
      display: flex; align-items: center; gap: 1rem; max-width: min(92vw, 640px);
      padding: .7rem .9rem; border-radius: var(--r-md, 8px);
      background: var(--surface-overlay, var(--surface-card)); border: 1px solid var(--surface-border);
      box-shadow: var(--shadow-3, 0 6px 24px rgb(0 0 0 / 18%)); }
    .ubb-bar-txt { display: grid; gap: .15rem; min-width: 0; }
    .ubb-bar-txt strong { font-size: var(--fs-sm, .85rem); }
    .ubb-bar-sub { font-size: var(--fs-xs, .75rem); color: var(--text-muted); }
    .ubb-bar-acts { display: flex; align-items: center; gap: .35rem; margin-left: auto; }
    @media (max-width: 30rem) { .ubb-bar { left: .5rem; right: .5rem; transform: none; max-width: none; flex-wrap: wrap; } }
  `],
})
export class UbicacionesBajaComponent {
  private readonly svc = inject(AlmacenUbicacionesCatalogoService);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);

  readonly MOTIVO_MAX = LOCATION_MOTIVO_MAX;

  /** El almacén. Sin él no se puede escribir nada. */
  readonly warehouseId = input.required<string>();
  /** Qué se da de baja. `null` cierra el diálogo. */
  readonly alcance = input<Alcance | null>(null);
  /** Las ubicaciones del alcance, para contar sin preguntarle al servidor. */
  readonly ubicaciones = input<readonly UbicacionDelAlcance[]>([]);
  /**
   * `[UB.VN.12]` Qué acto es. `baja` por omisión para que todo lo que ya la usaba siga igual sin
   * tocarse: el modo nuevo se pide, no se hereda.
   */
  readonly accion = input<'baja' | 'alta'>('baja');

  readonly cerrado = output<void>();
  /** Algo cambió en el servidor: la pantalla que la usa vuelve a leer. */
  readonly cambio = output<SetLocationEstadoResult>();

  readonly motivo = signal('');
  readonly guardando = signal(false);
  readonly reponiendo = signal(false);
  /** Lo que se acaba de dar de baja, para poder volver a darlo de alta. */
  readonly vuelta = signal<{ titulo: string; detalle: string; accion: string; alcance: Alcance } | null>(null);
  readonly error = signal<string | null>(null);

  readonly donde = computed(() => { const a = this.alcance(); return a ? nombreDelAlcance(a) : ''; });
  readonly cuenta = computed(() => contarLaBaja(this.ubicaciones()));
  readonly frase = computed(() => fraseDeLaCuenta(this.cuenta(), this.donde()));
  readonly falta = computed(() => porQueNoSePuede(this.cuenta(), this.motivo()));

  /** `[UB.VN.12]` Lo del alta, aparte de lo de la baja: dos actos, dos cuentas, una sola pieza. */
  readonly esAlta = computed(() => this.accion() === 'alta');
  readonly cuentaAlta = computed(() => contarElAlta(this.ubicaciones()));
  readonly fraseAlta = computed(() => fraseDelAlta(this.cuentaAlta(), this.donde()));
  readonly borra = computed(() => loQueSeBorra(this.cuentaAlta()));
  readonly faltaAlta = computed(() => porQueNoSePuedeAlta(this.cuentaAlta()));

  cerrar(): void {
    if (this.guardando()) return;
    this.motivo.set(''); this.error.set(null);
    this.cerrado.emit();
  }

  confirmar(): void {
    const a = this.alcance();
    if (!a || this.falta() || this.guardando()) return;
    const donde = this.donde();
    this.guardando.set(true); this.error.set(null);
    this.svc.setEstado(cuerpo(this.warehouseId(), a, 'baja', this.motivo()))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.guardando.set(false);
          const aviso = avisoDeLaBaja(r, donde);
          this.toast.add({ severity: 'success', summary: aviso.titulo, detail: aviso.detalle, life: 12000 });
          this.cambio.emit(r);
          this.motivo.set('');
          this.cerrado.emit();
          this.vuelta.set(aviso.accion ? { titulo: aviso.titulo, detalle: aviso.detalle, accion: aviso.accion, alcance: a } : null);
        },
        error: (e) => {
          this.guardando.set(false);
          this.error.set(this.enPalabras(e, 'dar de baja las ubicaciones'));
        },
      });
  }

  /**
   * `[UB.VN.12]` El alta pedida desde el mapa, sobre algo que YA estaba de baja. Cierra el diálogo
   * en cuanto el servidor contesta y deja que la pantalla vuelva a leer: la barra de deshacer no
   * aplica acá, porque lo que se deshace es la baja, y para volver a bajarla está su propio botón.
   */
  confirmarAlta(): void {
    const a = this.alcance();
    if (!a || this.faltaAlta() || this.guardando()) return;
    this.guardando.set(true); this.error.set(null);
    this.svc.setEstado(cuerpo(this.warehouseId(), a, 'activa'))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.guardando.set(false);
          this.toast.add({
            severity: 'success',
            summary: r.cambiadas === 1 ? '1 ubicación de alta otra vez' : `${r.cambiadas} ubicaciones de alta otra vez`,
            detail: 'Los lugares volvieron vacíos: lo que tenían asignado no regresa.',
            life: 10000,
          });
          this.cambio.emit(r);
          this.cerrado.emit();
        },
        error: (e) => {
          this.guardando.set(false);
          this.error.set(this.enPalabras(e, 'volver a darlas de alta'));
        },
      });
  }

  /** `[UB.VN.9]` La vuelta atras: devuelve el LUGAR, no el CONTENIDO, y el boton lo dice. */
  volverAAlta(a: Alcance): void {
    if (this.reponiendo()) return;
    this.reponiendo.set(true);
    this.svc.setEstado(cuerpo(this.warehouseId(), a, 'activa'))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.reponiendo.set(false);
          this.vuelta.set(null);
          this.toast.add({
            severity: 'success',
            summary: r.cambiadas === 1 ? '1 ubicación de alta otra vez' : `${r.cambiadas} ubicaciones de alta otra vez`,
            detail: 'Los lugares volvieron vacíos: lo que tenían asignado no regresa.',
            life: 10000,
          });
          this.cambio.emit(r);
        },
        error: (e) => {
          this.reponiendo.set(false);
          this.toast.add({ severity: 'error', summary: 'No se pudo volver a dar de alta', detail: this.enPalabras(e, 'volver a darlas de alta'), life: 10000 });
        },
      });
  }

  /**
   * Por qué falló, en palabras. Lo traduce `motivoHttp`, la pieza del módulo, que distingue «la
   * petición no llegó» de «el servidor falló» y lee las dos formas del cuerpo. Para 409 devuelve
   * el mensaje del servidor tal cual, que es justo donde viven las dos negativas de la baja.
   *
   * El 403 va aparte: `motivoHttp` nombra los permisos de inventario (asignar layout, recibir) y
   * esta acción pide otro — mandar a pedir la llave equivocada es peor que no decir cuál.
   */
  private enPalabras(e: unknown, accion: string): string {
    const err = e as ErrorHttpLike;
    if (Number(err?.status ?? 0) === 403) {
      return `No tienes el permiso de gestionar ubicaciones de este almacén, que es el que pide ${accion}. Pídeselo a un administrador.`;
    }
    return motivoHttp(err, accion);
  }
}
