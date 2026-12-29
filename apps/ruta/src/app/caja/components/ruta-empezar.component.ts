import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { totalDenominaciones } from '@megadulces/contracts';
import { pesos, type Piezas } from '@megadulces/ui-web/caja';
import { diaDe, horaDe } from '../caja-ruta.logica';
import { VentaRutaService } from '../venta-ruta.service';
import { RutaConteoComponent } from './ruta-conteo.component';

/** Empezar el día: el fondo contado por piezas, como lo guarda el libro (así el corte se compara pieza por pieza). */
@Component({
  selector: 'app-ruta-empezar',
  standalone: true,
  imports: [RutaConteoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-ruta-conteo class="cr-vista" [(piezas)]="piezas">
      <h2 class="cr-t2">Cuenta el fondo que recibes</h2>
      @if (v.corte(); as c) { <p class="cr-mini">El corte anterior se entregó el {{ dia(c.at) }} a las {{ hora(c.at) }}, con {{ dinero(c.contado) }}.</p> }
      @if (v.puedeRegistrar()) { <button type="button" class="cr-sec cr-ancho" (click)="v.ir('equipo')">Registrar este equipo</button> }
      @else if (!v.respaldo.estado().registrada) { <p class="cr-mini">{{ v.respaldo.aviso().texto }}</p> }
      <div pie class="cr-pie">
        <div class="cr-entre"><span>Fondo en efectivo</span><strong class="cr-total">{{ dinero(total()) }}</strong></div>
        <button type="button" class="cr-cta" [disabled]="v.guardando()" (click)="v.empezarDia(piezas())">{{ total() ? 'Empezar el día' : 'Empezar sin fondo' }}</button>
      </div>
    </app-ruta-conteo>`,
})
export class RutaEmpezarComponent {
  protected readonly v = inject(VentaRutaService);
  readonly piezas = signal<Piezas>({});
  readonly total = computed(() => totalDenominaciones(this.piezas()).total);
  protected readonly dinero = pesos;
  protected readonly dia = diaDe;
  protected readonly hora = horaDe;
}
