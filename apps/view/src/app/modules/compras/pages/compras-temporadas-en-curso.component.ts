import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { warehouseName, type EnCursoTemporada, type LuzEnCurso, type LuzSucursalEnCurso } from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { TemporadasService } from '../temporadas.service';
import { motivoTemporadas } from '../temporadas-reglas';
import {
  ETIQUETA_LUZ, LUZ_POR_SUCURSAL, MENOR_DINERO, avisosEnCurso, cantidadDe, cuentasPorLuz, diaCorto, enRemate,
  esLuzVista, filasDeLaLuz, fraseEnCurso, ligaAPedido, lineaDeLaTemporada, lucesDeLaTira, luzInicial, porDinero, porQueSinDato,
  productos as nProductos, rematePorSucursal, remateDesde, resumenDeLuz, seCuentanEnOtra, sucursalesDeLaTemporada, totalDeFilas,
  type FilaEnCurso, type LuzVista,
} from '../temporadas-en-curso';

const PESOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const PESOS2 = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Las columnas que cambian con la luz. `accion`: a dónde lleva el botón de la fila (la pantalla no repite esa acción). */
const COLUMNAS: Readonly<Record<LuzVista, { donde: string | null; cantidad: string; dinero: string; accion: 'pedido' | 'productos' | null }>> = {
  falta: { donde: 'Le falta a', cantidad: 'Falta', dinero: 'Falta a precio con impuestos', accion: 'pedido' },
  sobra: { donde: 'Le sobra a', cantidad: 'Sobra', dinero: 'Sobra a costo sin impuestos', accion: 'pedido' },
  remate: { donde: 'Se remata en', cantidad: 'Remate', dinero: 'Remate a costo sin impuestos', accion: null },
  movible: { donde: 'Se mueve', cantidad: 'Movible', dinero: 'Movible a costo sin impuestos', accion: null },
  por_decidir: { donde: null, cantidad: 'Existencia', dinero: 'Existencia a costo sin impuestos', accion: 'productos' },
  sin_medir: { donde: 'Estado', cantidad: 'Existencia', dinero: 'Existencia a costo sin impuestos', accion: null },
};

/** Un renglón del panel del producto: su reparto en una sucursal, con lo que se mueve dicho en palabras. */
interface FilaSucursal extends LuzSucursalEnCurso { readonly nombre: string; readonly mueve: string }

/**
 * `[PQ.97]` R1 C3 — Compras › Temporadas › «En curso». Ficha «Temporadas: el semáforo de la temporada en curso y el
 * remate» (D1–D15), tipo `bandeja`. Una sola pregunta: ¿qué hay que decidir de la temporada que se está vendiendo?
 * Antes del cierre abre en Falta; desde el cierre, en Remate (la misma pantalla en dos momentos).
 *
 * Sólo lee: cada luz lleva a la pantalla donde se actúa (Falta y Sobra a Pedido, Por decidir a Productos). Lo que
 * todavía no tiene a dónde llevar (el traspaso sugerido de Movible, R3; el precio del remate, que pone Mercadotecnia)
 * no tiene botón. El dinero llega calculado del servidor, también el de cada sucursal: aquí no se valora nada.
 */
