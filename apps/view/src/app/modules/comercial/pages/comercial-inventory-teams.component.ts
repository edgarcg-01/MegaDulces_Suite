import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * Fase PA.3 — «Equipos por pasillo». **Retirada como repartidor (`[ICR.T0]`, 2026-12-01).**
 *
 * El trabajo del conteo lo reparte la cola de anaqueles (`[ICR.M8b]`, decisión de Edgar en el
 * piloto): cada persona recibe su anaquel al contar, y quién tiene qué se ve en la supervisión
 * del folio (`[ICR.M54]`). Este tablero era un segundo repartidor sobre el catálogo muerto
 * (`warehouse_aisles`); revivirlo sobre los racks reales encendía el candado PA.4b y le daba 403
 * a quien contaba en SU propio anaquel. El servidor ya responde 409 a «generar» y «aplicar».
 *
 * La ruta se conserva porque hay enlaces y marcadores viejos que llegan acá. Las cinco preguntas
 * (skill `diseno` §0b):
 *  1. **Qué ve y en qué orden:** que aquí ya no se reparte, por qué en una línea, y el botón
 *     que lo lleva a donde SÍ puede agregar personas: la lista de folios (botón «Asignar» de la
 *     fila), que pide ASIGNAR como esta ruta. La supervisión del folio pide SUPERVISAR: se ofrece
 *     sólo a quien la tiene — mandar ahí a un encargado con sólo ASIGNAR era un callejón (403).
 *  2. **Qué no ve:** la cuadrícula de pasillos, los selectores de personas y «Auto-generar»: ya no
 *     deciden nada, y una pantalla que ofrece una acción que el servidor rechaza miente.
 *  3. **Accesibilidad:** una acción principal, primera en el orden del teclado; el texto no
 *     depende del color. A un toque de donde se agregan personas.
 *  4. **Ligas:** la lista de folios (`/almacen/inventory/sessions`), donde vive el diálogo
 *     «Asignar»; y, para quien supervisa, el detalle del folio con el tablero de la cola.
 *  5. **¿Le toca?** No: el reparto vive en la cola. Esta pantalla sólo redirige.
 */
@Component({
  selector: 'app-comercial-inventory-teams',
  standalone: true,
  imports: [RouterModule, ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page tm-page">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Reparto del conteo</h1>
        </div>
      </header>

      <section class="tm-aviso" aria-labelledby="tm-aviso-titulo">
        <h2 id="tm-aviso-titulo">El reparto lo hace la cola de anaqueles</h2>
        <p>Cada persona recibe su anaquel al contar. Aquí ya no se arman equipos: las personas se agregan al folio en la lista de folios, con el botón «Asignar» de su fila.</p>
        <div class="tm-acciones">
          <a pButton [routerLink]="['/almacen/inventory/sessions']">
            <span class="p-button-label">Ir a la lista de folios</span>
            <span class="p-button-icon p-button-icon-right pi pi-arrow-right" aria-hidden="true"></span>
          </a>
          @if (puedeSupervisar()) {
            <a pButton [text]="true" severity="secondary" [routerLink]="['/almacen/inventory/sessions', countId]">
              <span class="p-button-label">Supervisión del folio</span>
            </a>
          }
        </div>
      </section>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .tm-aviso {
      max-width: 40rem; padding: var(--sp-5, 1.25rem); margin-top: var(--sp-2, .5rem);
      background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-lg);
    }
    .tm-aviso h2 { margin: 0 0 var(--sp-2, .5rem); font-size: var(--fs-h3); font-weight: 700; color: var(--text-main); }
    .tm-aviso p { margin: 0 0 var(--sp-4, 1rem); font-size: var(--fs-body); line-height: 1.5; color: var(--text-muted); }
    .tm-acciones { display: flex; flex-wrap: wrap; gap: var(--sp-2, .5rem); }
  `],
})
export class ComercialInventoryTeamsComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  readonly countId = this.route.snapshot.paramMap.get('id') ?? '';
  /** Se lee del mapa de permisos (no del rol), como la lista de folios: un permiso por persona cuenta igual. */
  readonly puedeSupervisar = computed(
    () => this.auth.user()?.permissions?.[Permission.COMMERCIAL_INVENTORY_SUPERVISAR] === true,
  );
}
