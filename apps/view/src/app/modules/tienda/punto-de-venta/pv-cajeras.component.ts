import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, untracked } from '@angular/core';
import type { PanelResumen } from '@megadulces/contracts/pos/panel-caja';
import { CajaADistanciaComponent } from '../components/caja-a-distancia.component';
import { CajaExcepcionesComponent } from '../components/caja-excepciones.component';
import { Carga, PuntoDeVentaEstado } from './pv-estado.service';

/**
 * `[PDV.PV]` DM — Por cajera: lo que cada una quitó, canceló, devolvió y contó, y lo autorizado a distancia. Es la sección
 * «Caja de la Suite» que estaba al final de «Arqueo de caja › Por cajera», con la misma llave (`RECONCILIATION_VER`).
 */
@Component({
  selector: 'app-pv-cajeras',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CajaExcepcionesComponent, CajaADistanciaComponent],
  template: `
    <app-caja-excepciones [desde]="est.periodo().desde" [hasta]="est.periodo().hasta" [sucursal]="est.sucursal()" [refresco]="est.refresco()" />
    <app-caja-a-distancia [desde]="est.periodo().desde" [hasta]="est.periodo().hasta" [sucursal]="est.sucursal()" [refresco]="est.refresco()" />
  `,
  styles: [`:host { display: block; }`],
})
export class PvCajerasComponent {
  protected readonly est = inject(PuntoDeVentaEstado);

  constructor() {
    // Quien entra directo aquí también necesita las sucursales y la edad del libro: las trae el resumen, una sola vez.
    if (!untracked(this.est.base)) new Carga<PanelResumen>(inject(HttpClient), inject(DestroyRef), 'cargar las sucursales').pedir('summary', untracked(this.est.params), this.est.llego);
  }
}
