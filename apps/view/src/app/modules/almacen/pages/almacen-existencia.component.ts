import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Subject, catchError, debounceTime, distinctUntilChanged, of } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { PaginatorModule, PaginatorState } from 'primeng/paginator';
import { TagModule } from 'primeng/tag';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { MultiSelectModule } from 'primeng/multiselect';
import { SelectModule } from 'primeng/select';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import {
  ExistenciaApiService, ExistenciaRow, ExistenciaCell, ExistenciaColumn,
  ExistenciaTotals, ExistenciaFreshness, ExistenciaDetailRow, ExistenciaSupplier,
} from '../existencia.service';
import { DesgloseParte, desglosar, desgloseTexto, rotuloUnidad } from '../existencia-desglose';
import { sortIcon } from '../../../shared/util';

type Sev = 'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast';

/**
 * EXISTENCIA — la misma pantalla en Almacén (`/almacen/inventory/existencia`) y en Compras
 * (`/compras/existencia`). Un solo componente, dos rutas: cero divergencia.
 *
 * Layout O.2 (Almacén/Compras): grid full-width, header sticky, SKU congelado a la izquierda,
 * fila de totales al pie, frescura y offline prominentes — "el dato de existencia es volátil:
 * nunca se ve estático sin señal de cuán fresco es".
 *
 * Answer-first (Q.1): la pantalla abre con la conclusión (valor del inventario, cuánto NO se está
 * midiendo, cuántos agotados) y cada tarjeta es un FILTRO, no un adorno (Q.4).
 *
 * La regla dura que hereda de U.2b: cuando el costo pagado contradice el divisor de un almacén,
 * la celda muestra la cantidad NATIVA con el rótulo del ERP (`2,679 kg ⚠`) y su dinero va en raya
 * — nunca `$0`, que se lee "no cuesta nada". Ver docs/UNIDADES_DE_MEDIDA.md §8quater.
 */
