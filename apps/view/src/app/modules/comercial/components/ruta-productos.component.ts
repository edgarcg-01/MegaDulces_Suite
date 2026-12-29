import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TableModule } from 'primeng/table';
import type { ProductoDelDia } from '@megadulces/contracts/pos/ruta-directa';

/** `[RD.CAJA.8]` Lo que se movió en el camión, por producto y unidad. Sin total: las unidades no se suman entre sí. */
@Component({
  selector: 'app-ruta-productos',
  standalone: true,
  imports: [TableModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="rp-nota">«Cambio» es lo que subió menos lo que se vendió y lo que regresó, en esa unidad. No es un faltante: el camión pudo salir con mercancía de otros días, y lo que sube en caja puede venderse por pieza.</p>
    <p-table [value]="productos()" size="small" class="surf-table surf-table--plain dt-stack" sortField="producto">
      <ng-template #header>
        <tr>
          <th scope="col" pSortableColumn="producto">Producto <p-sort-icon field="producto" /></th>
          <th scope="col">Unidad</th>
          <th scope="col" class="comm-num">Embarque</th>
          <th scope="col" class="comm-num">Subió</th>
          <th scope="col" class="comm-num">Vendió</th>
          <th scope="col" class="comm-num">Regresó</th>
          <th scope="col" class="comm-num" pSortableColumn="cambio">Cambio <p-sort-icon field="cambio" /></th>
        </tr>
      </ng-template>
      <ng-template #body let-p>
        <tr>
          <td role="cell" data-label="Producto" class="dt-id"><div>{{ p.producto }}<span class="rp-sub">{{ p.sku }}</span></div></td>
          <td role="cell" data-label="Unidad">{{ p.unidad }}</td>
          <td role="cell" data-label="Embarque" class="comm-num dt-num">{{ p.embarque }}</td>
          <td role="cell" data-label="Subió" class="comm-num dt-num" [class.rp-dif]="p.subio !== p.embarque">{{ p.subio }}</td>
          <td role="cell" data-label="Vendió" class="comm-num dt-num">{{ p.vendio }}</td>
          <td role="cell" data-label="Regresó" class="comm-num dt-num">{{ p.regreso }}</td>
          <td role="cell" data-label="Cambio" class="comm-num dt-num">{{ p.cambio > 0 ? '+' : '' }}{{ p.cambio }}</td>
        </tr>
      </ng-template>
    </p-table>`,
  styles: [`
    :host { display: block; }
    .rp-nota { margin: 0 0 var(--sp-2); max-width: 70ch; font-size: var(--fs-sm); color: var(--text-muted); }
    .rp-sub { display: block; font-size: var(--fs-xs); font-weight: 400; color: var(--text-muted); }
    .rp-dif { font-weight: 700; }
  `],
})
export class RutaProductosComponent {
  readonly productos = input.required<ProductoDelDia[]>();
}
