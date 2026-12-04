import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import { irConservandoPanel } from '../../core/panel/ir-conservando-panel';
import { SegmentedComponent } from '../../shared/components/segmented/segmented.component';
import { AuthService } from '../../core/services/auth.service';
import { PermissionsService } from '../../core/services/permissions.service';
import { Permission } from '../../core/constants/permissions';

/**
 * Selector de vista de **Cartera** — las dos mitades del mismo oficio bajo un solo control.
 *
 *   · **Por cliente** (`/finanzas/cartera`)     — lo que te DEBEN, por quién: saldo, aging, y
 *     las aplicaciones de cada factura (cobros, notas de crédito, devoluciones).
 *   · **Por día**     (`/finanzas/cartera/dia`) — `[CXC.26]` lo MISMO, por cuándo: quiénes deben
 *     cada día y qué día toca cobrar. Mismo permiso y mismo dato que la anterior.
 *   · **Cobranza**    (`/finanzas/cobranza`)    — lo que te PAGARON: la ficha de depósito
 *     adjunta a cada cobro de Kepler, con su cuadre por OCR.
 *
 * ⛔ CADA SEGMENTO SE GATEA CON SU PROPIO PERMISO, y no es celo de más: las dos rutas
 * nacieron con permisos DISTINTOS (`FINANCE_RECEIVABLES_VER` y `FINANCE_COLLECTIONS_VER`)
 * y siguen así. Un contenedor con un guard único le habría enseñado a alguien la pestaña
 * de la mitad que no puede ver — o peor, la habría dejado entrar. Van juntos en el preset
 * `finanzas`, sí, pero el preset NO es el estado vivo: los mapas se editan desde
 * /admin/roles y ahí las claves se reparten de a una.
 *
 * Por eso esto NO es un shell con guard propio: las dos rutas conservan el suyo intacto,
 * este control sólo NAVEGA entre ellas. Los enlaces profundos siguen valiendo igual.
 *
 * ⚠️ Con una sola vista visible no se renderiza nada. Un selector de una opción no elige:
 * ocupa lugar y sugiere que hay algo más del otro lado.
 */
@Component({
  selector: 'app-cartera-segments',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SegmentedComponent],
  template: `
    @if (opciones().length > 1) {
      <div class="cs-wrap">
        <app-segmented
          [options]="opciones()"
          [value]="actual()"
          ariaLabel="Vista de crédito"
          (valueChange)="ir($event)" />
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .cs-wrap { margin: var(--sp-3) 0 var(--sp-2); }
  `],
})
export class CarteraSegmentsComponent {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly perms = inject(PermissionsService);

  /** Lookup por CLAVE EXACTA (ADR-054): el permiso es una clave, no una tupla acción/sujeto. */
  private tiene(p: Permission): boolean {
    return this.perms.isAdmin() || this.auth.user()?.permissions?.[p] === true;
  }

  readonly opciones = computed(() => {
    const o: { label: string; value: string }[] = [];
    if (this.tiene(Permission.FINANCE_RECEIVABLES_VER)) {
      o.push({ label: 'Por cliente', value: '/finanzas/cartera' });
      // `[CXC.26]` El MISMO permiso que «Por cliente», y no es un descuido de la regla de arriba:
      // es el mismo dato reagrupado por día. Un permiso propio sería una puerta nueva sobre
      // información que el rol ya puede ver, y dejaría a medio equipo con media pantalla.
      o.push({ label: 'Por día', value: '/finanzas/cartera/dia' });
      // `[GP.A.4]` Los pedidos de telemarketing que esperan a Crédito y cobranza. Mismo permiso: hoy sólo se LEE
      // (autorizar desde la Suite llega con GP.A.2 y trae su propia llave).
      o.push({ label: 'Por autorizar', value: '/finanzas/cartera/por-autorizar' });
      // `[GP.A.3.e]` A quien le falta el limite en Kepler. Mismo permiso: es la causa de lo que se ve en
      //   «Por autorizar», y separarla con una llave propia dejaria media pantalla a medio equipo.
      o.push({ label: 'Sin límite', value: '/finanzas/cartera/limites' });
    }
    if (this.tiene(Permission.FINANCE_COLLECTIONS_VER)) o.push({ label: 'Cobranza', value: '/finanzas/cobranza' });
    return o;
  });

  /**
   * La ruta viva, para que el segmento marcado sea el que se está viendo.
   *
   * ⚠️ **Gana el prefijo MÁS LARGO, y el corte es por segmento.** Con `find(startsWith)` —que es
   * lo que había— estando en `/finanzas/cartera/dia` se encendía **«Por cliente»**, porque es la
   * primera opción y `/finanzas/cartera` es prefijo suyo: el control marcaba una pestaña que no
   * era la abierta. Y `startsWith` pelado además casaría `/finanzas/carteras` con
   * `/finanzas/cartera`, que es la misma familia de error un paso más allá.
   */
  readonly actual = computed(() => {
    const url = this.router.url.split('?')[0].split('#')[0];
    return this.opciones()
      .filter((o) => url === o.value || url.startsWith(o.value + '/'))
      .sort((a, b) => b.value.length - a.value.length)[0]?.value ?? '';
  });

  ir(destino: string): void {
    if (destino === this.actual()) return;
    // `queryParamsHandling` NO se preserva a propósito: los filtros de una vista no
    // significan lo mismo en la otra, y arrastrarlos abriría la de al lado con un
    // recorte que nadie pidió.
    irConservandoPanel(this.router, destino);
  }
}