@Component({
  selector: 'app-almacen-existencia',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule, FormsModule, ButtonModule, TableModule, PaginatorModule, TagModule,
    InputTextModule, IconFieldModule, InputIconModule, MultiSelectModule, SelectModule, ToggleSwitchModule,
    MetricStripComponent, FreshnessPillComponent, ContextHelpComponent, SidePeekComponent, RouterLink,
  ],
  template: `
    <section class="ex">
      <header class="ex-head">
        <div class="ex-title">
          <h1>Existencia</h1>
          <p class="ex-sub">
            Qué hay y dónde, derivado del ERP. Una fila por producto, una columna por almacén.
            <span class="ex-note">De consulta: la compra se decide en Pedido y el ajuste en Kepler.</span>
          </p>
        </div>
        <div class="ex-actions">
          <!-- O.2 — la frescura va arriba y POR RAMA. Una sola píldora promediaría un feed de
               minutos con uno de horas y mentiría sobre las dos. -->
          @for (f of freshness(); track f.rama) {
            <app-freshness-pill measures="data" [since]="f.dato_al" [label]="f.label" [staleAfterSec]="staleFor(f)" />
          }
          <!-- [EX.H2] La historia de este mismo valor, cierre por cierre. Enlace relativo: sirve igual
               desde Almacén y desde Compras. -->
          <a class="ex-hist" routerLink="historico">
            <i class="pi pi-history" aria-hidden="true"></i> Consulta históricos
          </a>
          <app-context-help topic="existencia" />
        </div>
      </header>

      @if (totals(); as t) {
        <app-metric-strip [items]="kpis(t)" ariaLabel="Resumen de existencia" />
        <!-- Se DECLARA lo que los totales no incluyen. Un total que excluye en silencio se lee
             como si lo abarcara todo. -->
        @if (t.celdas_sin_valuar) {
          <p class="ex-banner">
            <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
            <span>{{ sinValuarTexto(t) }}</span>
            <button type="button" class="ex-link" (click)="soloSinUnidad()">Ver sólo ésos</button>
          </p>
        }
        <!-- [W1.0/W1.3] El hermano del banner de arriba, y NO lo mismo: éstas SÍ están dentro del
             total. Se declara para que el total no se lea como si todas sus celdas tuvieran un
             factor con origen. -->
        @if (t.celdas_sin_factor) {
          <p class="ex-banner">
            <i class="pi pi-info-circle" aria-hidden="true"></i>
            <span>{{ sinFactorTexto(t) }}</span>
          </p>
        }
        <!-- KX/KE.2 — CON QUE se valuo. El backend devolvia celdas_sin_costo_erp desde el
             2026-09-08 y esta pantalla no lo mostraba: declararlo en el response no es
             declararlo al usuario. Y el metodo importa tanto como la procedencia — el costo
             del ERP (kdik.c16) es el de la ULTIMA ENTRADA, no un promedio: medido el 2026-11-06
             con dos metodos ([EX.H0b], AUD-DAT.27). -->
        @if (valuacionTexto(t); as txt) {
          <p class="ex-banner">
            <i class="pi pi-dollar" aria-hidden="true"></i>
            <span>{{ txt }}</span>
          </p>
        }
        <!-- KX — el catalogo con sus dos columnas de costo en unidades distintas. Hoy da 0; si
             aparece, la pantalla esta valuando bultos como piezas. -->
        @if (t.celdas_costo_invertido) {
          <p class="ex-banner">
            <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
            <span>{{ costoInvertidoTexto(t) }}</span>
          </p>
        }
      }

      <!-- [EX.7] Filtrar por proveedor DEJA FUERA lo que nadie clasificó, y eso no se puede
           callar: medido el 2026-10-08, 1,617 de 11,090 productos activos (14.6 %) no tienen
           proveedor asignado. Sin este aviso, la tabla filtrada se lee como «esto es todo» y
           quien compara contra el inventario real encuentra un faltante que no existe. -->
      @if (avisoSinProveedor()) {
        <p class="ex-aviso-prov" role="status">
          <i class="pi pi-info-circle" aria-hidden="true"></i>
          Filtrando por proveedor quedan fuera <strong>{{ sinProveedor() | number }}</strong>
          productos activos que no tienen proveedor asignado en el catálogo — no es que no tengan
          existencia, es que nadie los clasificó.
          <button type="button" class="ex-aviso-link" (click)="fSupplier = null; reload(1)">Quitar el filtro</button>
        </p>
      }
      @if (filtrosError()) {
        <p class="ex-aviso-prov" role="status">
          <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
          No se pudo leer la lista de proveedores. El selector queda vacío: <strong>eso no quiere
          decir que no haya</strong>.
        </p>
      }

      <div class="ex-filters">
        <p-iconfield class="ex-search">
          <p-inputicon class="pi pi-search" />
          <input pInputText type="text" [(ngModel)]="fSearch" (ngModelChange)="search$.next($event)"
                 placeholder="SKU o nombre…" aria-label="Buscar producto" />
        </p-iconfield>
        <!-- [EX.7] Buscador por PROVEEDOR. Es un select con filtro de texto y no un
             multiselect: son 375 opciones y la pregunta real es «¿qué tengo de ESTE proveedor?»,
             de uno a la vez. Con virtualScroll porque 375 nodos en el DOM al abrir se sienten. -->
        <p-select [options]="supplierOpts()" [(ngModel)]="fSupplier" (onChange)="reload(1)"
                  optionLabel="label" optionValue="value" placeholder="Todos los proveedores"
                  [showClear]="true" [filter]="true" filterBy="label" [virtualScroll]="true"
                  [virtualScrollItemSize]="34" class="ex-sel-wide" appendTo="body"
                  ariaLabel="Filtrar por proveedor" />
        <p-multiselect [options]="whOpts()" [(ngModel)]="fWarehouses" (onChange)="reload(1)"
                       optionLabel="label" optionValue="value" placeholder="Todos los almacenes"
                       [showClear]="true" [maxSelectedLabels]="3" selectedItemsLabel="{0} almacenes"
                       styleClass="ex-sel" appendTo="body" />
        <p-multiselect [options]="bucketOpts" [(ngModel)]="fBucket" (onChange)="reload(1)"
                       optionLabel="label" optionValue="value" placeholder="Todos los estados"
                       [showClear]="true" [maxSelectedLabels]="1" styleClass="ex-sel" appendTo="body" />
        <!-- [EX.U] En qué unidad se lee la matriz. Segmentado y no desplegable: la unidad de una
             cifra no puede quedar escondida detrás de un clic — es la diferencia entre 58 y 1.
             CAJAS es el default porque es la unidad de trabajo y la ÚNICA que los dos ERPs
             declaran, así que es la única en la que los totales significan algo. -->
        <div class="ex-unit" role="group" aria-label="Unidad de medida">
          <button type="button" [class.on]="unidad() === 'caja'" (click)="setUnidad('caja')"
                  [attr.aria-pressed]="unidad() === 'caja'"
                  title="Cantidad en cajas, paquetes y piezas (12 cj 3 paq 5 pz), desglosada con el factor de caja del almacén y el paquete de su ficha de Kepler. Sin decimales de caja.">
            Cj · paq · pz
          </button>
          <button type="button" [class.on]="unidad() === 'nativa'" (click)="setUnidad('nativa')"
                  [attr.aria-pressed]="unidad() === 'nativa'"
                  title="Cantidad en la unidad NATIVA de cada almacén (kg, paquetes, piezas…), tal como la guarda su ERP. Sin dividir y sin convertir. No se suma entre almacenes: los totales quedan en raya.">
            Unidad del ERP
          </button>
        </div>
        <label class="ex-toggle">
          <p-toggleswitch [(ngModel)]="fHideZero" (onChange)="reload(1)" />
          <span>Sólo con existencia</span>
        </label>
        @if (fOnlyUnverified()) {
          <p-tag severity="warn" value="Sólo sin unidad verificada" styleClass="ex-chip"
                 (click)="fOnlyUnverified.set(false); reload(1)" />
        }
      </div>

      <!-- [UIM.1] Cuando el alcance se acota solo, se DICE. Un filtro que la pantalla se puso a
           sí misma y no anuncia es un filtro que el operador no sabe que tiene. -->
      @if (angosto() && alcanceAuto && columns().length === 1) {
        <p class="ex-alcance">
          <i class="pi pi-mobile" aria-hidden="true"></i>
          <span>Pantalla angosta: se muestra <strong>{{ columns()[0].label }}</strong> sola.
            Para comparar almacenes, abre un producto.</span>
        </p>
      }

      <!-- [UIM.8] Apilada, el encabezado desaparece y con él ordenar: esta barra lo repite con el mismo orden del
           servidor. Va fuera de .ex-grid (que llena su alto y recorta) y aparece con angosto(), el mismo umbral de 34rem
           con el que la pantalla ya se queda con un almacén. -->
      @if (angosto()) {
        <div class="ex-orden-movil" role="group" aria-label="Ordenar la lista">
          <span class="ex-orden-movil-lbl">Ordenar</span>
          @for (o of ordenesMovil; track o.campo) {
            <button type="button" class="surf-sort" (click)="ordenarMovil(o.campo)" [attr.aria-pressed]="ordenActivo(o.campo)">
              {{ o.texto }} <i [class]="ordenIcono(o.campo)" aria-hidden="true"></i>
            </button>
          }
        </div>
      }

      <div class="ex-grid dt-scope">
        <!-- [UIM.8] dt-stack va en class: p-table de PrimeNG 22 no tiene styleClass y nunca apiló. Lo que queda en
             styleClass sigue sin aplicarse (deuda de AUDITORIA, styleClass en p-table). -->
        <p-table [value]="rows()" [loading]="loading()" [scrollable]="true" scrollHeight="flex"
                 dataKey="product_id" [tableStyle]="{ 'min-width': '60rem' }" class="dt-stack dt-aire" styleClass="ex-table"
                 (sortFunction)="onSort($event)" [customSort]="true">
          <ng-template #header>
            <tr>
              <th pFrozenColumn class="ex-sku" pSortableColumn="sku">SKU <p-sorticon field="sku" /></th>
              <th pFrozenColumn class="ex-name" pSortableColumn="nombre">Producto <p-sorticon field="nombre" /></th>
              @for (c of columns(); track c.code) {
                <th class="ex-r ex-wh" [title]="colTitle(c)">
                  {{ c.label }}
                  @if (c.es_hub) { <i class="pi pi-building" aria-hidden="true"></i> }
                  @if (staleCol(c)) { <i class="pi pi-clock ex-stale" aria-hidden="true"></i> }
                </th>
              }
              <th class="ex-r" pSortableColumn="existencia" [title]="totalTitulo()">Total <p-sorticon field="existencia" /></th>
              <th class="ex-r" pSortableColumn="valor">Valor <p-sorticon field="valor" /></th>
            </tr>
          </ng-template>

          <ng-template #body let-r>
            <!-- [UIM.1] data-label + role="cell" en TODAS las celdas del cuerpo: el rótulo baja
                 con el dato cuando el renglón se apila, y el role repone lo que el display de
                 bloque le quita a la celda (PrimeNG declara role en table/rowgroup/row, en td no).
                 El orden de las celdas es el orden de lectura en angosto: identidad primero. -->
            <tr (click)="open(r)" class="ex-row">
              <td pFrozenColumn class="ex-sku" role="cell" data-label="SKU">{{ r.sku }}</td>
              <td pFrozenColumn class="ex-name dt-id" role="cell" [title]="r.nombre">{{ r.nombre }}</td>
              @for (c of columns(); track c.code) {
                @if (cell(r, c.code); as cl) {
                  @if (cl.rung) {
                    <!-- No se puede convertir a cajas: va la cantidad SUELTA con su rótulo, que
                         sí es verdad. Una cifra en cajas acá sería inventada. -->
                    <!-- [UIM.8] Las celdas de varias piezas van en UN elemento: apilada, la celda es flex y sin envoltura
                         cada pieza se reparte como columna aparte. En la rejilla no cambia nada. -->
                    <td class="ex-r ex-rung dt-num" role="cell" [attr.data-label]="c.label" [title]="rungTitle(r, c.code, cl)"><span>
                      {{ cl.nat | number:'1.0-0' }} {{ natU(cl) }}
                      <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                    </span></td>
                  } @else if (unidad() === 'nativa') {
                    <!-- [EX.U] Unidad del ERP: la cantidad que el almacén guarda de verdad, con
                         su rótulo. Acá NO hay divisor, así que tampoco hay grado de "divisor sin
                         fuente": esa advertencia es de la vista en cajas. -->
                    <td class="ex-r dt-num" role="cell" [attr.data-label]="c.label" [title]="natTitle(r, c.code, cl)"><span>
                      <span [class]="'ex-q ' + bClass(cl.b)">{{ cl.nat | number:'1.0-0' }}</span>
                      <span class="ex-u">{{ natU(cl) }}</span>
                    </span></td>
                  } @else {
                    <!-- [W1.0/W1.3] La cifra SE MUESTRA igual (ocultarla borraría entre 24% y 58%
                         del total de cada almacén y eso es decisión de negocio), pero cuando su
                         divisor no tiene fuente la celda lo DECLARA con un grado en vez de
                         presentarla como un dato verificado. -->
                    <!-- [EX.U2] Ni "333.7": la cantidad se desglosa en cajas, paquetes y piezas,
                         como se cuenta en el anaquel. El desglose sale de la cantidad NATIVA y de
                         los mismos divisores con los que el backend calculó la caja. -->
                    <td class="ex-r dt-num ex-dg" role="cell" [attr.data-label]="c.label" [title]="cajaTitle(c.code, cl)"><span>
                      <span [class]="'ex-q ' + bClass(cl.b)">
                        @for (p of partesCelda(r, c.code); track $index) {
                          <span class="ex-dgp">{{ p.n | number:'1.0-2' }}<span class="ex-u">{{ p.u }}</span></span>
                        }
                      </span>
                      @if (cl.nf) { <span class="ex-nf" aria-hidden="true">°</span>
                        <span class="ex-sr">{{ nfTitle(cl) }}</span> }
                    </span></td>
                  }
                } @else {
                  <!-- Sin fila en el ERP para ese almacén. Un punto y no un 0: "no hay renglón"
                       y "hay cero" no son lo mismo (Q.5 — jerarquía por tipo, no por color). -->
                  <td class="ex-r ex-none" role="cell" [attr.data-label]="c.label">·</td>
                }
              }
              <!-- [EX.U2] El total también desglosado — cuando todos los almacenes del producto
                   comparten la misma escalera (caja y paquete), que es lo normal. Si no la
                   comparten, sumar piezas de uno con piezas de otro sería mezclar empaques: va en
                   cajas ENTERAS con un ≈ y el porqué en el tooltip. -->
              <td class="ex-r ex-strong dt-num ex-dg" role="cell" data-label="Total" [title]="totalTitle(r)"><span>
                @if (totalRow(r); as tt) {
                  @if (tt.aprox) { <span class="ex-aprox">≈</span> }
                  @for (p of tt.partes; track $index) {
                    <span class="ex-dgp">{{ p.n | number:'1.0-2' }}<span class="ex-u">{{ p.u }}</span></span>
                  }
                } @else { — }
              </span></td>
              <td class="ex-r ex-val dt-num" role="cell" data-label="Valor" [title]="valorTitle(r)">
                @if (r.sin_valuar) {
                  <span class="ex-rung">
                    @if (r.valor) { {{ money(r.valor) }} } @else { sin valuar }
                    <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                  </span>
                } @else { {{ money(r.valor) }} }
              </td>
            </tr>
          </ng-template>

          <!-- O.2 exige la fila de totales. ⚠️ Ninguna otra pantalla del repo combina footer con
               columna congelada en PrimeNG 22, así que si el pie no se pega hay que pasarlo a un
               strip sticky fuera de la tabla. Es lo único de esta pantalla que no pude verificar. -->
          <ng-template #footer>
            @if (totals(); as t) {
              <tr class="ex-tot">
                <td pFrozenColumn class="ex-sku">Total</td>
                <td pFrozenColumn class="ex-name">{{ t.skus | number }} productos</td>
                @for (c of columns(); track c.code) {
                  <td class="ex-r" [title]="whTotTitle(t, c.code)">
                    <!-- [EX.U2] Suma de MUCHOS productos: sólo la caja es común entre empaques
                         distintos, así que aquí va en cajas enteras y rotulado. -->
                    @if (whTot(t, c.code)?.cajas != null) {
                      {{ whTot(t, c.code)?.cajas | number:'1.0-0' }}<span class="ex-u">cj</span>
                    }
                  </td>
                }
                <td class="ex-r"></td>
                <td class="ex-r ex-strong">{{ money(t.valor) }}</td>
              </tr>
            }
          </ng-template>

          <ng-template #emptymessage>
            <tr><td [attr.colspan]="columns().length + 4" class="ex-empty">
              @if (loading()) { Cargando… } @else { Ningún producto con los filtros activos. }
            </td></tr>
          </ng-template>
        </p-table>
      </div>

      <!-- [UIM.8] Apilada, el pie de totales no se muestra (dense-table.css). El valor y los productos ya están en la
           franja de arriba (los mismos totales); lo único del pie que no está en otro lado son las cajas del almacén, y
           van aquí, fuera de .ex-grid, con angosto() (ver la barra de orden). En la rejilla las dice el pie. -->
      @if (angosto() && totals(); as t) {
        @for (c of columns(); track c.code) {
          @if (whTot(t, c.code)?.cajas != null) {
            <p class="ex-tot-movil" [title]="whTotTitle(t, c.code)">
              Total en {{ c.label }}: <strong>{{ whTot(t, c.code)?.cajas | number:'1.0-0' }}</strong><span class="ex-u">cj</span>
            </p>
          }
        }
      }

      <p-paginator [rows]="pageSize()" [totalRecords]="total()" [first]="(page() - 1) * pageSize()"
                   [rowsPerPageOptions]="[25, 50, 100]" (onPageChange)="onPage($event)" />

      <app-side-peek [open]="peek()" (openChange)="peek.set($event)"
                     [title]="peekTitle()" [subtitle]="peekSub()">
        @if (detail().length) {
          <!-- [UIM.1] Caso de APILADO POR CAMPOS: las 8 columnas son campos de UN almacen, asi que
               apilar es correcto (a diferencia de la matriz de arriba, que pierde un eje).
               Ojo: el .dt-scope va acá y NO en el <table>: un elemento no puede ser su propio
               contenedor de consulta, se mediria a si mismo despues de encogerse. -->
          <div class="dt-scope">
          <table class="ex-detail dt-stack">
            <thead>
              <tr><th>Almacén</th><th class="ex-r">Existencia</th><th>Unidad</th><th class="ex-r">÷ caja</th>
                  <th class="ex-r">Mín</th><th class="ex-r">Reorden</th><th class="ex-r">Máx</th><th>ERP</th></tr>
            </thead>
            <tbody>
              @for (d of detail(); track d.warehouse_code) {
                <tr [class.ex-rung-row]="d.rung_veredicto">
                  <td class="dt-id" role="cell">{{ d.warehouse_code }} <span class="ex-none">{{ d.warehouse_name }}</span></td>
                  <td class="ex-r dt-num" role="cell" data-label="Existencia">{{ d.nat | number:'1.0-2' }}</td>
                  <td role="cell" data-label="Unidad">{{ d.base_label || '—' }}</td>
                  <td class="ex-r dt-num" role="cell" data-label="÷ caja">
                    {{ d.dbf | number:'1.0-2' }}
                    @if (d.rung_veredicto) {
                      <span class="ex-rung" [title]="detailRungTitle(d)">
                        (el costo dice {{ d.dbf_esperado | number:'1.0-2' }}) <i class="pi pi-exclamation-triangle"></i>
                      </span>
                    }
                  </td>
                  <td class="ex-r ex-none dt-num" role="cell" data-label="Mínimo">{{ d.min_stock | number:'1.0-0' }}</td>
                  <td class="ex-r ex-none dt-num" role="cell" data-label="Reorden">{{ d.reorder_point | number:'1.0-0' }}</td>
                  <td class="ex-r ex-none dt-num" role="cell" data-label="Máximo">{{ d.max_stock | number:'1.0-0' }}</td>
                  <td class="ex-none" role="cell" data-label="ERP">{{ d.erp || '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
          </div>
          <!-- Q.4 — todo dato accionable navega a su arreglo con el filtro puesto. -->
          <div class="ex-peek-actions">
            <button pButton type="button" size="small" severity="secondary" icon="pi pi-shopping-cart"
                    label="Ver en Pedido" (click)="verEnPedido()"></button>
          </div>
        } @else { <p class="ex-none">Cargando desglose…</p> }
      </app-side-peek>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .ex { display: flex; flex-direction: column; gap: .75rem; padding: 1rem 1rem 0; min-height: 0; }
    .ex-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap; }
    .ex-title h1 { margin: 0; font-size: 1.15rem; font-weight: 700; letter-spacing: -.01em; }
    .ex-sub { margin: .15rem 0 0; font-size: .78rem; color: var(--text-muted); max-width: 62ch; line-height: 1.45; }
    .ex-note { display: block; color: var(--text-faint); }
    .ex-actions { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; }
    .ex-hist { display: inline-flex; align-items: center; gap: var(--sp-1); padding: var(--sp-1) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); text-decoration: none; }
    .ex-hist:hover { background: var(--overlay-hover); }
    .ex-hist:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }

    .ex-banner {
      display: flex; gap: .5rem; align-items: flex-start; margin: -.25rem 0 0;
      padding: .55rem .7rem; border: 1px solid var(--border-color); border-radius: var(--radius-md, 8px);
      background: var(--surface-hover, transparent); color: var(--text-muted);
      font-size: .78rem; line-height: 1.45;
    }
    .ex-banner i { color: var(--warn-fg, #b45309); margin-top: .1rem; flex: none; }
    .ex-link { background: none; border: 0; padding: 0; color: var(--action, #c2410c); cursor: pointer;
               font: inherit; text-decoration: underline; white-space: nowrap; }

    .ex-filters { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; }
    .ex-search { flex: 0 1 18rem; }
    .ex-search input { width: 100%; }
    /* EX.7 — el selector de proveedor necesita mas ancho que los otros: los nombres son razones
       sociales completas y recortarlas a 12rem vuelve indistinguibles a los que comparten raiz.
       Va como clase del HOST y no por styleClass: PrimeNG 22 retiro styleClass en p-select y lo
       ignora en SILENCIO -- build verde, estilo ausente. Lo caza check:primeng-api. */
    .ex-sel-wide { min-width: 16rem; }
    .ex-aviso-prov { display: flex; align-items: center; gap: .45rem; flex-wrap: wrap;
      margin: .4rem 0 0; padding: .45rem .7rem; font-size: var(--fs-sm); color: var(--text-main);
      border: 1px solid var(--border-color); border-left: 3px solid var(--action);
      border-radius: var(--r-sm, 8px); background: var(--surface-soft, transparent); }
    .ex-aviso-prov i { color: var(--action); }
    .ex-aviso-link { background: none; border: 0; padding: 0; color: var(--action);
      text-decoration: underline; cursor: pointer; font: inherit; }
    .ex-toggle { display: inline-flex; align-items: center; gap: .4rem; font-size: .78rem; color: var(--text-muted); }
    /* [EX.U] Selector de unidad: segmentado, las dos opciones SIEMPRE a la vista. Un desplegable
       esconderia en que unidad se esta leyendo, y esa es justo la informacion que faltaba. */
    .ex-unit { display: inline-flex; border: 1px solid var(--border-color); border-radius: var(--r-xs, 4px); overflow: hidden; }
    .ex-unit button { border: 0; background: transparent; cursor: pointer; padding: .28rem .6rem;
      font-size: .74rem; font-weight: 600; color: var(--text-muted); line-height: 1.4; }
    .ex-unit button + button { border-left: 1px solid var(--border-color); }
    .ex-unit button:hover { background: var(--surface-hover); }
    .ex-unit button.on { background: var(--surface-200, #e9e9e7); color: var(--text-main); }
    .ex-unit button:focus-visible { outline: 2px solid var(--action, #c2410c); outline-offset: -2px; }
    /* El rotulo de la unidad, pegado a la cifra y en tono secundario: acompana, no compite. */
    .ex-u { margin-left: .22rem; font-size: .68rem; color: var(--text-muted); font-weight: 500; }
    .ex-chip { cursor: pointer; }

    /* O.2 — full-width grid; el alto lo cede al viewport para que el pie quede a la vista. */
    .ex-grid { min-height: 0; flex: 1 1 auto; overflow: hidden; }
    .ex-table { font-size: .78rem; }
    .ex-r { text-align: right; font-variant-numeric: tabular-nums; font-family: var(--font-mono, ui-monospace), monospace; }
    .ex-sku { width: 6.5rem; font-family: var(--font-mono, ui-monospace), monospace; }
    .ex-name { min-width: 15rem; max-width: 22rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ex-wh { min-width: 7rem; }
    /* [UIM.8] Apilada, las columnas de identidad sueltan su ancho de rejilla: con 6.5rem el valor del SKU se quedaba
       pegado a su rótulo en vez de ir a la derecha, y el nombre (la identidad, arriba) se cortaba con «…». */
    @container densetable (max-width: 34rem) {
      .ex-sku, .ex-wh { width: auto; min-width: 0; }
      .ex-name { min-width: 0; max-width: none; overflow: visible; white-space: normal; }
    }
    /* [EX.U2] El desglose cj / paq / pz va en una sola linea: partirlo en dos renglones hace que
       "3 paq" parezca de otra celda. Cada parte lleva su rotulo pegado y en tono secundario. */
    .ex-dg { white-space: nowrap; }
    .ex-dgp + .ex-dgp { margin-left: .4rem; }
    .ex-aprox { color: var(--text-muted); margin-right: .15rem; }
    .ex-wh i { font-size: .6rem; opacity: .55; margin-left: .15rem; }
    .ex-stale { color: var(--warn-fg, #b45309); opacity: .9 !important; }
    .ex-row { cursor: pointer; }
    .ex-none { color: var(--text-faint); }
    .ex-strong { font-weight: 700; }
    .ex-val { min-width: 7rem; }

    /* La celda que no se puede convertir. Aviso, no error: el dato existe — lo que falta es la
       certeza de su unidad. Mismo lenguaje que /compras/pedido. */
    .ex-rung { color: var(--warn-fg, #b45309); white-space: nowrap; }
    .ex-rung i { font-size: .65rem; margin-left: .2rem; }
    .ex-rung-row td { background: color-mix(in srgb, var(--warn-fg, #b45309) 7%, transparent); }

    /* W1.0/W1.3 — el grado de la celda cuyo divisor no tiene fuente. Deliberadamente MAS discreto
       que .ex-rung: la cifra ahi si esta dentro del total, lo que falta es el respaldo del divisor.
       El texto vive en el title y en .ex-sr, asi que el simbolo no es el unico portador (Q.6). */
    .ex-nf { color: var(--warn-fg, #b45309); font-weight: 600; margin-left: .15rem; }
    .ex-sr {
      position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
      overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
    }

    /* Estado por FORMA además de tono: el color no puede ser el único portador (Q.6).
       ⛔ [UIM.1] Acá había dos tokens que NO EXISTEN en tokens.css — medido: cero declaraciones
       de --danger-fg y de --text-color-secondary en todo el archivo de tokens.
         · --danger-fg traía respaldo (#b91c1c), así que pintaba... pero un literal no voltea en
           oscuro: "agotado" quedaba rojo oscuro sobre fondo oscuro.
         · --text-color-secondary iba SIN respaldo. Una propiedad personalizada indefinida sin
           fallback deja la declaración inválida al calcular el valor, y color es una propiedad
           HEREDADA: el valor cae en inherit. O sea que "sobrestock" se veía IGUAL que una normal —
           el estado no estaba atenuado, estaba ausente. Y el build nunca dijo nada.
       Los nombres reales de la paleta son --bad-fg / --warn-fg / --text-muted. */
    .ex-q.b-agotado { color: var(--bad-fg); font-weight: 700; }
    .ex-q.b-bajo_minimo { color: var(--bad-fg); }
    .ex-q.b-bajo_reorden { color: var(--warn-fg); }
    .ex-q.b-sobrestock { color: var(--text-muted); font-style: italic; }

    .ex-tot td { font-weight: 700; border-top: 2px solid var(--border-color); background: var(--surface-section, transparent); }
    .ex-empty { text-align: center; padding: 2rem; color: var(--text-muted); }

    .ex-detail { width: 100%; border-collapse: collapse; font-size: .76rem; }
    .ex-detail th { text-align: left; font-weight: 600; padding: .3rem .4rem; border-bottom: 1px solid var(--border-color); color: var(--text-muted); }
    .ex-detail td { padding: .3rem .4rem; border-bottom: 1px solid var(--surface-border, var(--border-color)); }
    .ex-peek-actions { margin-top: .9rem; display: flex; gap: .5rem; }

    /* [UIM.1] El alcance que la pantalla se puso sola, anunciado. */
    .ex-alcance {
      display: flex; align-items: flex-start; gap: .45rem; margin: 0 0 .5rem;
      padding: .45rem .6rem; border-radius: 6px; background: var(--surface-hover, var(--neutral-100));
      font-size: .78rem; line-height: 1.4; color: var(--text-main);
    }
    .ex-alcance i { margin-top: .12rem; color: var(--text-muted); }

    /* [UIM.8] Sólo con angosto(): la barra que ordena la tabla apilada y las cajas del almacén que decía el pie. */
    .ex-orden-movil { display: flex; align-items: center; flex-wrap: wrap; gap: 0 .9rem; margin: 0 0 .25rem; font-size: .78rem; }
    .ex-orden-movil-lbl { color: var(--text-muted); }
    .ex-orden-movil .surf-sort { width: auto; min-height: var(--tap-min); }
    .ex-orden-movil .surf-sort[aria-pressed="true"] { color: var(--action); font-weight: 600; }
    .ex-orden-movil .surf-sort[aria-pressed="true"] i { opacity: 1; }
    .ex-tot-movil { margin: .35rem 0 0; font-size: .78rem; color: var(--text-muted); }
    .ex-tot-movil strong { color: var(--text-main); font-variant-numeric: tabular-nums; }

    @media (max-width: 48rem) { .ex { padding: .6rem .6rem 0; } .ex-search { flex: 1 1 100%; } }
  `],
})
export class AlmacenExistenciaComponent implements OnInit {
  private readonly api = inject(ExistenciaApiService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly rows = signal<ExistenciaRow[]>([]);
  readonly columns = signal<ExistenciaColumn[]>([]);
  readonly totals = signal<ExistenciaTotals | null>(null);
  readonly freshness = signal<ExistenciaFreshness[]>([]);
  readonly loading = signal(false);
  readonly total = signal(0);
  readonly page = signal(1);
  readonly pageSize = signal(50);

  /** [UIM.1] true = el contenedor no da para la rejilla; el almacén pasa a ser alcance. */
  readonly angosto = signal(false);
  /** true = el alcance de un solo almacén lo puso la pantalla, no la persona. Sólo eso se devuelve. */
  alcanceAuto = false;

  fSearch = '';
  /** `[EX.7]` Proveedor elegido. `null` = todos. */
  fSupplier: string | null = null;
  fWarehouses: string[] = [];
  fBucket: string[] = [];
  fHideZero = true;
  readonly fOnlyUnverified = signal(false);
  private sortBy = 'valor';
  private sortDir = 'desc';

  readonly search$ = new Subject<string>();

  readonly bucketOpts = [
    { label: 'Agotado', value: 'agotado' },
    { label: 'Bajo mínimo', value: 'bajo_minimo' },
    { label: 'Bajo reorden', value: 'bajo_reorden' },
    { label: 'Sano', value: 'sano' },
    { label: 'Sobrestock', value: 'sobrestock' },
  ];
  readonly whOpts = computed(() => this.columns().map((c) => ({ label: `${c.code} · ${c.name}`, value: c.code })));

  // ── `[EX.7]` Buscador por proveedor ────────────────────────────────────────────────────────
  private readonly suppliers = signal<ExistenciaSupplier[]>([]);
  /** Productos activos SIN proveedor: los que se caen de la tabla al filtrar. Ver `cargarFiltros`. */
  readonly sinProveedor = signal(0);
  /** `null` mientras no se pudo leer: «no sé» no es «no hay» (ADR-056). */
  readonly filtrosError = signal(false);
  /** El conteo de SKUs va en la etiqueta: un proveedor con 1 y uno con 400 no se eligen igual. */
  readonly supplierOpts = computed(() =>
    this.suppliers().map((s) => ({ label: `${s.name} · ${s.skus}`, value: s.id })));
  /** Hay filtro de proveedor puesto Y hay productos sin clasificar que quedaron fuera. */
  readonly avisoSinProveedor = computed(() => !!this.fSupplier && this.sinProveedor() > 0);

  private cargarFiltros(): void {
    this.api.filtros()
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((r) => {
        if (!r) {
          // Un selector vacío se lee como «no hay proveedores». Se DECLARA que no se pudo leer.
          this.filtrosError.set(true);
          return;
        }
        this.filtrosError.set(false);
        this.suppliers.set(r.suppliers || []);
        this.sinProveedor.set(Number(r.sin_proveedor) || 0);
      });
  }

  // Side-peek
  readonly peek = signal(false);
  readonly detail = signal<ExistenciaDetailRow[]>([]);
  private peekRow: ExistenciaRow | null = null;
  readonly peekTitle = signal('');
  readonly peekSub = signal('');

  ngOnInit(): void {
    // [EX.U] La unidad elegida se recuerda; sin nada guardado manda el default (cajas).
    this.cargarUnidad();
    this.search$.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.reload(1));
    this.escucharAncho();
    this.cargarFiltros();   // [EX.7] va en paralelo con la tabla: no la bloquea si tarda
    this.reload(1);
  }

