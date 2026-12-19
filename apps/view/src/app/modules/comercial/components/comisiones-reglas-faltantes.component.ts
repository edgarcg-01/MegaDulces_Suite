import { ChangeDetectionStrategy, Component, Injectable, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { DefinicionVista } from '@megadulces/contracts';
import { temasDeVista, textoTema, type TemaDefinicion } from '../pages/comisiones-definiciones.util';
import { ComercialService } from '../comercial.service';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { motivoComisiones } from '../pages/comisiones-comun';

/**
 * `[DP.3.2]` Las reglas que el cálculo todavía no aplica, en la pantalla donde pesan (D2/D4 de la
 * fase DP). Era un `ng-template` de `comercial-comisiones.component.ts`; al partir la pantalla por
 * acto (`[RD.C3.1]`) cada una lo pinta con su vista.
 *
 * Texto neutro: 15 avisos de color iguales no distinguían nada (DP.UI.2). Si la lectura falla se
 * DECLARA: su silencio se leería como «no falta nada». `null` = todavía no se leyó: no se pinta
 * nada, porque «no falta ninguna regla» sólo se puede afirmar con la lista en la mano.
 */
@Injectable()
export class ComisionesDefinicionesStore {
  private readonly api = inject(ComercialService);
  readonly definiciones = signal<DefinicionVista[] | null>(null);
  readonly err = signal<string | null>(null);
  private pedido = false;

  /** Una lectura por pantalla, aunque la pieza se destruya y se vuelva a crear. */
  cargar(): void {
    if (this.pedido) return;
    this.pedido = true;
    this.api.commissionDefiniciones().subscribe({
      next: (d) => { this.definiciones.set(d); this.err.set(null); },
      error: (e) => this.err.set(motivoComisiones(e, 'leer qué reglas de la nómina faltan definir')),
    });
  }
}

/**
 * ⚠️ La lectura vive en `ComisionesDefinicionesStore`, que PROVEE CADA PÁGINA (`providers`), no
 * en esta pieza: en la quincena va dentro de la corrida elegida y se destruye en cada clic. Con la
 * lectura aquí adentro, cada clic pedía otra vez y el bloque parpadeaba (revisión del corte).
 */
@Component({
  selector: 'app-comisiones-reglas-faltantes',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../pages/comisiones.css',
  template: `
    @if (err(); as e) {
      <p class="cm-muted cm-micro">{{ e }}</p>
    } @else if (temas().length) {
      <section class="cm-reglas" aria-label="Reglas que el cálculo todavía no aplica">
        <p class="cm-eyebrow">Lo que el cálculo todavía no aplica</p>
        <ul>
          @for (t of temas(); track t.tema) {
            <li><span class="cm-reglas-tema">{{ t.etiqueta }}</span> · {{ textoTema(t) }}</li>
          }
        </ul>
        @if (puedeAbrir()) {
          <a routerLink="/admin/definiciones" class="cm-reglas-link">Ver las preguntas</a>
        }
      </section>
    }
  `,
})
export class ComisionesReglasFaltantesComponent {
  private readonly store = inject(ComisionesDefinicionesStore);
  private readonly perms = inject(PermissionsService);
  private readonly auth = inject(AuthService);

  /** La vista de `comisiones-definiciones.util.ts`: `quincena`, `padron` o `bonos`. */
  readonly vista = input.required<string>();

  private readonly definiciones = this.store.definiciones;
  readonly err = this.store.err;
  readonly textoTema = textoTema;

  readonly temas = computed<TemaDefinicion[]>(() =>
    temasDeVista(this.definiciones() ?? [], this.vista(), this.auth.user()?.sub ?? null));

  /** El enlace sólo a quien la pantalla de definiciones le muestra algo: quien ve todas, o el
   *  dueño de alguna de estas (su bandeja). A los demás, el nombre del dueño basta. */
  readonly puedeAbrir = computed(() => {
    if (this.perms.has(Permission.DEFINICIONES_VER) || this.perms.has(Permission.DEFINICIONES_GESTIONAR)) return true;
    return this.perms.has(Permission.DEFINICIONES_CONTESTAR) && this.temas().some((t) => t.mias);
  });

  constructor() { this.store.cargar(); }
}