@Component({
  selector: 'app-compras-temporadas-en-curso',
  standalone: true,
  imports: [
    FormsModule, ButtonModule, TableModule, SelectModule, InputTextModule, LoadStateComponent, MetricStripComponent,
    FreshnessPillComponent, SegmentedComponent, SidePeekComponent, SucursalPipe, ContextHelpComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './compras-temporadas-en-curso.component.css',
  template: `
    <div class="surf-page enc-page">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <button type="button" class="enc-volver" (click)="volver()">
            <i class="pi pi-arrow-left" aria-hidden="true"></i> Calendario de temporadas
          </button>
          <h1>{{ v() ? v()!.temporada + ' ' + v()!.year : 'Temporada en curso' }}</h1>
          @if (v()) { <p class="surf-page-sub">{{ linea() }}</p> }
        </div>
        <div class="enc-head-acc">
          @if (v(); as x) {
            <app-freshness-pill measures="data" label="Calculado" [since]="x.calculado_at" [staleAfterSec]="900" />
            <app-context-help topic="temporadas-en-curso" label="Qué es cada cifra" />
          }
        </div>
      </header>

      @if (v(); as x) {
        <!-- §Q.1: la respuesta primero, en palabras; las cifras de abajo la desglosan. -->
        <p class="enc-respuesta" role="status">{{ fraseVista() }}</p>
        @if (x.corte) {
          <p class="enc-nota">Venta contada hasta el {{ dia(x.corte) }}, el último día completo de {{ x.corte_lo_fija | sucursal }}, la sucursal más atrasada.</p>
        }
        @for (a of avisos(); track a) { <p class="enc-advertencia">{{ a }}</p> }
        @if (x.estado === 'listo') {
          <!-- La tira ES el filtro (AB.48): cada luz con su dinero y cuántos productos, en la sucursal elegida (B1). -->
          <app-metric-strip [items]="kpis()" density="compact" [selected]="luz()" (drill)="cambiarLuz($event)" [instant]="true"
                            ariaLabel="Las cifras de la temporada: elige una para ver sus productos" />
          @if (pendientes(); as pe) {
            <!-- Lo que no es inventario y sí espera a alguien: decidir productos y revisar los que salieron sin dato. -->
            <div class="enc-pend">
              @if (pe.decidir.productos) {
                <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [attr.aria-pressed]="luz() === 'por_decidir'"
                        (click)="cambiarLuz('por_decidir')"><span class="p-button-label">Decidir productos ({{ pe.decidir.productos }})</span></button>
                <span class="enc-sel">@if (pe.decidir.dinero !== null) { {{ pesos(pe.decidir.dinero) }} de existencia a costo sin impuestos }@if (pe.decidir.sinDinero) { · {{ pe.decidir.sinDinero }} sin costo }</span>
              }
              @if (pe.sinDato) {
                <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [attr.aria-pressed]="luz() === 'sin_medir'"
                        (click)="cambiarLuz('sin_medir')"><span class="p-button-label">Ver sin dato ({{ pe.sinDato }})</span></button>
              }
            </div>
          }
        }
      }

      <app-load-state class="dt-scope" [loading]="cargando()" [error]="error()" [isEmpty]="vacia()" [skeletonRows]="8" errorTitle="No se pudo cargar la temporada"
                      [emptyIcon]="vacioIcono()" [emptyTitle]="vacioTitulo()" [emptyHint]="vacioPista()" (retry)="cargar()">
        @if (v(); as x) {
          @if (luz() === 'remate') {
            <app-segmented [options]="opcionesRemate" [value]="vistaRemate()" (valueChange)="cambiarVistaRemate($event)"
                           ariaLabel="El remate, por almacén o por producto" />
          }

          @if (luz() === 'remate' && vistaRemate() === 'sucursal') {
            <!-- ===== Remate por sucursal ===== -->
            <p-table [value]="remateSuc()" dataKey="almacen" class="enc-table dt-stack surf-table surf-table--plain surf-table--sticky" size="small"
                     [rowHover]="true" [tableStyle]="{ 'min-width': '36rem' }" sortField="dinero" [sortOrder]="-1" ariaLabel="Remate por almacén">
              <ng-template #header>
                <tr>
                  <th pSortableColumn="nombre">Almacén <p-sort-icon field="nombre" /></th>
                  <th pSortableColumn="productos" class="comm-num">Productos <p-sort-icon field="productos" /></th>
                  <th pSortableColumn="dinero" class="comm-num">Remate a costo sin impuestos <p-sort-icon field="dinero" /></th>
                  <th><span class="enc-sr">Acciones</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-r>
                <tr>
                  <td role="cell" data-label="Almacén"><span class="enc-pri">{{ r.nombre }}</span></td>
                  <td role="cell" data-label="Productos" class="comm-num">{{ r.productos }}</td>
                  <td role="cell" data-label="Remate a costo sin impuestos" class="comm-num">
                    @if (r.dinero === null) { <span class="enc-falta">sin costo</span> } @else { {{ pesos(r.dinero) }} }
                    @if (r.sinCosto && r.dinero !== null) { <span class="enc-sub">{{ r.sinCosto }} sin costo</span> }
                  </td>
                  <td role="cell" data-label="Acciones">
                    <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" (click)="verRemateDe(r.almacen)"
                            [attr.aria-label]="'Ver productos que se rematan en ' + r.nombre">
                      <span class="p-button-label">Ver productos</span>
                    </button>
                  </td>
                </tr>
              </ng-template>
              <ng-template #footer>
                @if (remateSuc().length) {
                  <tr class="enc-total">
                    <td role="cell" data-label="Almacenes">Total · {{ remateSuc().length }} {{ remateSuc().length === 1 ? 'almacén' : 'almacenes' }}</td>
                    <td></td>
                    <td role="cell" data-label="Remate a costo sin impuestos" class="comm-num">
                      @if (totalRemateSuc() === null) { <span class="enc-falta">—</span> } @else { {{ pesos(totalRemateSuc()!) }} }
                    </td>
                    <td></td>
                  </tr>
                }
              </ng-template>
              <ng-template #emptymessage>
                <tr><td colspan="4" class="enc-nota">Ningún almacén tiene algo para remate.</td></tr>
              </ng-template>
            </p-table>
            @if (remateSuc().length) {
              <p class="enc-total-movil"><span>Total · {{ remateSuc().length }} {{ remateSuc().length === 1 ? 'almacén' : 'almacenes' }}</span>
                <span class="comm-num">@if (totalRemateSuc() === null) { — } @else { {{ pesos(totalRemateSuc()!) }} }</span></p>
            }
          } @else {
            <!-- ===== La lista de una luz ===== -->
            <div class="enc-barra">
              <input pInputText type="search" class="enc-buscar" [value]="busqueda()" (input)="alBuscar($any($event.target).value)"
                     placeholder="Buscar por nombre o SKU" aria-label="Buscar productos por nombre o SKU" autocomplete="off" enterkeyhint="search" />
              @if (filtraSucursal()) {
                <p-select inputId="enc-suc" [options]="opcionesSucursal()" [ngModel]="sucursal()" (ngModelChange)="cambiarSucursal($event)"
                          optionLabel="label" optionValue="value" appendTo="body" ariaLabel="Sucursal" class="enc-suc" />
              } @else if (sucursal()) {
                <span class="enc-sel">{{ etiqueta(luz()) }} es de toda la red: no se filtra por sucursal.</span>
              }
              <span class="enc-sel" aria-live="polite">{{ visibles().length }} de {{ filas().length }}@if (porSucursal()) { en {{ sucursal() | sucursal }} }</span>
            </div>

            <p-table [value]="visibles()" dataKey="sku" class="enc-table dt-stack surf-table surf-table--plain surf-table--sticky" size="small"
                     [rowHover]="true" [tableStyle]="{ 'min-width': '40rem' }" sortField="dinero" [sortOrder]="-1" [ariaLabel]="'Productos de ' + etiqueta(luz())">
              <ng-template #header>
                <tr>
                  <th pSortableColumn="nombre">Producto <p-sort-icon field="nombre" /></th>
                  @if (columnas().donde && !porSucursal()) { <th>{{ columnas().donde }}</th> }
                  <th pSortableColumn="cantidad" class="comm-num">{{ etiquetaCantidad() }} <p-sort-icon field="cantidad" /></th>
                  <th pSortableColumn="dinero" class="comm-num">{{ columnas().dinero }} <p-sort-icon field="dinero" /></th>
                  <th pSortableColumn="ventaU14" class="comm-num">{{ tituloVenta() }} <p-sort-icon field="ventaU14" /></th>
                  @if (columnas().accion) { <th><span class="enc-sr">Acciones</span></th> }
                </tr>
              </ng-template>
              <ng-template #body let-f>
                <tr>
                  <td role="cell" data-label="Producto">
                    <button type="button" class="enc-prod" (click)="abrir(f.p)" [attr.aria-label]="'Ver el detalle de ' + (f.nombre || f.sku)">
                      {{ f.nombre || 'Sin nombre en el catálogo' }}
                    </button>
                    <span class="enc-sub">SKU {{ f.sku }}@if (f.mezclada) { · se vende por pieza y por kilo }</span>
                  </td>
                  @if (columnas().donde && !porSucursal()) {
                    <td role="cell" [attr.data-label]="columnas().donde">@if (f.donde) { {{ f.donde }} } @else { <span class="enc-falta">—</span> }</td>
                  }
                  <td role="cell" [attr.data-label]="etiquetaCantidad()" class="comm-num">{{ cantDe(f.cantidad, f.unidad, f.mezclada) }}</td>
                  <td role="cell" [attr.data-label]="columnas().dinero" class="comm-num">
                    @if (f.dinero === null) { <span class="enc-falta">{{ luz() === 'falta' ? 'sin precio' : 'sin costo' }}</span> } @else { {{ pesos(f.dinero) }} }
                  </td>
                  <td role="cell" [attr.data-label]="tituloVenta()" class="comm-num">{{ cantDe(f.ventaU14, f.unidad, f.mezclada) }}</td>
                  @if (columnas().accion) {
                    <td role="cell" data-label="Acciones">
                      <!-- Neutro a propósito: con muchas filas, el naranja en cada una no distingue nada. -->
                      <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" (click)="ir(f)"
                              [attr.aria-label]="(columnas().accion === 'pedido' ? 'Ver en Pedido ' : 'Decidir en Productos ') + (f.nombre || f.sku)">
                        <span class="p-button-label">{{ columnas().accion === 'pedido' ? 'Ver en Pedido' : 'Decidir' }}</span>
                      </button>
                    </td>
                  }
                </tr>
              </ng-template>
              <ng-template #footer>
                @if (visibles().length) {
                  <tr class="enc-total">
                    <td role="cell" data-label="Productos">Total · {{ visibles().length }} productos</td>
                    @if (columnas().donde && !porSucursal()) { <td></td> }
                    <td></td>
                    <td role="cell" [attr.data-label]="columnas().dinero" class="comm-num">
                      @if (total().dinero === null) { <span class="enc-falta">—</span> } @else { {{ pesos(total().dinero!) }} }
                      @if (total().sinDinero) { <span class="enc-sub">{{ total().sinDinero }} sin {{ luz() === 'falta' ? 'precio' : 'costo' }}</span> }
                      @if (conMenores(); as cm) { <span class="enc-sub">con {{ cm.n }} {{ cm.n === 1 ? 'menor' : 'menores' }}: {{ cm.dinero === null ? '—' : pesos(cm.dinero) }}</span> }
                    </td>
                    <td></td>
                    @if (columnas().accion) { <td></td> }
                  </tr>
                }
              </ng-template>
              <ng-template #emptymessage>
                <tr><td [attr.colspan]="columnasVisibles()" class="enc-nota">{{ sinFilas() }}</td></tr>
              </ng-template>
            </p-table>
            @if (visibles().length) {
              <p class="enc-total-movil"><span>Total · {{ visibles().length }} productos</span>
                <span class="comm-num">@if (total().dinero === null) { — } @else { {{ pesos(total().dinero!) }} }@if (total().sinDinero) { <span class="enc-sub">{{ total().sinDinero }} sin {{ luz() === 'falta' ? 'precio' : 'costo' }}</span> }@if (conMenores(); as cm) { <span class="enc-sub">con {{ cm.n }} {{ cm.n === 1 ? 'menor' : 'menores' }}: {{ cm.dinero === null ? '—' : pesos(cm.dinero) }}</span> }</span></p>
            }

            <!-- D7: lo menor queda a un clic, con su conteo y lo que suma. -->
            @if (menores().length) {
              <button type="button" class="p-button-sm p-button-text p-button-secondary enc-menores" pButton (click)="alternarMenores()">
                <span class="p-button-label">{{ verMenores() ? 'Esconder' : 'Ver' }} {{ menores().length }} {{ textoMenores() }}</span>
              </button>
            }
          }

          <!-- D12: los que se cuentan en otra temporada viva se ven aquí con su nota y no suman. -->
          @if (otras().length) {
            <div class="enc-nota enc-otras">
              Se cuentan en otra temporada y no suman aquí:
              <ul>@for (o of otras(); track o.sku) { <li>{{ o.nombre || 'SKU ' + o.sku }} · en {{ o.donde }}</li> }</ul>
            </div>
          }
        }
      </app-load-state>

      <app-side-peek [open]="!!sel()" (openChange)="!$event && sel.set(null)" [width]="720"
                     [title]="sel()?.nombre || 'Producto'" [subtitle]="selSub()">
        @if (sel(); as p) {
          <div class="enc-peek">
            @if (p.se_cuenta_en; as o) { <p class="enc-advertencia">Se cuenta en {{ o.temporada || 'otra temporada' }} {{ o.year ?? '' }}: aquí no suma.</p> }
            @if (p.unidad_mezclada) { <p class="enc-advertencia">Se vende por pieza y por kilo: sus cantidades no se pueden sumar.</p> }
            @if (!p.medido) { <p class="enc-advertencia">Sin dato: {{ porQue(p.motivo) }}.</p> }
            <dl class="enc-dl">
              <div><dt>Tiene</dt><dd>{{ cantDe(p.existencia, p.unidad, p.unidad_mezclada) }}</dd></div>
              <div><dt>Viene en camino</dt><dd>{{ cantDe(p.en_camino, p.unidad, p.unidad_mezclada) }}</dd></div>
              <div><dt>{{ tituloVendio() }}</dt><dd>{{ cantDe(p.venta_u14, p.unidad, p.unidad_mezclada) }}</dd></div>
              <div><dt>Espera vender de hoy al cierre</dt><dd>{{ cantDe(p.demanda_resto, p.unidad, p.unidad_mezclada) }}</dd></div>
              <div><dt>{{ tituloCola() }}</dt><dd>{{ cantDe(p.demanda_cola, p.unidad, p.unidad_mezclada) }}</dd></div>
              <div><dt>Precio de venta{{ porUnidad(p) }}, con impuestos</dt><dd>@if (p.precio === null) { sin precio } @else { {{ pesos2(p.precio) }} }</dd></div>
              <div><dt>Costo{{ porUnidad(p) }}, sin impuestos</dt><dd>@if (p.costo === null) { sin costo } @else { {{ pesos2(p.costo) }}@if (p.costo_de_lo_que_viene) { <span class="enc-sub">de lo que viene en camino: no tiene costo propio</span> } }</dd></div>
            </dl>
            @if (p.medido) {
              <dl class="enc-dl enc-luces">
                <div><dt>Falta</dt><dd>{{ cantDe(p.falta, p.unidad, p.unidad_mezclada) }} · @if (p.falta_dinero === null) { sin precio } @else { {{ pesos(p.falta_dinero) }} a precio con impuestos }</dd></div>
                <div><dt>Sobra</dt><dd>{{ cantDe(p.sobra, p.unidad, p.unidad_mezclada) }} · @if (p.sobra_dinero === null) { sin costo } @else { {{ pesos(p.sobra_dinero) }} a costo sin impuestos }</dd></div>
                <div><dt>Remate</dt><dd>{{ cantDe(p.remate, p.unidad, p.unidad_mezclada) }} · @if (p.remate_dinero === null) { sin costo } @else { {{ pesos(p.remate_dinero) }} a costo sin impuestos }</dd></div>
                <div><dt>Movible</dt><dd>{{ cantDe(p.movible, p.unidad, p.unidad_mezclada) }} · @if (p.movible_dinero === null) { sin costo } @else { {{ pesos(p.movible_dinero) }} a costo sin impuestos }</dd></div>
              </dl>
            }
            <!-- dt-scope: sin un contenedor medible la tabla no se apila a 390 px y se desplaza de lado dentro del panel. -->
            <div class="dt-scope">
            <p-table [value]="selSucursales()" dataKey="almacen" class="enc-table dt-stack surf-table surf-table--plain" size="small" [tableStyle]="{ 'min-width': '40rem' }">
              <ng-template #header>
                <tr>
                  <th pSortableColumn="nombre">Sucursal <p-sort-icon field="nombre" /></th>
                  <th pSortableColumn="existencia" class="comm-num">Tiene <p-sort-icon field="existencia" /></th>
                  <th pSortableColumn="demanda_resto" class="comm-num">Espera vender <p-sort-icon field="demanda_resto" /></th>
                  <th pSortableColumn="falta" class="comm-num">Falta <p-sort-icon field="falta" /></th>
                  <th pSortableColumn="sobra" class="comm-num">Sobra <p-sort-icon field="sobra" /></th>
                  <th pSortableColumn="remate" class="comm-num">Remate <p-sort-icon field="remate" /></th>
                  <th>Se mueve</th>
                </tr>
              </ng-template>
              <ng-template #body let-s>
                <tr>
                  <td role="cell" data-label="Sucursal">{{ s.nombre }}</td>
                  <td role="cell" data-label="Tiene" class="comm-num">{{ cantDe(s.existencia, p.unidad, p.unidad_mezclada) }}@if (s.en_camino) { <span class="enc-sub">+ {{ cantDe(s.en_camino, p.unidad, p.unidad_mezclada) }} en camino</span> }</td>
                  <td role="cell" data-label="Espera vender" class="comm-num">{{ cantDe(s.demanda_resto, p.unidad, p.unidad_mezclada) }}</td>
                  <td role="cell" data-label="Falta" class="comm-num">{{ cantDe(s.falta, p.unidad, p.unidad_mezclada) }}</td>
                  <td role="cell" data-label="Sobra" class="comm-num">{{ cantDe(s.sobra, p.unidad, p.unidad_mezclada) }}</td>
                  <td role="cell" data-label="Remate" class="comm-num">{{ cantDe(s.remate, p.unidad, p.unidad_mezclada) }}</td>
                  <td role="cell" data-label="Se mueve">@if (s.mueve) { {{ s.mueve }} } @else { <span class="enc-falta">—</span> }</td>
                </tr>
              </ng-template>
            </p-table>
            </div>
            <div class="enc-acc">
              <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" (click)="irAPedidoDe(p)">
                <span class="p-button-label">Ver en Pedido</span>
              </button>
              @if (p.grupo === 'por_decidir') {
                <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" (click)="irAProductos(p.sku)">
                  <span class="p-button-label">Decidir en Productos</span>
                </button>
              }
            </div>
          </div>
        }
      </app-side-peek>
    </div>
  `,
})
export class ComprasTemporadasEnCursoComponent implements OnInit {
  private readonly api = inject(TemporadasService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);

  readonly fecha = signal<string | null>(null);
  readonly v = signal<EnCursoTemporada | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);

  readonly luz = signal<LuzVista>('falta');
  readonly busqueda = signal('');
  readonly sucursal = signal<string | null>(null);
  readonly verMenores = signal(false);
  readonly vistaRemate = signal<'sucursal' | 'producto'>('producto');
  readonly sel = signal<LuzEnCurso | null>(null);

  /** De la dirección, sólo hasta que llegue la temporada: con ella se decide la luz si el enlace no la trae. */
  private luzDeLaDireccion: LuzVista | null = null;
  private vistaDeLaDireccion: 'sucursal' | 'producto' | null = null;

  readonly opcionesRemate: SegOption[] = [{ label: 'Por almacén', value: 'sucursal' }, { label: 'Por producto', value: 'producto' }];

  private readonly productos = computed(() => this.v()?.productos ?? []);
  readonly frase = computed(() => { const x = this.v(); return x ? fraseEnCurso(x) : ''; });
  readonly avisos = computed(() => { const x = this.v(); return x ? avisosEnCurso(x) : []; });
  /** B1: con una sucursal elegida, la frase sigue siendo de toda la red, y lo dice. */
  readonly fraseVista = computed(() => {
    const f = this.frase();
    return this.sucursal() && f ? `En toda la red, ${f.charAt(0).toLowerCase()}${f.slice(1)}` : f;
  });
  readonly linea = computed(() => { const x = this.v(); return x ? lineaDeLaTemporada(x) : ''; });
  readonly cuentas = computed(() => cuentasPorLuz(this.productos()));

  /**
   * La tira (regla 4: de 1 a 4, según el momento). Cada luz con su dinero y sus productos, de la MISMA lista que la
   * tabla y en la sucursal elegida (B1): con una sucursal, su texto lo dice. El total con menores del pie es esta cifra.
   */
  readonly kpis = computed<MetricStripItem[]>(() => {
    const x = this.v();
    if (!x?.totales) return [];
    const suc = this.sucursal();
    return lucesDeLaTira(x).map((l) => {
      const r = resumenDeLuz(this.productos(), l, suc);
      const sin = l === 'falta' ? 'precio' : 'costo';
      // La base de cada monto va en el sub (regla 21): la falta a precio con impuestos; lo demás a costo sin impuestos.
      const partes = [nProductos(r.productos), l === 'falta' ? 'a precio con impuestos' : 'a costo sin impuestos'];
      if (r.sinDinero && r.dinero !== null) partes.push(`${r.sinDinero} sin ${sin}`);
      if (suc) partes.push(`en ${warehouseName(suc)}`);
      const sub = partes.join(' · ');
      const item = { label: ETIQUETA_LUZ[l], drill: l, drillLabel: `Ver los productos de ${ETIQUETA_LUZ[l]}` };
      return r.dinero === null ? { ...item, value: 'Sin dato', format: 'text' as const, sub } : { ...item, value: r.dinero, format: 'currency' as const, sub };
    });
  });

  /** «Por decidir» y «Sin dato»: no son inventario, pero esperan a alguien. Van en su línea, con su botón (de toda la red). */
  readonly pendientes = computed(() => {
    const ps = this.productos();
    const decidir = resumenDeLuz(ps, 'por_decidir');
    const sinDato = this.cuentas().sin_medir;
    return decidir.productos || sinDato ? { decidir, sinDato } : null;
  });

  readonly columnas = computed(() => COLUMNAS[this.luz()]);
  readonly filtraSucursal = computed(() => LUZ_POR_SUCURSAL.has(this.luz()));
  readonly porSucursal = computed(() => this.filtraSucursal() && this.sucursal() !== null);
  readonly etiquetaCantidad = computed(() => (this.porSucursal() && this.luz() === 'movible' ? 'Manda a otras tiendas' : this.columnas().cantidad));
  /** «Venta 8-dic al 21-dic»: los 14 días del ritmo, en el rótulo; con una sucursal elegida, de toda la red. */
  readonly tituloVenta = computed(() => {
    const w = this.v()?.ventanas;
    const base = w ? `Venta ${diaCorto(w.u14.desde)} al ${diaCorto(w.u14.hasta)}` : 'Venta 14 días';
    return this.porSucursal() ? `${base}, toda la red` : base;
  });
  readonly tituloVendio = computed(() => {
    const w = this.v()?.ventanas;
    return w ? `Vendió del ${diaCorto(w.u14.desde)} al ${diaCorto(w.u14.hasta)}` : 'Vendió en 14 días';
  });
  readonly tituloCola = computed(() => {
    const x = this.v();
    return x ? `Y del ${diaCorto(remateDesde(x))} al ${diaCorto(x.cola_hasta)}, ya en remate` : 'Y en el remate';
  });
  readonly columnasVisibles = computed(() => 3 + (this.columnas().donde && !this.porSucursal() ? 1 : 0) + (this.columnas().accion ? 1 : 0) + 1);

  /** Todas las filas de la luz (con la sucursal y la búsqueda), por dinero. */
  readonly filas = computed<FilaEnCurso[]>(() => {
    const fs = filasDeLaLuz(this.productos(), this.luz(), this.porSucursal() ? this.sucursal() : null);
    return filtrarPorBusqueda(fs, this.busqueda(), (f) => [f.nombre, f.sku]).sort(porDinero);
  });
  readonly menores = computed(() => this.filas().filter((f) => f.menor));
  readonly visibles = computed(() => (this.verMenores() ? this.filas() : this.filas().filter((f) => !f.menor)));
  readonly total = computed(() => totalDeFilas(this.visibles()));
  /** I1: con menores escondidos, el pie dice también el total con ellos, que es la cifra de la tira. */
  readonly conMenores = computed(() => {
    if (this.verMenores() || !this.menores().length || this.busqueda().trim()) return null;
    return { n: this.menores().length, dinero: totalDeFilas(this.filas()).dinero };
  });
  readonly textoMenores = computed(() => {
    const t = totalDeFilas(this.menores()).dinero;
    const de = this.luz() === 'falta' ? `de menos de ${PESOS.format(MENOR_DINERO)} o de menos de una pieza` : `de menos de ${PESOS.format(MENOR_DINERO)}`;
    return `${this.menores().length === 1 ? 'producto' : 'productos'} ${de}${t !== null ? ` (suman ${PESOS.format(t)})` : ''}`;
  });
  readonly sinFilas = computed(() => {
    if (this.busqueda().trim()) return 'Ningún producto coincide con la búsqueda.';
    if (this.menores().length && !this.verMenores()) return 'Sólo hay productos menores: están a un clic, abajo.';
    if (this.porSucursal()) return 'Esta sucursal no tiene productos en esta luz.';
    return this.luz() === 'falta' ? 'No falta nada.' : 'Ningún producto en esta luz.';
  });

  readonly opcionesSucursal = computed(() => [
    { label: 'Todas las sucursales', value: null as string | null },
    ...sucursalesDeLaTemporada(this.productos()).map((a) => ({ label: warehouseName(a), value: a as string | null })),
  ]);

  readonly remateSuc = computed(() => rematePorSucursal(this.productos()).map((r) => ({ ...r, nombre: warehouseName(r.almacen) })));
  readonly totalRemateSuc = computed(() => {
    const con = this.remateSuc().filter((r) => r.dinero !== null);
    return con.length ? con.reduce((t, r) => t + (r.dinero as number), 0) : null;
  });
  readonly otras = computed(() => seCuentanEnOtra(this.productos()));

  readonly vacia = computed(() => {
    const x = this.v();
    return !!x && (x.estado !== 'listo' || x.productos.length === 0);
  });
  readonly vacioIcono = computed(() => (this.v()?.estado === 'terminada' ? 'pi-check-circle' : 'pi-calendar'));
  readonly vacioTitulo = computed(() => {
    const x = this.v();
    if (x?.estado === 'sin_corte') return 'Todavía no hay venta con qué medir';
    if (x?.estado === 'terminada') return 'La temporada ya terminó';
    return 'Esta temporada no tiene productos';
  });
  readonly vacioPista = computed(() => {
    const x = this.v();
    if (x?.estado === 'sin_corte') return 'Ninguna sucursal vendió esta temporada en los últimos 14 días.';
    if (x?.estado === 'terminada') return `Su remate se siguió hasta el ${diaCorto(x.cola_hasta)}.`;
    return 'Confírmalos en los productos de la temporada, desde el calendario.';
  });

  readonly selSub = computed(() => {
    const p = this.sel();
    if (!p) return null;
    const u = p.unidad === 'kilo' ? ' · se vende por kilo' : p.unidad === 'pieza' ? ' · se vende por pieza' : '';
    return `SKU ${p.sku}${u}`;
  });
  readonly selSucursales = computed<FilaSucursal[]>(() => {
    const p = this.sel();
    if (!p) return [];
    return p.sucursales.map((s) => {
      const partes: string[] = [];
      if ((s.envia ?? 0) > 0) partes.push(`manda ${cantidadDe(s.envia, p.unidad, p.unidad_mezclada)}`);
      if ((s.recibe ?? 0) > 0) partes.push(`recibe ${cantidadDe(s.recibe, p.unidad, p.unidad_mezclada)}`);
      if ((s.del_cedis ?? 0) > 0) partes.push(`del CEDIS ${cantidadDe(s.del_cedis, p.unidad, p.unidad_mezclada)}`);
      return { ...s, nombre: warehouseName(s.almacen), mueve: partes.join(' · ') };
    }).sort((a, b) => a.nombre.localeCompare(b.nombre));
  });

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    this.fecha.set(q.get('fecha'));
    const luz = q.get('luz');
    this.luzDeLaDireccion = esLuzVista(luz) ? luz : null;
    const vista = q.get('vista');
    this.vistaDeLaDireccion = vista === 'sucursal' || vista === 'producto' ? vista : null;
    this.busqueda.set(q.get('q') ?? '');
    this.sucursal.set(q.get('suc') || null);
    this.verMenores.set(q.get('menores') === '1');
    this.cargar();
  }

  cargar(): void {
    const id = this.fecha();
    if (!id) {
      this.error.set('Falta la temporada: abre «En curso» desde el calendario de temporadas.');
      return;
    }
    this.cargando.set(true);
    this.error.set(null);
    this.api.enCurso(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => {
        this.v.set(x);
        this.luz.set(this.luzDeLaDireccion ?? luzInicial(x));
        this.vistaRemate.set(this.vistaDeLaDireccion ?? (enRemate(x) ? 'sucursal' : 'producto'));
        this.cargando.set(false);
      },
      error: (e) => {
        this.error.set(motivoTemporadas(e, 'leer la temporada en curso'));
        this.cargando.set(false);
      },
    });
  }

  cambiarLuz(l: string): void {
    if (!esLuzVista(l) || l === this.luz()) return;
    this.luz.set(l);
    this.luzDeLaDireccion = l;
    this.verMenores.set(false);
    this.enLaDireccion();
  }

  cambiarVistaRemate(x: string): void {
    this.vistaRemate.set(x === 'sucursal' ? 'sucursal' : 'producto');
    this.vistaDeLaDireccion = this.vistaRemate();
    this.enLaDireccion();
  }

  verRemateDe(almacen: string): void {
    this.sucursal.set(almacen);
    this.cambiarVistaRemate('producto');
  }

  alBuscar(q: string): void {
    this.busqueda.set(q);
    this.enLaDireccion();
  }

  cambiarSucursal(a: string | null): void {
    this.sucursal.set(a || null);
    this.enLaDireccion();
  }

  alternarMenores(): void {
    this.verMenores.update((x) => !x);
    this.enLaDireccion();
  }

  abrir(p: LuzEnCurso): void {
    this.sel.set(p);
  }

  /** El botón de la fila: Falta y Sobra a Pedido con el producto y sus sucursales; Por decidir, a Productos. */
  ir(f: FilaEnCurso): void {
    if (this.columnas().accion === 'productos') { this.irAProductos(f.sku); return; }
    const l = ligaAPedido(f, this.luz(), this.porSucursal() ? this.sucursal() : null);
    void this.router.navigate([l.path], { queryParams: l.query });
  }

  /** El panel: a Pedido con el producto y las sucursales de la luz abierta (Falta o Sobra; si no, las de su falta). */
  irAPedidoDe(p: LuzEnCurso): void {
    const luz: LuzVista = this.luz() === 'sobra' ? 'sobra' : 'falta';
    const f = filasDeLaLuz([p], luz)[0];
    const l = f ? ligaAPedido(f, luz, null) : { path: '/compras/pedido', query: { search: p.sku } };
    void this.router.navigate([l.path], { queryParams: l.query });
  }

  /** A los productos de la temporada, ya buscado (no se teclea otra vez). */
  irAProductos(sku: string): void {
    void this.router.navigate(['/compras/temporadas'], { queryParams: { fecha: this.fecha(), como: 'propuesta', q: sku } });
  }

  volver(): void {
    void this.router.navigate(['/compras/temporadas']);
  }

  /** T.5: la luz, la vista, la búsqueda, la sucursal y «menores» viajan en la dirección, sin recargar ni llenar el historial. */
  private enLaDireccion(): void {
    const q = this.busqueda().trim();
    const url = this.router.createUrlTree([], {
      relativeTo: this.route,
      queryParams: {
        fecha: this.fecha(), luz: this.luz(), vista: this.luz() === 'remate' ? this.vistaRemate() : null,
        q: q || null, suc: this.sucursal(), menores: this.verMenores() ? '1' : null,
      },
    });
    this.location.replaceState(url.toString());
  }

  etiqueta(l: LuzVista): string { return ETIQUETA_LUZ[l]; }
  cantDe(n: number | null, u: LuzEnCurso['unidad'], mezclada: boolean): string { return cantidadDe(n, u, mezclada); }
  porQue(m: LuzEnCurso['motivo']): string { return porQueSinDato(m).toLowerCase(); }
  porUnidad(p: LuzEnCurso): string { return p.unidad_mezclada ? '' : p.unidad === 'kilo' ? ' por kg' : p.unidad === 'pieza' ? ' por pz' : ''; }
  pesos(n: number): string { return PESOS.format(n); }
  pesos2(n: number): string { return PESOS2.format(n); }
  dia(f: string | null): string { return diaCorto(f); }
}