  // ── [UIM.1] Alcance angosto ────────────────────────────────────────────────────────────────

  /**
   * ⚠️ Acá SÍ va `matchMedia` y no una consulta de contenedor, y no es un descuido de la regla
   * §76 de DESIGN.md: una consulta de contenedor decide ESTILO, y lo que hace falta acá es
   * decidir QUÉ SE PIDE AL SERVIDOR. CSS no puede elegir cuál de los 22 almacenes traer. El
   * apilado —que sí es estilo— lo sigue resolviendo `@container` en dense-table.css; esto sólo
   * decide el alcance del dato. Son dos decisiones distintas y por eso usan dos herramientas.
   *
   * 34rem = 544 px, el mismo umbral que `.dt-stack`. Si alguien mueve uno tiene que mover el otro.
   */
  private escucharAncho(): void {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 34rem)');
    const aplicar = (angosto: boolean) => {
      this.angosto.set(angosto);
      if (angosto) this.acotarAlcance();
      else this.soltarAlcance();
    };
    aplicar(mq.matches);
    const onChange = (e: MediaQueryListEvent) => aplicar(e.matches);
    mq.addEventListener('change', onChange);
    this.destroyRef.onDestroy(() => mq.removeEventListener('change', onChange));
  }

  /**
   * Una matriz en un teléfono tiene que PERDER UN EJE: el almacén deja de ser columna y pasa a ser
   * alcance. No se inventa un camino nuevo — se usa el filtro de almacenes que ya existía, así que
   * el servidor devuelve UNA columna por el mismo camino de siempre (`existencia.service.ts`
   * filtra las columnas por `codes`).
   *
   * ⛔ Si el operador ya eligió almacenes a mano, no se le toca la elección: sólo se acota cuando
   * el alcance estaba abierto.
   */
  private acotarAlcance(): void {
    if (this.fWarehouses.length >= 1) return;
    const primero = this.columns()[0]?.code;
    if (!primero) return; // todavía no llegaron las columnas: se reintenta al recibirlas
    this.fWarehouses = [primero];
    this.alcanceAuto = true;
    this.reload(1);
  }

  /** Al volver a ancho se devuelve lo que la pantalla se puso sola, nunca lo que eligió la persona. */
  private soltarAlcance(): void {
    if (!this.alcanceAuto) return;
    this.alcanceAuto = false;
    this.fWarehouses = [];
    this.reload(1);
  }

  reload(page?: number): void {
    if (page) this.page.set(page);
    this.loading.set(true);
    this.api.list({
      search: this.fSearch,
      supplier_id: this.fSupplier || undefined,
      warehouse_ids: this.fWarehouses,
      bucket: this.fBucket.length === 1 ? this.fBucket[0] : undefined,
      hide_zero: this.fHideZero,
      only_unverified: this.fOnlyUnverified(),
      sort_by: this.sortBy, sort_dir: this.sortDir,
      page: this.page(), pageSize: this.pageSize(),
    }).pipe(
      // Empty ≠ error de red: si truena, se avisa y no se pinta una tabla vacía silenciosa.
      catchError(() => of(null)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((r) => {
      this.loading.set(false);
      if (!r) return;
      this.rows.set(r.rows || []);
      if (r.columns?.length) this.columns.set(r.columns);
      this.totals.set(r.totals);
      this.freshness.set(r.freshness || []);
      this.total.set(r.total || 0);
      // [UIM.1] En la primera carga las columnas todavía no existían, así que el alcance angosto
      // no tenía cuál elegir. Acá ya llegaron: se reintenta una sola vez (el guard de
      // `acotarAlcance` corta en cuanto hay alcance, así que no hay lazo).
      if (this.angosto()) this.acotarAlcance();
    });
  }

  onPage(e: PaginatorState): void {
    this.pageSize.set(e.rows || 50);
    this.reload(Math.floor((e.first || 0) / (e.rows || 50)) + 1);
  }

  onSort(e: any): void {
    const map: Record<string, string> = { sku: 'sku', nombre: 'nombre', existencia: 'existencia', valor: 'valor' };
    this.sortBy = map[e.field] || 'valor';
    this.sortDir = e.order === 1 ? 'asc' : 'desc';
    this.reload(1);
  }

  /**
   * `[UIM.8]` La barra «Ordenar» de la tabla apilada: los mismos campos que el encabezado (que apilado no se ve) y el
   * mismo orden del servidor. Tocar el activo invierte la dirección; uno nuevo arranca en la útil (texto A→Z, cifra
   * de mayor a menor), igual que `toggleSort` en las demás listas.
   */
  readonly ordenesMovil = [
    { campo: 'valor', texto: 'Valor', inicial: 'desc' },
    { campo: 'existencia', texto: 'Total', inicial: 'desc' },
    { campo: 'nombre', texto: 'Producto', inicial: 'asc' },
    { campo: 'sku', texto: 'SKU', inicial: 'asc' },
  ] as const;
  ordenarMovil(campo: string): void {
    const o = this.ordenesMovil.find((x) => x.campo === campo);
    this.sortDir = this.sortBy === campo ? (this.sortDir === 'asc' ? 'desc' : 'asc') : (o?.inicial ?? 'desc');
    this.sortBy = campo;
    this.reload(1);
  }
  ordenActivo(campo: string): boolean { return this.sortBy === campo; }
  ordenIcono(campo: string): string {
    return sortIcon({ field: this.sortBy, dir: this.sortDir === 'asc' ? 'asc' : 'desc' }, campo);
  }

  soloSinUnidad(): void { this.fOnlyUnverified.set(true); this.reload(1); }

  cell(r: ExistenciaRow, code: string): ExistenciaCell | null { return r.cells?.[code] ?? null; }

  /**
   * El rótulo de la unidad nativa. ⚠️ Kepler a veces guarda ahí un NÚMERO (el gramaje de la bolsa:
   * '500', '250') en vez del nombre: concatenarlo daba "298 500", que no se lee como nada. En ese
   * caso va "u." y el gramaje queda en el tooltip. Misma regla que en compras-pedido-real.
   */
  natU(cl: ExistenciaCell): string {
    const raw = (cl.natu || '').trim();
    if (!raw) return 'u';
    return /^[\d.]+$/.test(raw) ? 'u' : raw.toLowerCase();
  }

  // ─────────────── [EX.U] La unidad en la que se LEE la matriz ───────────────
  //
  // Pedido de Edgar (2026-09-12): *"aquí debería tener un selector de en qué unidad de medida se
  // quiere ver, y la unidad de medida. Nosotros siempre usaremos por default cajas."*
  //
  // La pantalla mostraba números sin decir NUNCA en qué unidad estaban (salvo en las celdas con
  // el peldaño contradicho). Dos lecturas posibles y ninguna rotulada es justo la confusión que
  // costó el `UxC = 1` sobre una caja de 58.
  //
  // ⛔ No convierte nada: las dos cifras vienen del backend. `q` es la cantidad nativa DIVIDIDA
  // por el factor del almacén (ADR-055: el divisor es de presentación) y `nat` es lo que el ERP
  // guarda. Cambiar de unidad acá no recalcula: elige cuál de las dos se muestra.
  readonly unidad = signal<'caja' | 'nativa'>('caja');

  // ─────────────── [EX.U2] Cajas, paquetes y piezas — sin decimales de caja ───────────────
  //
  // Pedido (2026-10-12): *"no las quiero en decimales, tiene que mostrar cajas, paq y pz, no
  // 333.7"*. Se calcula UNA vez por página (computed sobre `rows`) y no en cada ciclo de
  // detección: son ~50 filas × ~9 almacenes.
  private readonly vista = computed(() => {
    const m = new Map<string, {
      celdas: Record<string, DesgloseParte[]>;
      total: { partes: DesgloseParte[]; aprox: boolean } | null;
    }>();
    for (const r of this.rows()) {
      const celdas: Record<string, DesgloseParte[]> = {};
      const llaves = new Set<string>();
      let nat = 0;
      let esc: ExistenciaCell | null = null;
      for (const [code, cl] of Object.entries(r.cells || {})) {
        // Sin `bf` (un backend anterior) no se adivina el divisor: va la cantidad en su unidad.
        celdas[code] = desglosar(cl.nat, cl.bf ?? 1, cl.pf, cl.natu, cl.pu);
        if (!cl.rung && (cl.nat ?? 0) > 0) {
          llaves.add(`${cl.bf ?? 1}|${cl.pf ?? ''}|${rotuloUnidad(cl.natu)}`);
          nat += cl.nat ?? 0;
          esc = cl;
        }
      }
      let total: { partes: DesgloseParte[]; aprox: boolean } | null;
      if (r.total_cajas == null) total = null;
      else if (!esc) total = { partes: [{ n: 0, u: 'cj' }], aprox: false };
      else if (llaves.size === 1) total = { partes: desglosar(nat, esc.bf ?? 1, esc.pf, esc.natu, esc.pu), aprox: false };
      // Escaleras distintas entre almacenes: sumar las piezas sueltas de uno con las de otro
      // mezclaría empaques. La caja es lo único común → cajas enteras, marcado como aproximado.
      else total = { partes: [{ n: Math.round(r.total_cajas), u: 'cj' }], aprox: true };
      m.set(r.product_id, { celdas, total });
    }
    return m;
  });

  partesCelda(r: ExistenciaRow, code: string): DesgloseParte[] {
    return this.vista().get(r.product_id)?.celdas[code] ?? [];
  }

  totalRow(r: ExistenciaRow) { return this.vista().get(r.product_id)?.total ?? null; }

  /** Qué cuenta la celda, dicho completo: el desglose, la cantidad base y el empaque usado. */
  cajaTitle(code: string, cl: ExistenciaCell): string {
    const base = rotuloUnidad(cl.natu);
    const partes = desglosar(cl.nat, cl.bf ?? 1, cl.pf, cl.natu, cl.pu);
    const emp = (cl.bf ?? 1) > 1
      ? ` · caja de ${(cl.bf ?? 1).toLocaleString('es-MX')} ${base}`
        + (cl.pf ? `, paquete de ${cl.pf.toLocaleString('es-MX')} ${base}` : '')
      : ' · sin factor de caja';
    const nf = cl.nf ? `. ${this.nfTitle(cl)}` : '';
    return `${desgloseTexto(partes)} en ${code} = ${(cl.nat ?? 0).toLocaleString('es-MX')} ${base}${emp}${nf}`;
  }

  totalTitle(r: ExistenciaRow): string {
    const t = this.totalRow(r);
    const cjs = r.total_cajas == null ? '' : ` (${r.total_cajas.toLocaleString('es-MX')} cajas)`;
    if (t?.aprox) {
      return `Los almacenes de este producto no usan el mismo empaque, así que las piezas sueltas no `
        + `se pueden sumar entre ellos: el total va en cajas enteras${cjs}.`;
    }
    return `Suma de los almacenes con unidad verificada${cjs}. Las celdas que no se pudieron convertir `
      + 'quedan fuera y se declaran en el aviso de arriba.';
  }

  /** Se recuerda por usuario. Si el almacenamiento falla (ventana privada), el default manda. */
  setUnidad(u: 'caja' | 'nativa'): void {
    this.unidad.set(u);
    try { localStorage.setItem('ex.unidad', u); } catch { /* sin persistencia, no es crítico */ }
  }

  private cargarUnidad(): void {
    try {
      const u = localStorage.getItem('ex.unidad');
      if (u === 'nativa' || u === 'caja') this.unidad.set(u);
    } catch { /* el default ya es 'caja' */ }
  }

  /**
   * ⛔ El total SIEMPRE va en cajas, también cuando la matriz se lee en unidad del ERP — y por eso
   * en ese modo se rotula. Sumar la unidad nativa entre almacenes da un número que no está en
   * ninguna unidad: uno guarda kg, otro paquetes, otro piezas. La caja es la única que los dos
   * ERPs declaran. Es la misma regla que el backend aplica al armar el rollup.
   */
  totalTitulo(): string {
    return this.unidad() === 'nativa'
      ? 'El total va en cajas, paquetes y piezas aunque la matriz se lea en la unidad del ERP: '
        + 'sumar kg con paquetes y con piezas sin la caja da un número que no está en ninguna unidad.'
      : 'Suma de las celdas medibles en cajas, paquetes y piezas. Si los almacenes usan empaques '
        + 'distintos va en cajas enteras con ≈. Las que no se pudieron convertir quedan fuera y se '
        + 'declaran en el aviso de arriba.';
  }

  /** Qué es exactamente la cifra nativa de esta celda, y en qué se diferencia de la de cajas. */
  natTitle(r: ExistenciaRow, code: string, cl: ExistenciaCell): string {
    const u = this.natU(cl);
    const n = (cl.nat ?? 0).toLocaleString('es-MX');
    const cajas = cl.q != null && !cl.rung
      ? ` · en cajas serían ${desgloseTexto(desglosar(cl.nat, cl.bf ?? 1, cl.pf, cl.natu, cl.pu))}` : '';
    return `${n} ${u} en ${code}, tal como lo guarda su ERP — sin dividir ni convertir${cajas}.`;
  }

  bClass(b?: string): string { return b ? `b-${b}` : ''; }

  kpis(t: ExistenciaTotals): MetricStripItem[] {
    const items: MetricStripItem[] = [
      { label: 'Valor del inventario', value: t.valor ?? 0, format: 'currency', tone: 'brand' },
      { label: 'Productos con existencia', value: t.skus },
    ];
    if (t.celdas_sin_valuar) {
      items.push({ label: 'Sin unidad verificada', value: t.skus_sin_valuar, tone: 'warn' });
    }
    // [W1.0/W1.3] Distinto de "sin unidad verificada": acá la celda SÍ entró al total, pero con un
    // divisor que ninguna fuente respalda. El total no puede leerse como si todo tuviera factor.
    if (t.celdas_sin_factor) {
      items.push({ label: 'Sin factor de caja', value: t.skus_sin_factor, tone: 'warn' });
    }
    return items;
  }

  /** [W1.0/W1.3] Por qué esta celda lleva grado. Dos causas distintas, dos textos distintos. */
  nfTitle(cl: ExistenciaCell): string {
    return cl.nf === 'peso'
      ? 'Este producto se mide en peso y el divisor cuenta piezas por caja: la cifra en cajas no es comparable.'
      : 'Ninguna fuente declara cuántas unidades hacen una caja de este producto. Se está dividiendo por 1, o sea la cifra es la cantidad suelta.';
  }

  /**
   * [W1.0/W1.3] El texto del banner. Se declara la CAUSA, no sólo el conteo.
   *
   * ⭐ `[U.VA.1]` — **y la causa son DOS, no una.** Hasta el 2026-10-15 esta frase decía
   * "un divisor que ninguna fuente respalda" para TODAS, y medido contra prod eso era falso en
   * **3 de cada 4**: de 1,833 celdas, **1,335 (73 %) son de PESO** —el producto se mide en kilos
   * y el divisor cuenta piezas por caja— y sólo 498 son de factor sin declarar.
   *
   * ⛔ Lo que lo hacía invisible es que **la pantalla YA sabía la diferencia**: cada celda lleva
   * `nf: 'peso' | 'sin_factor'` con su propio tooltip. Se perdía al totalizar, o sea justo en la
   * única frase que se lee sin pasar el mouse. Un agregado que colapsa dos causas manda a la
   * gente a arreglar la equivocada: el peso se resuelve vendiendo por kilo, el otro pidiéndole
   * a alguien que declare el factor.
   */
  sinFactorTexto(t: ExistenciaTotals): string {
    const peso = t.celdas_sin_factor_peso ?? 0;
    const sinDato = t.celdas_sin_factor - peso;
    const cabeza = `${t.skus_sin_factor} productos (${t.celdas_sin_factor} celdas) suman al total de cajas `
      + 'con un divisor que no es comparable: van marcadas con ° y su cifra es la cantidad suelta, no cajas.';
    if (!peso) return cabeza;
    if (!sinDato) {
      return `${cabeza} Todas son productos que se miden en PESO: el divisor cuenta piezas por caja.`;
    }
    return `${cabeza} ${peso} son productos que se miden en PESO (el divisor cuenta piezas por caja) `
      + `y ${sinDato} no tienen factor declarado por ninguna fuente. Se arreglan distinto.`;
  }

  /**
   * KX — el valor lleva su procedencia Y su metodo. Son dos cosas distintas y las dos hacen
   * falta: de donde salio el costo (ERP o catalogo) y que significa ese costo (promedio de la
   * historia de compras, no lo que costaria reponerlo hoy: la mediana va 2% por debajo del
   * ultimo costo conocido). Devuelve null cuando no hay nada que declarar.
   */
  valuacionTexto(t: ExistenciaTotals): string | null {
    if (!t.valor) return null;
    // [EX.H0b] Decía «costo PROMEDIO del ERP (toda la historia de compras)». Medido el 2026-11-06 con
    // dos métodos: kdik.c16 casa con el costo de la ÚLTIMA ENTRADA en ≈99 % y con el promedio en 0–0.3 %.
    const base = 'El valor está al costo de la ÚLTIMA ENTRADA del ERP en cada almacén (lo que costó la '
      + 'última mercancía que entró), no al promedio ni al de reposición. Para el valor a costo '
      + 'estándar, cierre por cierre, está «Consulta históricos».';
    if (!t.celdas_sin_costo_erp) return base;
    return `${base} Y ${t.celdas_sin_costo_erp} celdas se valuaron con el catalogo porque el ERP `
      + 'no dio su costo para ese almacen — Wincaja entero entra aca por ahora.';
  }

  /** KX — un 0 es la salud esperada; cualquier otra cosa es el catalogo valuando bultos. */
  costoInvertidoTexto(t: ExistenciaTotals): string {
    return `${t.celdas_costo_invertido} celdas usan el costo con impuesto porque en esos productos `
      + 'el catalogo trae sus dos columnas de costo en unidades distintas (el costo base viene por '
      + 'bulto). Se corrigio al vuelo, pero el dato maestro sigue mal.';
  }

  sinValuarTexto(t: ExistenciaTotals): string {
    const arb = t.arbitrado
      ? ` Por lo que se pagó valdrían ~${this.money(t.arbitrado)}, cifra de referencia para revisar — no publicable.`
      : '';
    return `${t.skus_sin_valuar} productos (${t.celdas_sin_valuar} celdas) no se pueden convertir a cajas: `
      + `el costo de compra contradice el divisor de ese almacén. Se muestra la cantidad suelta con su unidad. `
      + `No valen cero: no se están midiendo.${arb}`;
  }

  rungTitle(r: ExistenciaRow, code: string, cl: ExistenciaCell): string {
    const raw = (cl.natu || '').trim();
    const u = /^[\d.]+$/.test(raw) ? `unidades de ${raw}` : this.natU(cl);
    const dir = cl.rung === 'x1_inflada'
      ? 'el divisor de cajas es más chico de lo que el costo justifica'
      : 'el divisor de cajas es más grande de lo que el costo justifica';
    return `No se puede convertir a cajas: ${dir}. Lo que sí es verdad: hay `
      + `${(cl.nat ?? 0).toLocaleString('es-MX')} ${u} en ${code}. Clic para ver el desglose.`;
  }

  valorTitle(r: ExistenciaRow): string {
    if (!r.sin_valuar) return '';
    return `${r.sin_valuar} de ${r.n_almacenes} almacenes quedan fuera de este valor: su unidad no está `
      + 'verificada. El total de la red los excluye y los declara aparte.';
  }

  detailRungTitle(d: ExistenciaDetailRow): string {
    return `Usamos ${d.dbf} unidades por caja, pero lo que se pagó implica ${d.dbf_esperado}. `
      + `Mientras no se resuelva, esta celda no se convierte ni se valúa.`
      + (d.arbitrado ? ` Por lo pagado valdría ~${this.money(d.arbitrado)} (referencia).` : '');
  }

  /**
   * La cabecera muestra el rótulo corto (PH, MA, …), así que el CÓDIGO va acá: es la llave con la
   * que se une contra el ERP y el operador la necesita para reclamar sobre una celda.
   */
  colTitle(c: ExistenciaColumn): string {
    const f = this.freshness().find((x) => this.ramaOf(c.code) === x.rama);
    const edad = f ? ` · dato de hace ${this.edad(f.minutos)}` : '';
    return `${c.code} · ${c.name}${c.es_hub ? ' (centro de distribución)' : ''}${edad}`;
  }

  /**
   * Kepler alimenta 01-06. ⚠️ Esto decía que Wincaja alimentaba el CEDIS 00 (BPIRAPUATO) y los dos
   * de Morelia: **ya no**. Morelia migró (32 el 08-sep, 30 el 19-sep) y el CEDIS cortó a Kepler el
   * 2026-09-30, así que no queda ninguna rama en `live_on_wincaja` (mig `20260930150000`).
   */
  private ramaOf(code: string): string {
    return (code === '00' || code.startsWith('MD-')) ? 'wincaja' : 'kepler';
  }

  /** Marca la columna cuyo feed pasó de 3 h: quien lee UNA columna tiene que ver que es de ayer. */
  staleCol(c: ExistenciaColumn): boolean {
    const f = this.freshness().find((x) => this.ramaOf(c.code) === x.rama);
    return !!f && f.minutos > 180;
  }

  /**
   * El umbral de la píldora. ⚠️ Provisional y declarado: `wincaja.v_stock` NO tiene sensor en
   * `db-health` (los que hay miden la VENTA de Wincaja, no la existencia), así que hasta que lo
   * tenga se usa un umbral local en vez de inventar uno con cara de oficial.
   */
  staleFor(f: ExistenciaFreshness): number {
    // [EX-PERF.3] la tabla se calcula sobre una foto que el servidor renueva cada ~45 s y da por
    // vencida a los 5 min; si la píldora pasa de eso, algo trabó la recarga y se tiene que ver.
    if (f.rama === 'foto') return 300;
    return f.rama === 'kepler' ? 900 : 3600 * 8;
  }

  private edad(min: number): string {
    if (min < 90) return `${Math.round(min)} min`;
    const h = min / 60;
    return h < 48 ? `${h.toFixed(1)} h` : `${Math.round(h / 24)} días`;
  }

  whTot(t: ExistenciaTotals, code: string) { return t.per_warehouse?.find((w) => w.code === code) ?? null; }
  whTotTitle(t: ExistenciaTotals, code: string): string {
    const w = this.whTot(t, code);
    if (!w) return '';
    const sv = w.sin_valuar ? ` · ${w.sin_valuar} celdas sin valuar, fuera de esta suma` : '';
    return `${w.skus_con_existencia} productos con existencia · ${this.money(w.valor)}${sv}`;
  }

  open(r: ExistenciaRow): void {
    this.peekRow = r;
    this.peekTitle.set(`${r.sku} · ${r.nombre}`);
    this.peekSub.set(r.sin_valuar
      ? `${r.sin_valuar} almacén(es) con la unidad sin verificar`
      : `${r.n_almacenes} almacén(es) con existencia`);
    this.detail.set([]);
    this.peek.set(true);
    this.api.detail(r.product_id).pipe(catchError(() => of({ product: null, rows: [] })), takeUntilDestroyed(this.destroyRef))
      .subscribe((d) => this.detail.set(d.rows || []));
  }

  /** Q.4 — navega a su lugar de arreglo CON el filtro puesto. */
  verEnPedido(): void {
    if (!this.peekRow) return;
    this.router.navigate(['/compras/pedido'], { queryParams: { search: this.peekRow.sku } });
  }

  // null NO es cero. Un importe ausente significa "no se está midiendo" y se dibuja como raya:
  // $0 se lee "no cuesta nada", que es la mentira que esta pantalla existe para quitar.
  money(v: number | string | null | undefined): string {
    if (v === null || v === undefined || v === '') return '—';
    return (Number(v) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
  }
}
