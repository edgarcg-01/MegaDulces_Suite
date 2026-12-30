import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterOutlet } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import { warehouseName } from '@megadulces/contracts';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { SegmentedComponent } from '../../../shared/components/segmented/segmented.component';
import { PvDetalleComponent } from './pv-detalle.component';
import { PuntoDeVentaEstado } from './pv-estado.service';
import { PV_TABS } from './pv-tabs';

/**
 * `[PDV.PV]` DM — «Punto de venta»: lo que pasa en las cajas de la Suite, de su propio libro y sin Kepler. Diseño firmado por
 * Edgar el 2026-12-26.
 *
 * Ficha de pantalla: /tienda/punto-de-venta
 * 1. Ve, en orden: lo vendido hoy contra ayer a la misma hora; turnos abiertos con su efectivo; cortes que no cuadraron; y
 *    lo que hay que preguntar, lo más nuevo primero.
 * 2. No ve: nada de Kepler ni las correcciones de 15 s; quien tiene su turno abierto no ve cuánto debe contar.
 * 3. Alcance: cada cifra llega a su ticket o a su turno en uno o dos clics; tickets por folio, producto o cajera.
 * 4. Ligas: el ticket lleva a su turno y el turno a sus retiros; de los vendidos por hora, producto o pago, a sus tickets.
 * 5. Le toca: sí; contar el efectivo vive en la caja y autorizar, en «Autorizar en caja».
 */
@Component({
  selector: 'app-punto-de-venta',
  standalone: true,
  // Las secciones lo heredan por el router-outlet; salir de la pantalla lo suelta.
  providers: [PuntoDeVentaEstado],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterOutlet, ButtonModule, SelectModule, TagModule, FreshnessPillComponent, PageTabsComponent, SegmentedComponent, PvDetalleComponent],
  template: `
    <div class="surf-page in">
      <header class="surf-page-head">
        <div class="surf-page-head-text pv-titulo">
          <h1>Punto de venta</h1>
          @if (est.base(); as b) {
            @if (b.practica) { <p-tag severity="warn" value="Simulación: no cuenta como venta real" /> }
            <app-freshness-pill measures="data" [freshness]="b.freshness" label="Libro de las cajas" />
          }
        </div>
        <div class="pv-filtros">
          @if (sucursales().length > 2) {
            <p-select ariaLabel="Sucursal" [options]="sucursales()" optionLabel="label" optionValue="value" [ngModel]="est.sucursal()"
                      (ngModelChange)="est.sucursal.set($event)" appendTo="body" class="pv-suc" />
          }
          <app-segmented ariaLabel="Periodo" [options]="periodos" [value]="est.dias()" (valueChange)="est.dias.set($event)" />
          <button pButton type="button" class="p-button-sm p-button-outlined pv-act" (click)="est.actualizar()">
            <span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar</span>
          </button>
        </div>
      </header>
      <app-page-tabs [tabs]="tabs" />
      <router-outlet />
      <app-pv-detalle />
    </div>
  `,
  styles: [`
    :host { display: block; }
    .pv-titulo { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-3); }
    .pv-filtros { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); margin-left: auto; }
    .pv-suc { min-width: 13rem; }
    @media (pointer: coarse) { .pv-act { min-height: 44px; } }
    @media (max-width: 40rem) { .pv-filtros { margin-left: 0; width: 100%; } .pv-suc { width: 100%; } }
  `],
})
export class PuntoDeVentaComponent {
  protected readonly est = inject(PuntoDeVentaEstado);
  protected readonly tabs = PV_TABS;
  protected readonly periodos = [{ label: 'Hoy', value: '1' }, { label: '7 días', value: '7' }, { label: '30 días', value: '30' }];
  protected readonly sucursales = computed(() => [
    { label: 'Todas las sucursales', value: '' }, ...(this.est.base()?.sucursales ?? []).map((s) => ({ label: warehouseName(s), value: s })),
  ]);
}
