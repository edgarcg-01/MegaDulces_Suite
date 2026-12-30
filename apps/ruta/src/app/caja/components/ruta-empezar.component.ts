import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { pesos } from '@megadulces/ui-web/caja';
import { diaDe, horaDe } from '../caja-ruta.logica';
import { CamionRutaService } from '../camion-ruta.service';
import { VentaRutaService } from '../venta-ruta.service';

/** Empezar el día, con un toque. En ruta no hay fondo de caja (Edgar, 2026-12-29): no se cuenta dinero al salir. La carga se puede contar antes de abrirlo. */
@Component({
  selector: 'app-ruta-empezar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cr-cuerpo">
      <h2 class="cr-t2">Empieza tu día</h2>
      <p>Al cerrar entregas el efectivo que cobraste.</p>
      @if (v.corte(); as c) { <p class="cr-mini">El corte anterior se entregó el {{ dia(c.at) }} a las {{ hora(c.at) }}, con {{ dinero(c.contado) }}.</p> }
      @if (v.numeroDeRuta()) { <button type="button" class="cr-sec cr-ancho" (click)="camion.abrir()">{{ camion.carga() ? 'Seguir contando la carga' : 'Ir al camión' }}</button> }
      @if (v.puedeRegistrar()) { <button type="button" class="cr-sec cr-ancho" (click)="v.ir('equipo')">Registrar este equipo</button> }
      @else if (!v.respaldo.estado().registrada) { <p class="cr-mini">{{ v.respaldo.aviso().texto }}</p> }
    </div>
    <div class="cr-pie"><button type="button" class="cr-cta" [disabled]="v.guardando()" (click)="v.empezarDia()">Empezar el día</button></div>`,
})
export class RutaEmpezarComponent {
  protected readonly v = inject(VentaRutaService);
  protected readonly camion = inject(CamionRutaService);
  protected readonly dinero = pesos;
  protected readonly dia = diaDe;
  protected readonly hora = horaDe;
}
