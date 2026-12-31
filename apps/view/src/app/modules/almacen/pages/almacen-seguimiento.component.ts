import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Subscription } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { DatePickerModule } from 'primeng/datepicker';
import { DialogModule } from 'primeng/dialog';
import { CheckboxModule } from 'primeng/checkbox';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { coincideBusqueda } from '@megadulces/ui-web';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { motivoHttp } from '../shared/http-motivo';
import {
  SeguimientoApi, type FollowUpCandidate, type FollowUpInbox, type FollowUpItem, type FollowUpList, type FollowUpNegatives, type FollowUpRow, type FollowUpUnitDoubt,
} from '../seguimiento/seguimiento.api';
import {
  avisoDelPulso, cantidad, cantidadConSigno, coincide, colaDeLaOpcion, conteos, diaYHora, dichoDeLaDuda, dinero, enPalabras, faltaEquivalencia, filtrar, leerLoQueTrae, lineaDeHistoria,
  lineaDePersona, loContadoPorLugar, nombreDeUnidad, personas, porQueNoSeRectifica, preguntaDeLaDuda, totalConLaEquivalencia,
  rectificable, resultado, resumen, sePuedeVolverAContar, sinFichaPorContar, textoDeRectificada, textoDeSiembra, uxc, type EstadoDePersona, type Filtro,
  aplicaExtras, hayExtras, keplerParaFiltro, motivosParaFiltro, ordenar, personasParaFiltro, SIN_EXTRAS,
  type Direccion, type FiltrosExtra, type OpcionDeFiltro, type Orden,
} from '../seguimiento/seguimiento.logic';

/** El día que se eligió en el calendario, como `YYYY-MM-DD` y sin pasar por UTC. */
function diaISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** «Ana (12)»: el filtro dice cuántas filas te va a dejar antes de que lo elijas. */
function conCuenta(opciones: OpcionDeFiltro[]): { value: string; texto: string }[] {
  return opciones.map((o) => ({ value: o.value, texto: `${o.label} (${o.count})` }));
}

/**
 * ⭐⭐ `[ICR.SEG.4]` **Seguimiento del inventario — la pantalla de Prevención** (C3 del plan del seguimiento; tipo
 * `detalle`: «¿cómo va la lista de este inventario?»).
 *
 * Edgar, 2026-12-10: «Prevención únicamente necesita ver el seguimiento de sus diferencias: cuadra o no cuadra. Una
 * tabla con el orden de los productos por la fórmula (valor y diferencia), producto, UxC, sistema, conteo, diferencia
 * y la rectificación; si es diferencia o mal conteo; al dar clic a un producto, dónde dice que está y los datos
 * necesarios. La ubicación sólo al hacer clic. Lo que dice la sucursal que encontró. El estado de las dos personas.»
 *
 * Arriba, la respuesta (cuántos van y qué fueron); luego quién cuenta y cuánto lleva; abajo, la evidencia. El orden de la
 * tabla lo pone el servidor (lo que no se pudo medir primero, luego el valor de la diferencia).
 *
 * `[ICR.SEG.5]` (C3 de C2b) Prevención rectifica producto por producto (DS9): un clic en la fila o en la ficha y la
 * diferencia contra Kepler al recontar entra al lote del ajuste del inventario (N-A-30 entrada, N-D-30 salida). Se deshace
 * en la ficha mientras el lote no salga a Kepler; la escritura en Kepler la corre Sistemas con su ensayo (DS11).
 *
 * `[ICR.SEG.32]` Lo que la sucursal contó en una unidad que Kepler no tiene espera aquí: Prevención dice cuánto trae y el conteo vale (DS27).
 */
@Component({
  selector: 'app-almacen-seguimiento',
  standalone: true,
  imports: [FormsModule, RouterLink, TableModule, ButtonModule, SelectModule, InputTextModule, DatePickerModule, DialogModule, CheckboxModule, ToastModule,
    LoadStateComponent, FreshnessPillComponent, SegmentedComponent, SidePeekComponent],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast></p-toast>
    <div class="sg-cabeza">
      @if (opcionesDeLista().length > 1) {
        <p-select [options]="opcionesDeLista()" optionLabel="label" optionValue="value" [ngModel]="countId()" (ngModelChange)="elegirLista($event)"
                  appendTo="body" inputId="sg-lista" ariaLabel="Inventario" class="sg-elegir"></p-select>
      } @else if (lista(); as l) {
        <h2 class="sg-lista">{{ l.list.warehouse || 'Sucursal sin nombre' }} · {{ l.list.folio }}</h2>
      }
      @if (cargadoEn(); as c) { <app-freshness-pill measures="fetch" [since]="c" [staleAfterSec]="300"></app-freshness-pill> }
      <button pButton type="button" [text]="true" size="small" severity="secondary" [disabled]="cargando()" (click)="recargar()">
        <span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar</span>
      </button>
    </div>

    @if (puedeGestionar()) {
      @for (f of sinLista(); track f.count_id) {
        <div class="sg-aviso" role="status">
          <span>El inventario <b>{{ f.folio }}</b> de {{ f.warehouse || 'una sucursal' }} se cerró sin lista.</span>
          <button pButton type="button" size="small" severity="secondary" [disabled]="sembrando() === f.count_id" [loading]="sembrando() === f.count_id"
                  (click)="sembrar(f.count_id)"><span class="p-button-label">Crear lista</span></button>
        </div>
      }
    }
    @if (avisoSiembra(); as a) {
      <p class="sg-aviso" role="status">{{ a.texto }} @if (a.reglas) { <a routerLink="/admin/definiciones">Ver las reglas</a> }</p>
    }

    <app-load-state [loading]="cargando() && !lista()" [error]="error()" [isEmpty]="!!bandeja() && !bandeja()!.lists.length"
                    emptyIcon="pi-check-circle" emptyTitle="No hay seguimientos abiertos"
                    emptyHint="Se abre uno cuando un inventario 13+13 se cierra con ajuste." (retry)="recargar()">
      @if (lista(); as l) {
        <!-- [ICR.SEG.17] DS22/DS23: vencer ya no borra el trabajo; quien no arrancó se ve, y con nombre de quién responde. -->
        @if (aviso(); as a) {
          <p class="sg-pulso" [class.sg-pulso--rojo]="a.tono === 'rojo'" [class.sg-pulso--ambar]="a.tono === 'ambar'" role="status">
            <span class="pi" [class.pi-exclamation-triangle]="a.tono === 'rojo'" [class.pi-clock]="a.tono !== 'rojo'" aria-hidden="true"></span>
            <span><b>{{ a.texto }}</b> {{ a.responde }}</span>
          </p>
        }
        <p class="sg-resumen" aria-live="polite">{{ textoResumen() }}</p>

        <div class="sg-personas">
          <ul aria-label="Quién cuenta">
            @for (p of estadoDePersonas(); track p.user_id) {
              <li>
                <span>{{ linea(p) }}</span>
                @if (puedeGestionar() && l.list.status === 'abierta' && p.pendientes && otraPersona(p); as o) {
                  <button pButton type="button" [text]="true" size="small" severity="secondary" [disabled]="designando()"
                          (click)="pasar(p, o)"><span class="p-button-label">Pasar sus {{ p.pendientes }} a {{ o.name }}</span></button>
                }
              </li>
            } @empty {
              <li class="sg-tenue">Nadie designado todavía.</li>
            }
          </ul>
          @if (puedeGestionar()) {
            <div class="sg-acciones">
              <!-- [ICR.SEG.29] También con la lista terminada: mandarlos la vuelve a abrir. -->
              <button pButton type="button" severity="secondary" [outlined]="true" (click)="abrirNegativos()">
                <span class="p-button-label">Mandar negativos a contar</span>
              </button>
              @if (l.list.status === 'abierta') {
                <button pButton type="button" [severity]="l.list.assignees.length ? 'secondary' : undefined" [outlined]="!!l.list.assignees.length"
                        (click)="abrirDesignar()">
                  <span class="p-button-icon p-button-icon-left pi pi-users" aria-hidden="true"></span>
                  <span class="p-button-label">{{ l.list.assignees.length ? 'Cambiar personas' : 'Designar personas' }}</span>
                </button>
              }
            </div>
          }
        </div>

        <div class="sg-filtros">
          <app-segmented [options]="filtros()" [value]="filtro()" (valueChange)="filtro.set($any($event))" ariaLabel="Qué productos ver"></app-segmented>
          <input pInputText type="search" class="sg-buscar" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)"
                 placeholder="SKU o nombre" aria-label="Buscar producto" enterkeyhint="search" autocomplete="off" />
        </div>

        <!-- Cada filtro se ofrece sólo si esta lista tiene de dónde elegir: uno siempre vacío es ruido. -->
        <div class="sg-filtros sg-filtros--extra">
          @if (opcPersonas().length > 1) {
            <p-select class="sg-sel" [options]="opcPersonas()" [ngModel]="extras().persona" (ngModelChange)="ponerExtra('persona', $event)"
                      optionLabel="texto" optionValue="value" [showClear]="true" placeholder="Quién lo contó"
                      ariaLabel="Filtrar por quién lo contó" appendTo="body"></p-select>
          }
          @if (opcMotivos().length > 1) {
            <p-select class="sg-sel" [options]="opcMotivos()" [ngModel]="extras().motivo" (ngModelChange)="ponerExtra('motivo', $event)"
                      optionLabel="texto" optionValue="value" [showClear]="true" placeholder="Motivo de cierre"
                      ariaLabel="Filtrar por motivo de cierre" appendTo="body"></p-select>
          }
          @if (opcKepler().length > 1) {
            <p-select class="sg-sel" [options]="opcKepler()" [ngModel]="extras().kepler" (ngModelChange)="ponerExtra('kepler', $event)"
                      optionLabel="texto" optionValue="value" [showClear]="true" placeholder="Enviado a Kepler"
                      ariaLabel="Filtrar por si ya se envió a Kepler" appendTo="body"></p-select>
          }
          <input pInputText type="number" inputmode="decimal" class="sg-monto" min="0" step="100"
                 [ngModel]="extras().montoMinimo" (ngModelChange)="ponerExtra('montoMinimo', $event)"
                 placeholder="Desde $ (sin IVA)" aria-label="Ver sólo diferencias desde este monto, sin IVA" />
          @if (hayFiltrosExtra()) {
            <button pButton type="button" [text]="true" size="small" (click)="limpiarExtras()">
              <span class="p-button-icon p-button-icon-left pi pi-filter-slash" aria-hidden="true"></span>
              <span class="p-button-label">Quitar filtros</span>
            </button>
          }
        </div>

        <!-- [ICR.SEG.9] Sin .dt-scope la consulta de contenedor no tiene qué medir y .dt-stack no apilaba a 390 px. -->
        <div class="dt-scope">
        <p-table [value]="visibles()" selectionMode="single" dataKey="task_id" size="small" [rowHover]="true"
                 [paginator]="visibles().length > tam" [rows]="tam" [customSort]="true" removableSort (sortFunction)="alOrdenar($any($event))"
                 class="surf-table surf-table--plain surf-table--sticky dt-stack dt-aire" (onRowSelect)="abrir($any($event).data)" (onRowUnselect)="abrir($any($event).data)">
          <ng-template #header>
            <tr>
              <th scope="col" pSortableColumn="producto">Producto <p-sort-icon field="producto" /></th>
              <th scope="col" class="comm-num">UxC</th>
              <!-- Sistema, Conteo y Encontró NO se ordenan: cada fila trae su propia unidad (paq, pz, kg) y
                   el número crudo no se puede comparar entre productos. El rótulo lo dice. -->
              <th scope="col" class="comm-num" title="Cada producto en su unidad: no se puede ordenar">Sistema</th>
              <th scope="col" class="comm-num" title="Cada producto en su unidad: no se puede ordenar">Conteo</th>
              <th scope="col" class="comm-num" title="Cada producto en su unidad: no se puede ordenar">Encontró</th>
              <!-- Existencia final = la cantidad con la que el CIERRE se quedó, que no siempre es el conteo:
                   en el folio INV-2026-00034, 294 renglones cerraron con una cantidad distinta de la contada
                   (CHOC EST SUIZO: contó 23,936 y cerró en 23,336). Hoy la pantalla no la muestra en ningún
                   lado, así que ese ajuste del cierre no se ve. Sale de la MISMA expresión que Diferencia. -->
              <th scope="col" class="comm-num"
                  title="La cantidad con la que cerró el inventario, que no siempre es la contada. Cada producto en su unidad: no se puede ordenar">Existencia final</th>
              <th scope="col" class="comm-num" pSortableColumn="diferencia">Diferencia <p-sort-icon field="diferencia" /></th>
              <th scope="col" class="comm-num" pSortableColumn="rectificacion">Rectificación <p-sort-icon field="rectificacion" /></th>
              <th scope="col" pSortableColumn="resultado">Resultado <p-sort-icon field="resultado" /></th>
            </tr>
          </ng-template>
          <ng-template #body let-r>
            <tr [pSelectableRow]="r">
              <!-- [ICR.SEG.9] Cada celda de varias piezas va en UN <div>: apilada, la celda es flex y repartía cada pieza. -->
              <td class="dt-id" role="cell"><div>
                <span class="sg-prod">{{ r.name || 'Producto sin nombre' }}</span>
                <span class="sg-sku">{{ r.sku || '—' }}@if (r.kind === 'buscar') { · no se encontró en el inventario }</span>
              </div></td>
              <td class="comm-num dt-num" data-label="UxC" role="cell">{{ uxcDe(r) }}</td>
              <td class="comm-num dt-num" data-label="Sistema" role="cell">{{ cant(r.expected_qty, r.unit_base) }}</td>
              <td class="comm-num dt-num" data-label="Conteo" role="cell">{{ cant(r.counted_qty, r.unit_base) }}</td>
              <td class="comm-num dt-num sg-fuerte" data-label="Encontró" role="cell">{{ cant(r.recount?.quantity, r.unit_base) }}</td>
              <!-- La existencia que quedó buena al cerrar el conteo, en la unidad base de la ficha. -->
              <td class="comm-num dt-num" data-label="Existencia final" role="cell">{{ cant(r.final_qty, r.unit_base) }}</td>
              <td class="comm-num dt-num" data-label="Diferencia" role="cell"><div>
                <span>{{ signo(r.variance_qty, r.unit_base) }}</span>
                <span class="sg-tenue sg-bloque">{{ pesos(r.variance_value) }}</span>
              </div></td>
              <td class="comm-num dt-num" data-label="Rectificación" role="cell"><div>
                <span class="sg-fuerte">{{ signo(r.rectification, r.unit_base) }}</span>
                @if (r.rectification_value != null) { <span class="sg-tenue sg-bloque">{{ pesos(r.rectification_value) }}</span> }
                @if (r.rectified; as x) {
                  <span class="sg-tenue sg-bloque"><i class="pi pi-check" aria-hidden="true"></i> {{ rectificada(x).texto }}</span>
                } @else if (puedeGestionar() && puedeRectificar(r)) {
                  <button pButton type="button" [text]="true" size="small" class="sg-rect" [disabled]="!!rectificando()"
                          [loading]="rectificando() === r.task_id" (click)="$event.stopPropagation(); rectificar(r)"
                          (keydown.enter)="$event.stopPropagation()" [attr.aria-label]="'Rectificar ' + (r.name || r.sku || 'el producto')">
                    <span class="p-button-label">Rectificar</span>
                  </button>
                }
              </div></td>
              <td data-label="Resultado" role="cell"><div>
                @let x = res(r);
                <span class="sg-res"><i [class]="'pi ' + x.icono" aria-hidden="true"></i> {{ x.texto }}</span>
                @if (x.detalle) { <span class="sg-tenue sg-bloque">{{ x.detalle }}</span> }
              </div></td>
            </tr>
          </ng-template>
          <ng-template #emptymessage>
            <tr><td colspan="9" class="sg-tenue">Ningún producto con este filtro.</td></tr>
          </ng-template>
        </p-table>
        </div>
        <p class="sg-pie">Mostrando {{ visibles().length }} de {{ cuantos().todos }} productos, {{ comoEstaOrdenado() }}. Montos sin IVA; cada cantidad, en la unidad de su producto.</p>
      }
    </app-load-state>

    <app-side-peek [open]="!!abierta()" (openChange)="$event ? null : cerrar()" [width]="560"
                   [title]="abierta()?.name || abierta()?.sku || ''" [subtitle]="subtituloFicha()">
      @if (abierta(); as r) {
        @if (errorFicha(); as e) { <p class="sg-error" role="alert">{{ e }}</p> }
        <section class="sg-sec" aria-labelledby="sg-dice">
          <h3 id="sg-dice" class="sg-h">Lo que dice la sucursal</h3>
          @if (r.recount; as c) {
            <dl class="sg-datos">
              <dt>Encontró</dt><dd>{{ cant(c.quantity, r.unit_base) }}@if (c.unit && c.unit !== r.unit_base && c.typed_quantity != null) { <span class="sg-tenue"> ({{ cant(c.typed_quantity, c.unit) }})</span> }</dd>
              <dt>En</dt><dd>{{ c.found_bin || '—' }}</dd>
              <dt>Quién</dt><dd>{{ c.counted_by.name || '—' }}</dd>
              <dt>Cuándo</dt><dd>{{ hora(c.counted_at) }}</dd>
            </dl>
            @if (puedeGestionar() && puedeRepetir(r)) {
              <button pButton type="button" size="small" severity="secondary" [outlined]="true" (click)="abrirRepetir(r)">
                <span class="p-button-label">Volver a contar</span>
              </button>
            }
          } @else if (espera(r)) {
            <ul class="sg-lugares">
              @for (l of porLugar(r); track $index) {
                <li><b>{{ l.bin }}</b> {{ l.dicho }} <span class="sg-tenue sg-bloque">{{ l.quien || 'Sin nombre' }} · {{ hora(l.cuando) }}</span></li>
              }
            </ul>
            @for (d of r.unit_doubts; track d.unit) {
              <div class="sg-duda" role="group" [attr.aria-label]="pregunta(d)">
                <label class="sg-campo" [for]="'sg-trae-' + d.unit">{{ pregunta(d) }}</label>
                <p class="sg-tenue" [id]="'sg-dijo-' + d.unit">{{ dijo(d) }} Kepler no tiene ese dato para este producto.</p>
                @if (puedeGestionar()) {
                  <div class="sg-duda-fila">
                    <input pInputText [id]="'sg-trae-' + d.unit" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" class="sg-trae"
                           [ngModel]="loQueTrae()[d.unit] ?? ''" (ngModelChange)="ponerLoQueTrae(d.unit, $event)" [disabled]="!!confirmando()"
                           (keydown.enter)="confirmarUnidad(r, d)" [attr.aria-describedby]="'sg-dijo-' + d.unit + ' sg-error-unidad'" />
                    <button pButton type="button" size="small" [disabled]="respuestaDe(r, d).valor === null || !!confirmando()" [loading]="confirmando() === d.unit" (click)="confirmarUnidad(r, d)">
                      <span class="p-button-label">Confirmar</span>
                    </button>
                  </div>
                  @if (respuestaDe(r, d).error; as e) { <p class="sg-error" role="alert">{{ e }}</p> }
                  @if (quedaEn(r, d); as q) { <p role="status">El conteo queda en <b>{{ q }}</b>.</p> }
                }
              </div>
            }
            @if (errorUnidad(); as e) { <p id="sg-error-unidad" class="sg-error" role="alert">{{ e }}</p> }
            @if (puedeGestionar() && puedeRepetir(r)) {
              <button pButton type="button" size="small" severity="secondary" [outlined]="true" (click)="abrirRepetir(r)">
                <span class="p-button-label">Volver a contar</span>
              </button>
            }
          } @else if (r.status === 'cancelada') {
            <p>No se contó. Motivo: {{ r.cancel_reason || 'sin motivo escrito' }}.</p>
          } @else if (sinFicha(r)) {
            <p>No tiene ficha en Kepler: la sucursal no puede contarlo.</p>
            @if (puedeGestionar()) {
              <button pButton type="button" size="small" severity="secondary" [outlined]="true" (click)="abrirSacar(r)">
                <span class="p-button-label">Sacar de la lista</span>
              </button>
            }
          } @else {
            <p class="sg-tenue">Todavía no lo cuentan.@if (r.owner?.name) { Lo tiene {{ r.owner!.name }}. }</p>
          }
        </section>
        <section class="sg-sec" aria-labelledby="sg-mapa">
          <h3 id="sg-mapa" class="sg-h">Dónde dice que está</h3>
          <p>{{ r.map_bins.length ? r.map_bins.join(' · ') : 'Sin ubicación en el mapa' }}</p>
          @if (r.counted_bins.length) { <p class="sg-tenue">En el inventario se contó en {{ r.counted_bins.join(' · ') }}.</p> }
          @if (ficha(); as f) {
            @if (f.counted_by.length) { <p class="sg-tenue">Lo contaron: {{ nombres(f.counted_by) }}.</p> }
          }
        </section>
        <section class="sg-sec" aria-labelledby="sg-cuentas">
          <h3 id="sg-cuentas" class="sg-h">Las cuentas, en {{ unidad(r.unit_base) }}</h3>
          <dl class="sg-datos sg-datos--num">
            <dt>Sistema al corte</dt><dd>{{ cant(r.expected_qty, r.unit_base) }}</dd>
            <dt>Inventario</dt><dd>{{ cant(r.counted_qty, r.unit_base) }}</dd>
            <dt>Encontró la sucursal</dt><dd>{{ cant(r.recount?.quantity, r.unit_base) }}</dd>
            <dt>Kepler al recontar</dt><dd>{{ cant(r.recount?.kepler_at_recount, r.unit_base) }}</dd>
            <!-- Va antes de la diferencia porque es de donde sale: cuando no coincide con «Inventario», el
                 cierre movió la cantidad, y ésta es la única vista donde eso se ve renglón por renglón. -->
            <dt>Con la que cerró</dt><dd>{{ cant(r.final_qty, r.unit_base) }}</dd>
            <dt>Diferencia del inventario</dt><dd>{{ signo(r.variance_qty, r.unit_base) }} · {{ pesos(r.variance_value) }}</dd>
            <dt>Rectificación</dt><dd>{{ signo(r.rectification, r.unit_base) }}@if (r.rectification_value != null) { · {{ pesos(r.rectification_value) }} }</dd>
            <dt>Costo unitario sin IVA</dt><dd>{{ pesos2(r.unit_cost) }}</dd>
          </dl>
        </section>
        <section class="sg-sec" aria-labelledby="sg-rect">
          <h3 id="sg-rect" class="sg-h">Rectificación</h3>
          @if (r.rectified; as x) {
            @let t = rectificada(x);
            <p>{{ t.texto }}, {{ t.detalle }}.</p>
            <p class="sg-tenue">{{ x.by.name || 'Sin nombre' }} · {{ hora(x.at) }}</p>
            @if (puedeGestionar() && t.deshacer) {
              <button pButton type="button" size="small" severity="secondary" [outlined]="true" [disabled]="!!rectificando()"
                      [loading]="rectificando() === r.task_id" (click)="deshacer(r)"><span class="p-button-label">Deshacer</span></button>
            } @else if (!t.deshacer) {
              <p class="sg-tenue">Ya salió a Kepler: se corrige con un contraajuste.</p>
            }
          } @else if (puedeGestionar() && puedeRectificar(r)) {
            <p class="sg-tenue">Entra al ajuste del inventario como {{ (r.rectification ?? 0) > 0 ? 'entrada' : 'salida' }} de {{ signo(r.rectification, r.unit_base) }}.</p>
            <button pButton type="button" size="small" [disabled]="!!rectificando()" [loading]="rectificando() === r.task_id" (click)="rectificar(r)">
              <span class="p-button-label">Rectificar</span>
            </button>
          } @else {
            <p class="sg-tenue">{{ porQueNo(r) || 'Rectificar es de Prevención.' }}</p>
          }
        </section>
        @if (ficha(); as f) {
          @if (f.excluded.length) {
            <section class="sg-sec" aria-labelledby="sg-no">
              <h3 id="sg-no" class="sg-h">No pueden contarlo</h3>
              <p class="sg-tenue">{{ nombres(f.excluded) }}: ya lo contaron.</p>
            </section>
          }
          @if (f.history.length) {
            <section class="sg-sec" aria-labelledby="sg-hist">
              <h3 id="sg-hist" class="sg-h">Qué pasó</h3>
              <ol class="sg-hist">@for (h of f.history; track $index) { <li>{{ historia(h) }}</li> }</ol>
            </section>
          }
        } @else if (!errorFicha()) {
          <p class="sg-tenue"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Cargando quién lo contó…</p>
        }
        @if (lista(); as l) {
          <a class="sg-liga" [routerLink]="['/almacen/inventory/sessions', l.list.count_id, 'trece']">Ver el inventario {{ l.list.folio }}</a>
        }
      }
    </app-side-peek>

    <p-dialog [visible]="dialogo()" (visibleChange)="$event || cerrarDesignar()" [modal]="true" header="Designar personas"
              [style]="{ width: '34rem', maxWidth: '96vw' }" [dismissableMask]="true">
      <p class="sg-tenue">Elige hasta dos personas.</p>
      <input pInputText type="search" class="sg-buscar sg-ancho" [ngModel]="buscaPersona()" (ngModelChange)="buscaPersona.set($event)"
             placeholder="Nombre" aria-label="Buscar persona" autocomplete="off" />
      @if (errorCandidatos(); as e) { <p class="sg-error" role="alert">{{ e }}</p> }
      @if (!candidatos() && !errorCandidatos()) { <p class="sg-tenue"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Cargando personas…</p> }
      <ul class="sg-candidatos" aria-label="Personas">
        @for (c of candidatosVisibles(); track c.user_id) {
          <li>
            <p-checkbox [binary]="true" [inputId]="'sg-c-' + c.user_id" [ngModel]="elegidas().includes(c.user_id)"
                        [disabled]="!elegidas().includes(c.user_id) && elegidas().length >= 2" (ngModelChange)="alternar(c.user_id, $event)"></p-checkbox>
            <label [for]="'sg-c-' + c.user_id">
              <span>{{ c.name || 'Sin nombre' }}</span>
              <span class="sg-tenue sg-bloque">{{ notaDe(c) }}</span>
            </label>
          </li>
        }
      </ul>
      @if (candidatos(); as cs) { <p class="sg-tenue">Mostrando {{ candidatosVisibles().length }} de {{ cs.length }} personas.</p> }
      <label class="sg-campo" for="sg-motivo">Motivo</label>
      <input pInputText id="sg-motivo" class="sg-ancho" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" autocomplete="off" />
      <ng-template #footer>
        <button pButton type="button" [text]="true" severity="secondary" (click)="cerrarDesignar()"><span class="p-button-label">Cancelar</span></button>
        <button pButton type="button" [disabled]="!puedeDesignar() || designando()" [loading]="designando()" (click)="designar()">
          <span class="p-button-label">Designar</span>
        </button>
      </ng-template>
    </p-dialog>

    <!-- [ICR.SEG.27] Lo irreversible se confirma: qué mercancía queda fuera y, si es lo último, que la lista termina. -->
    <p-dialog [visible]="!!porSacar()" (visibleChange)="$event || cerrarSacar()" [modal]="true" header="Sacar de la lista"
              [style]="{ width: '30rem', maxWidth: '96vw' }" [dismissableMask]="!sacando()" [closable]="!sacando()" [closeOnEscape]="!sacando()">
      @if (porSacar(); as r) {
        <p><b>{{ r.name || r.sku || 'Producto sin nombre' }}</b></p>
        <p>{{ loQueQuedaFuera(r) }}</p>
        @if (cuantos().por_contar === 1) { <p>Es lo último por contar: la lista termina.</p> }
        <p class="sg-tenue">No se puede deshacer.</p>
        <label class="sg-campo" for="sg-sacar-motivo">Motivo</label>
        <input pInputText id="sg-sacar-motivo" class="sg-ancho" maxlength="200" [ngModel]="motivoSacar()" (ngModelChange)="motivoSacar.set($event)"
               [disabled]="sacando()" (keydown.enter)="sacar()" autocomplete="off" />
        @if (errorSacar(); as e) { <p class="sg-error" role="alert">{{ e }}</p> }
      }
      <ng-template #footer>
        <button pButton type="button" [text]="true" severity="secondary" [disabled]="sacando()" (click)="cerrarSacar()"><span class="p-button-label">Cancelar</span></button>
        <button pButton type="button" severity="danger" [disabled]="motivoSacar().trim().length < 3 || sacando()" [loading]="sacando()" (click)="sacar()">
          <span class="p-button-label">Sacar de la lista</span>
        </button>
      </ng-template>
    </p-dialog>

    <!-- [ICR.SEG.28] Se confirma: el conteo de hoy deja de valer y lo cuenta otra persona. -->
    <p-dialog [visible]="!!porRepetir()" (visibleChange)="$event || cerrarRepetir()" [modal]="true" header="Volver a contar"
              [style]="{ width: '30rem', maxWidth: '96vw' }" [dismissableMask]="!repitiendo()" [closable]="!repitiendo()" [closeOnEscape]="!repitiendo()">
      @if (porRepetir(); as r) {
        <p><b>{{ r.name || r.sku || 'Producto sin nombre' }}</b></p>
        <p>{{ loQueSeConto(r) }} Ese conteo deja de valer y lo cuenta otra persona.</p>
        <label class="sg-campo" for="sg-repetir-motivo">Motivo</label>
        <input pInputText id="sg-repetir-motivo" class="sg-ancho" maxlength="200" [ngModel]="motivoRepetir()" (ngModelChange)="motivoRepetir.set($event)"
               [disabled]="repitiendo()" (keydown.enter)="repetir()" autocomplete="off" />
        @if (errorRepetir(); as e) { <p class="sg-error" role="alert">{{ e }}</p> }
      }
      <ng-template #footer>
        <button pButton type="button" [text]="true" severity="secondary" [disabled]="repitiendo()" (click)="cerrarRepetir()"><span class="p-button-label">Cancelar</span></button>
        <button pButton type="button" [disabled]="motivoRepetir().trim().length < 3 || repitiendo()" [loading]="repitiendo()" (click)="repetir()">
          <span class="p-button-label">Volver a contar</span>
        </button>
      </ng-template>
    </p-dialog>

    <!-- [ICR.SEG.29] Se dice cuántos son antes de mandarlos: es trabajo para la sucursal. -->
    <p-dialog [visible]="verNegativos()" (visibleChange)="$event || cerrarNegativos()" [modal]="true" header="Mandar negativos a contar"
              [style]="{ width: '30rem', maxWidth: '96vw' }" [dismissableMask]="!mandando()" [closable]="!mandando()" [closeOnEscape]="!mandando()">
      <p>Productos de este inventario con existencia negativa en Kepler que no están en la lista. Mientras la lista está abierta, los que salen después del inventario entran solos; aquí mandas los demás.</p>
      <label class="sg-campo" for="sg-neg-desde">Con salida desde</label>
      <!-- El campo no se teclea: fuera del orden de foco, o el diálogo lo enfoca al abrir y el calendario tapa el total. Con teclado, su botón. -->
      <p-datepicker inputId="sg-neg-desde" [tabindex]="-1" iconAriaLabel="Cambiar la fecha" [ngModel]="negDesde()" (ngModelChange)="leerNegativos($event)" [maxDate]="hoy" [readonlyInput]="true"
                    [disabled]="mandando()" dateFormat="dd/mm/yy" [showIcon]="true" appendTo="body"></p-datepicker>
      <app-load-state [loading]="leyendoNegativos()" [error]="errorNegativos()" (retry)="leerNegativos(negDesde())">
        @if (negativos(); as n) {
          <p role="status"><b>{{ textoNegativos(n) }}</b></p>
          @if (n.without_unit) { <p class="sg-tenue">{{ n.without_unit }} más sin ficha de Kepler en la sucursal: no se mandan.</p> }
          @if (n.total && n.list_closed) { <p>La lista ya terminó: se vuelve a abrir.</p> }
        }
      </app-load-state>
      @if (errorMandar(); as e) { <p class="sg-error" role="alert">{{ e }}</p> }
      <ng-template #footer>
        <button pButton type="button" [text]="true" severity="secondary" [disabled]="mandando()" (click)="cerrarNegativos()"><span class="p-button-label">Cancelar</span></button>
        <button pButton type="button" [disabled]="!negativos()?.total || leyendoNegativos() || mandando()" [loading]="mandando()" (click)="mandarNegativos()">
          <span class="p-button-label">{{ negativos()?.total ? 'Mandar ' + negativos()!.total + ' a contar' : 'Mandar a contar' }}</span>
        </button>
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .sg-cabeza { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-3); margin-bottom: var(--sp-3); }
    .sg-lista { margin: 0; font-size: var(--fs-h3); font-weight: 700; color: var(--text-main); }
    .sg-elegir { min-width: 18rem; }
    .sg-aviso { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); margin: 0 0 var(--sp-3); padding: var(--sp-2) var(--sp-3);
      border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm); color: var(--text-main); }
    .sg-pulso { display: flex; align-items: flex-start; gap: var(--sp-2); margin: 0 0 var(--sp-3); padding: var(--sp-2) var(--sp-3);
      border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm); color: var(--text-main); }
    .sg-pulso .pi { margin-top: 0.15em; }
    .sg-pulso--rojo { background: var(--bad-soft-bg); color: var(--bad-soft-fg); border-color: transparent; }
    .sg-pulso--ambar { background: var(--warn-soft-bg); color: var(--warn-soft-fg); border-color: transparent; }
    .sg-resumen { margin: 0 0 var(--sp-3); font-size: var(--fs-lg); font-weight: 600; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .sg-personas { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: var(--sp-2) var(--sp-4); margin-bottom: var(--sp-4); }
    .sg-acciones { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .sg-personas ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--text-main); }
    .sg-personas li { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
    .sg-filtros { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-3); margin-bottom: var(--sp-2); }
    .sg-buscar { min-width: 14rem; }
    .sg-ancho { width: 100%; }
    .sg-prod { display: block; font-weight: 600; color: var(--text-main); }
    .sg-sku { display: block; font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--text-muted); }
    .sg-fuerte { font-weight: 700; }
    .sg-tenue { color: var(--text-muted); font-size: var(--fs-sm); }
    .sg-bloque { display: block; }
    .sg-rect { margin-top: var(--sp-1); }
    /* [ICR.SEG.9] Al tacto manda Fitts: «Rectificar» medía 28 px de alto a 390. */
    @media (pointer: coarse) { .sg-rect { min-height: 44px; } }
    .sg-res { white-space: nowrap; font-weight: 600; color: var(--text-main); }
    .sg-pie { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .sg-error { margin: 0 0 var(--sp-2); color: var(--bad-fg); font-size: var(--fs-sm); }
    .sg-sec { margin-bottom: var(--sp-4); }
    .sg-sec p { margin: 0 0 var(--sp-1); }
    .sg-h { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); font-weight: 700; color: var(--text-main); }
    .sg-datos { display: grid; grid-template-columns: minmax(9rem, auto) 1fr; gap: var(--sp-1) var(--sp-3); margin: 0; font-size: var(--fs-sm); }
    .sg-datos + button { margin-top: var(--sp-2); }
    .sg-lugares { list-style: none; margin: 0 0 var(--sp-3); padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--text-main); }
    .sg-lugares b { font-family: var(--font-mono); }
    .sg-duda { margin: 0 0 var(--sp-3); padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .sg-duda .sg-campo { margin-top: 0; }
    .sg-duda-fila { display: flex; align-items: center; gap: var(--sp-2); margin: var(--sp-2) 0; }
    .sg-trae { width: 7rem; font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    @media (pointer: coarse) { .sg-duda-fila button, .sg-trae { min-height: 44px; } }
    .sg-datos dt { color: var(--text-muted); }
    .sg-datos dd { margin: 0; color: var(--text-main); }
    .sg-datos--num dd { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .sg-hist { margin: 0; padding-left: var(--sp-4); font-size: var(--fs-sm); color: var(--text-muted); }
    .sg-liga { font-size: var(--fs-sm); }
    .sg-candidatos { list-style: none; margin: var(--sp-2) 0; padding: 0; max-height: 18rem; overflow-y: auto; overscroll-behavior: contain;
      display: flex; flex-direction: column; gap: var(--sp-1); }
    .sg-candidatos li { display: flex; align-items: flex-start; gap: var(--sp-2); min-height: 2.75rem; padding: var(--sp-1) 0; }
    .sg-candidatos label { cursor: pointer; }
    .sg-campo { display: block; margin-top: var(--sp-2); font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
  `],
})
export class AlmacenSeguimientoComponent {
  private readonly api = inject(SeguimientoApi);
  private readonly perms = inject(PermissionsService);
  private readonly toast = inject(MessageService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly tam = 50;
  readonly puedeGestionar = signal(this.perms.has(Permission.COMMERCIAL_PREVENTION_GESTIONAR));

  readonly bandeja = signal<FollowUpInbox | null>(null);
  readonly lista = signal<FollowUpList | null>(null);
  readonly countId = signal<string | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);

  readonly filtro = signal<Filtro>('todos');
  readonly busqueda = signal('');

  /** Los filtros que no son el segmentado, y el orden que eligió quien mira. */
  readonly extras = signal<FiltrosExtra>(SIN_EXTRAS);
  readonly ordenCampo = signal<Orden | null>(null);
  readonly ordenDir = signal<Direccion>('desc');

  readonly sembrando = signal<string | null>(null);
  readonly avisoSiembra = signal<{ texto: string; reglas: boolean } | null>(null);

  readonly abierta = signal<FollowUpRow | null>(null);
  readonly ficha = signal<FollowUpItem | null>(null);
  readonly errorFicha = signal<string | null>(null);

  readonly dialogo = signal(false);
  readonly candidatos = signal<FollowUpCandidate[] | null>(null);
  readonly errorCandidatos = signal<string | null>(null);
  readonly buscaPersona = signal('');
  readonly elegidas = signal<string[]>([]);
  readonly motivo = signal('');
  readonly designando = signal(false);
  /** `[ICR.SEG.5]` La tarea que se está rectificando o deshaciendo: un clic a la vez, y el doble clic no repite. */
  readonly rectificando = signal<string | null>(null);
  /** `[ICR.SEG.27]` El producto que se va a sacar de la lista: abre la confirmación. */
  readonly porSacar = signal<FollowUpRow | null>(null);
  readonly motivoSacar = signal('');
  readonly sacando = signal(false);
  readonly errorSacar = signal<string | null>(null);
  /** `[ICR.SEG.28]` El producto que se va a volver a contar: abre la confirmación. */
  readonly porRepetir = signal<FollowUpRow | null>(null);
  readonly motivoRepetir = signal('');
  readonly repitiendo = signal(false);
  readonly errorRepetir = signal<string | null>(null);
  /** `[ICR.SEG.32]` Lo que Prevención teclea en «¿Cuántas piezas trae el paquete?», por unidad, y la que se está guardando. */
  readonly loQueTrae = signal<Readonly<Record<string, string>>>({});
  readonly confirmando = signal<string | null>(null);
  readonly errorUnidad = signal<string | null>(null);
  /** `[ICR.SEG.29]` Los negativos que se mandarían a contar, y desde qué día de salida. */
  readonly verNegativos = signal(false);
  readonly negativos = signal<FollowUpNegatives | null>(null);
  readonly negDesde = signal<Date | null>(null);
  readonly leyendoNegativos = signal(false);
  readonly errorNegativos = signal<string | null>(null);
  readonly mandando = signal(false);
  readonly errorMandar = signal<string | null>(null);
  readonly hoy = new Date();
  /** La última consulta manda: al cambiar la fecha dos veces, la respuesta vieja no pisa a la nueva. */
  private lecturaDeNegativos?: Subscription;
  readonly uid = computed(() => this.auth.user()?.sub ?? null);

  readonly opcionesDeLista = computed(() =>
    (this.bandeja()?.lists ?? []).map((l) => ({ value: l.count_id, label: `${l.warehouse || 'Sucursal sin nombre'} · ${l.folio}${colaDeLaOpcion(l)}` })));
  readonly sinLista = computed(() => (this.bandeja()?.unseeded ?? []).filter((f) => !f.is_test));
  readonly filas = computed(() => this.lista()?.rows ?? []);
  readonly cuantos = computed(() => conteos(this.filas()));
  readonly visibles = computed(() => {
    const q = this.busqueda();
    const x = this.extras();
    const base = filtrar(this.filas(), this.filtro()).filter((r) => coincide(r, q) && aplicaExtras(r, x));
    // El orden se hace acá, no en la tabla: así lo no medido queda arriba mire a donde mire (ley 12).
    return ordenar(base, this.ordenCampo(), this.ordenDir());
  });

  /** Las opciones de cada filtro salen de las filas de ESTA lista, nunca de un catálogo fijo. */
  readonly opcPersonas = computed(() => conCuenta(personasParaFiltro(this.filas())));
  readonly opcMotivos = computed(() => conCuenta(motivosParaFiltro(this.filas())));
  readonly opcKepler = computed(() => conCuenta(keplerParaFiltro(this.filas())));
  readonly hayFiltrosExtra = computed(() => hayExtras(this.extras()));

  /** El pie dice por qué está ordenado así: un orden que no se declara es un orden que engaña. */
  readonly comoEstaOrdenado = computed(() => {
    const campo = this.ordenCampo();
    if (!campo) return 'de mayor a menor valor de la diferencia del inventario';
    const sube = this.ordenDir() === 'asc';
    switch (campo) {
      case 'producto': return sube ? 'por producto, de la A a la Z' : 'por producto, de la Z a la A';
      case 'resultado': return sube ? 'por resultado, de la A a la Z' : 'por resultado, de la Z a la A';
      case 'rectificacion':
        return sube ? 'de menor a mayor valor de la rectificación' : 'de mayor a menor valor de la rectificación';
      default:
        return sube ? 'de menor a mayor valor de la diferencia' : 'de mayor a menor valor de la diferencia';
    }
  });
  readonly filtros = computed<SegOption[]>(() => {
    const c = this.cuantos();
    return [
      { label: 'Todos', value: 'todos', count: c.todos },
      // Lo que espera una respuesta de Prevención va primero, y sólo si hay (ley 11).
      ...(c.equivalencia ? [{ label: 'Falta equivalencia', value: 'equivalencia', count: c.equivalencia }] : []),
      { label: 'Mal conteo', value: 'mal_conteo', count: c.mal_conteo },
      { label: 'Diferencia', value: 'diferencia', count: c.diferencia },
      { label: 'Por contar', value: 'por_contar', count: c.por_contar },
      // Lo cancelado sólo se ofrece cuando existe: un filtro siempre en cero es ruido.
      ...(c.cancelado ? [{ label: 'Cancelados', value: 'cancelado', count: c.cancelado }] : []),
    ];
  });
  /** [ICR.SEG.17] El aviso de DS22/DS23: si nadie arrancó o la lista venció, se ve y dice quién responde. */
  readonly aviso = computed(() => {
    const l = this.lista();
    return l ? avisoDelPulso(l.list, conteos(l.rows).por_contar) : null;
  });
  readonly textoResumen = computed(() => {
    const l = this.lista();
    return l ? resumen(l.list, l.rows) : '';
  });
  readonly estadoDePersonas = computed(() => {
    const l = this.lista();
    return l ? personas(l.list, l.rows) : [];
  });
  readonly subtituloFicha = computed(() => {
    const r = this.abierta();
    if (!r) return null;
    return [r.sku, r.kind === 'buscar' ? 'no se encontró en el inventario' : 'se contó distinto a Kepler'].filter(Boolean).join(' · ');
  });
  readonly candidatosVisibles = computed(() => {
    const q = this.buscaPersona();
    return (this.candidatos() ?? []).filter((c) => coincideBusqueda(q, c.name));
  });
  readonly puedeDesignar = computed(() => this.elegidas().length >= 1 && this.elegidas().length <= 2 && this.motivo().trim().length >= 3);

  readonly cant = cantidad;
  readonly historia = lineaDeHistoria;
  readonly signo = cantidadConSigno;
  readonly pesos = (n: number | null | undefined) => dinero(n);
  readonly pesos2 = (n: number | null | undefined) => dinero(n, true);
  readonly hora = diaYHora;
  readonly fichasLeidas = computed(() => this.lista()?.kepler_items_read === true);
  readonly res = (r: FollowUpRow) => resultado(r, this.fichasLeidas());
  readonly sinFicha = (r: FollowUpRow) => sinFichaPorContar(r, this.fichasLeidas());
  readonly uxcDe = uxc;
  readonly espera = faltaEquivalencia;
  readonly porLugar = loContadoPorLugar;
  readonly pregunta = preguntaDeLaDuda;
  readonly dijo = dichoDeLaDuda;
  readonly linea = lineaDePersona;
  readonly rectificada = textoDeRectificada;
  readonly puedeRectificar = (r: FollowUpRow) => rectificable(r, this.uid());
  readonly puedeRepetir = (r: FollowUpRow) => sePuedeVolverAContar(r, this.lista()?.list);
  readonly porQueNo = (r: FollowUpRow) => porQueNoSeRectifica(r, this.uid(), this.fichasLeidas());

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((q) => {
      const id = q.get('folio');
      if (id && id !== this.countId()) this.countId.set(id);
    });
    this.recargar();
  }

  /** Cambia un filtro dejando los otros como están. Un valor vacío lo apaga, no lo pone en cero. */
  ponerExtra(cual: keyof FiltrosExtra, valor: unknown): void {
    const limpio = valor === '' || valor === undefined || valor === null || (typeof valor === 'number' && !isFinite(valor))
      ? null
      : valor;
    this.extras.update((x) => ({ ...x, [cual]: limpio }) as FiltrosExtra);
  }

  limpiarExtras(): void {
    this.extras.set(SIN_EXTRAS);
  }

  /**
   * La tabla avisa qué columna tocaron; el orden lo hace `visibles()`.
   * Al tercer clic PrimeNG manda el campo vacío y se vuelve al orden del servidor.
   */
  alOrdenar(e: { field?: string | null; order?: number }): void {
    const campo = (e.field ?? null) as Orden | null;
    this.ordenCampo.set(campo);
    this.ordenDir.set(e.order === 1 ? 'asc' : 'desc');
  }

  recargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.bandeja().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (b) => {
        this.bandeja.set(b);
        const pedido = this.countId();
        const elegida = b.lists.find((l) => l.count_id === pedido) ?? b.lists.find((l) => l.status === 'abierta') ?? b.lists[0];
        if (!elegida) {
          this.lista.set(null);
          this.cargando.set(false);
          this.cargadoEn.set(new Date());
          return;
        }
        this.countId.set(elegida.count_id);
        this.cargarLista(elegida.count_id);
      },
      error: (e) => {
        this.error.set(motivoHttp(e, 'leer el seguimiento'));
        this.cargando.set(false);
      },
    });
  }

  private cargarLista(countId: string): void {
    this.cargando.set(true);
    this.api.lista(countId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (l) => {
        this.lista.set(l);
        this.cargando.set(false);
        this.cargadoEn.set(new Date());
        const abierta = this.abierta();
        if (abierta) this.abierta.set(l.rows.find((r) => r.task_id === abierta.task_id) ?? null);
      },
      error: (e) => {
        this.error.set(motivoHttp(e, 'leer la lista del inventario'));
        this.cargando.set(false);
      },
    });
  }

  elegirLista(countId: string): void {
    if (!countId || countId === this.countId()) return;
    this.countId.set(countId);
    this.cerrar();
    void this.router.navigate([], { relativeTo: this.route, queryParams: { folio: countId }, queryParamsHandling: 'merge', replaceUrl: true });
    this.cargarLista(countId);
  }

  sembrar(countId: string): void {
    if (this.sembrando()) return;
    this.sembrando.set(countId);
    this.avisoSiembra.set(null);
    this.api.sembrar(countId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (s) => {
        this.sembrando.set(null);
        const t = textoDeSiembra(s);
        if (t.listo) {
          this.toast.add({ severity: 'success', summary: t.texto });
          this.countId.set(countId);
          this.recargar();
        } else {
          this.avisoSiembra.set({ texto: t.texto, reglas: t.reglas });
        }
      },
      error: (e) => {
        this.sembrando.set(null);
        this.avisoSiembra.set({ texto: motivoHttp(e, 'crear la lista'), reglas: false });
      },
    });
  }

  abrir(r: FollowUpRow): void {
    this.abierta.set(r);
    // Si toda la sucursal dijo lo mismo, se propone; con dos respuestas distintas la escribe Prevención.
    this.loQueTrae.set(Object.fromEntries((r.unit_doubts ?? []).filter((d) => d.said.length === 1).map((d) => [d.unit, String(d.said[0])])));
    this.errorUnidad.set(null);
    this.ficha.set(null);
    this.errorFicha.set(null);
    const id = this.countId();
    if (!id) return;
    this.api.ficha(id, r.item_id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (f) => { if (this.abierta()?.task_id === r.task_id) this.ficha.set(f); },
      error: (e) => { if (this.abierta()?.task_id === r.task_id) this.errorFicha.set(motivoHttp(e, 'leer la ficha del producto')); },
    });
  }

  /** `[ICR.SEG.5]` Un clic: la diferencia contra Kepler al recontar entra al lote del ajuste. */
  rectificar(r: FollowUpRow): void {
    const id = this.countId();
    if (!id || this.rectificando()) return;
    this.rectificando.set(r.task_id);
    this.api.rectificar(id, r.task_id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => {
        this.rectificando.set(null);
        const doc = x.document === 'N-A-30' ? 'entrada' : x.document === 'N-D-30' ? 'salida' : 'ajuste';
        this.toast.add({ severity: 'success', summary: x.repeated ? 'Ya estaba rectificado.' : `Rectificado: ${doc} de ${this.signo(x.rectification, r.unit_base)}.` });
        this.cargarLista(id);
      },
      error: (e) => {
        this.rectificando.set(null);
        this.toast.add({ severity: 'error', summary: 'No se rectificó', detail: motivoHttp(e, 'rectificar') });
        this.cargarLista(id);
      },
    });
  }

  /** Deshacer mientras el lote no salga a Kepler. */
  deshacer(r: FollowUpRow): void {
    const id = this.countId();
    if (!id || this.rectificando()) return;
    this.rectificando.set(r.task_id);
    this.api.deshacerRectificacion(id, r.task_id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => {
        this.rectificando.set(null);
        this.toast.add({ severity: 'success', summary: x.repeated ? 'No estaba rectificado.' : 'Rectificación deshecha.' });
        this.cargarLista(id);
      },
      error: (e) => {
        this.rectificando.set(null);
        this.toast.add({ severity: 'error', summary: 'No se deshizo', detail: motivoHttp(e, 'deshacer la rectificación') });
        this.cargarLista(id);
      },
    });
  }

  /** Lo que se contó en el inventario no llega a Kepler si el producto sale de la lista: se dice antes de confirmar. */
  loQueQuedaFuera(r: FollowUpRow): string {
    const n = r.counted_qty;
    if (n == null || n === 0) return 'Ya no se cuenta ni entra al ajuste.';
    return `Ya no se cuenta ni entra al ajuste. Se contó ${cantidad(n, r.unit_base)} en el inventario: esa mercancía queda sin registrar en Kepler.`;
  }

  abrirSacar(r: FollowUpRow): void {
    this.motivoSacar.set('No tiene ficha en Kepler');
    this.errorSacar.set(null);
    this.porSacar.set(r);
  }

  cerrarSacar(): void {
    if (!this.sacando()) this.porSacar.set(null);
  }

  sacar(): void {
    const id = this.countId();
    const r = this.porSacar();
    const motivo = this.motivoSacar().trim();
    if (!id || !r || this.sacando() || motivo.length < 3) return;
    this.sacando.set(true);
    this.errorSacar.set(null);
    this.api.sacarDeLaLista(id, r.task_id, motivo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => {
        this.sacando.set(false);
        this.porSacar.set(null);
        this.toast.add({ severity: 'success', summary: x.repeated ? 'Ya estaba fuera de la lista.' : x.list_closed ? 'Fuera de la lista. La lista terminó.' : 'Fuera de la lista.' });
        this.cargarLista(id);
      },
      error: (e) => {
        this.sacando.set(false);
        this.errorSacar.set(motivoHttp(e, 'sacarlo de la lista'));
      },
    });
  }

  ponerLoQueTrae(unidad: string, texto: string): void {
    this.loQueTrae.update((x) => ({ ...x, [unidad]: texto }));
    this.errorUnidad.set(null);
  }

  respuestaDe(r: FollowUpRow, d: FollowUpUnitDoubt): { valor: number | null; error: string | null } {
    return leerLoQueTrae(r.unit_base ?? '', d.unit, this.loQueTrae()[d.unit]);
  }

  /** «3.42 paquetes»: se ve lo que va a valer el conteo antes de confirmar; `null` si falta otra unidad. */
  quedaEn(r: FollowUpRow, d: FollowUpUnitDoubt): string | null {
    const n = totalConLaEquivalencia(r, d.unit, this.respuestaDe(r, d).valor);
    return n === null ? null : enPalabras(n, r.unit_base);
  }

  /** `[ICR.SEG.32]` Prevención dice cuánto trae la unidad y el conteo empieza a valer. */
  confirmarUnidad(r: FollowUpRow, d: FollowUpUnitDoubt): void {
    const id = this.countId();
    const trae = this.respuestaDe(r, d).valor;
    if (!id || trae === null || this.confirmando()) return;
    this.confirmando.set(d.unit);
    this.errorUnidad.set(null);
    this.api.confirmarUnidad(id, r.task_id, d.unit, trae).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => {
        this.confirmando.set(null);
        const queda = x.quantity !== null ? `El conteo quedó en ${enPalabras(x.quantity, r.unit_base)}.` : 'Confirmado. Todavía falta otra parte del conteo.';
        this.toast.add({ severity: 'success', summary: x.repeated ? 'Ya estaba confirmado.' : queda });
        if (this.abierta()?.task_id === r.task_id) this.abrir(r);
        this.cargarLista(id);
      },
      error: (e) => {
        this.confirmando.set(null);
        this.errorUnidad.set(motivoHttp(e, 'confirmar cuánto trae'));
      },
    });
  }

  loQueSeConto(r: FollowUpRow): string {
    if (r.recount) return `${r.recount.counted_by.name || 'Alguien sin nombre'} contó ${cantidad(r.recount.quantity, r.unit_base)}.`;
    return `Se contó ${loContadoPorLugar(r).map((l) => `${l.dicho} en ${l.bin}`).join(' y ')}.`;
  }

  abrirRepetir(r: FollowUpRow): void {
    this.motivoRepetir.set('');
    this.errorRepetir.set(null);
    this.porRepetir.set(r);
  }

  cerrarRepetir(): void {
    if (!this.repitiendo()) this.porRepetir.set(null);
  }

  repetir(): void {
    const id = this.countId();
    const r = this.porRepetir();
    const motivo = this.motivoRepetir().trim();
    if (!id || !r || this.repitiendo() || motivo.length < 3) return;
    this.repitiendo.set(true);
    this.errorRepetir.set(null);
    this.api.volverAContar(id, r.task_id, motivo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => {
        this.repitiendo.set(false);
        this.porRepetir.set(null);
        // El producto cambió de tarea: la ficha abierta es la del conteo que ya no vale.
        this.cerrar();
        this.toast.add({ severity: 'success', summary: x.repeated ? 'Ya se había pedido contarlo otra vez.' : 'Quedó por contar para otra persona.' });
        this.cargarLista(id);
      },
      error: (e) => {
        this.repitiendo.set(false);
        this.errorRepetir.set(motivoHttp(e, 'pedir que se vuelva a contar'));
      },
    });
  }

  abrirNegativos(): void {
    this.errorMandar.set(null);
    this.negDesde.set(null);
    this.verNegativos.set(true);
    this.leerNegativos(null);
  }

  cerrarNegativos(): void {
    if (this.mandando()) return;
    this.lecturaDeNegativos?.unsubscribe();
    this.verNegativos.set(false);
  }

  leerNegativos(desde: Date | null): void {
    const id = this.countId();
    if (!id) return;
    this.lecturaDeNegativos?.unsubscribe();
    this.negativos.set(null);
    this.errorNegativos.set(null);
    this.errorMandar.set(null);
    this.leyendoNegativos.set(true);
    if (desde) this.negDesde.set(desde);
    this.lecturaDeNegativos = this.api.negativos(id, desde ? diaISO(desde) : null).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (n) => {
        this.negativos.set(n);
        this.negDesde.set(new Date(`${n.since}T12:00:00`));
        this.leyendoNegativos.set(false);
      },
      error: (e) => {
        this.leyendoNegativos.set(false);
        this.errorNegativos.set(motivoHttp(e, 'leer los negativos'));
      },
    });
  }

  readonly textoNegativos = (n: FollowUpNegatives): string =>
    !n.total ? 'No hay negativos por mandar.' : n.total === 1 ? '1 producto por contar.' : `${n.total.toLocaleString('es-MX')} productos por contar.`;

  mandarNegativos(): void {
    const id = this.countId();
    const n = this.negativos();
    if (!id || !n?.total || this.mandando()) return;
    this.mandando.set(true);
    this.errorMandar.set(null);
    this.api.mandarNegativos(id, n.since).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.mandando.set(false);
        this.verNegativos.set(false);
        this.toast.add({ severity: 'success', summary: r.sent === 1 ? '1 producto quedó por contar.' : `${r.sent.toLocaleString('es-MX')} productos quedaron por contar.` });
        this.recargar();
      },
      error: (e) => {
        this.mandando.set(false);
        this.errorMandar.set(motivoHttp(e, 'mandarlos a contar'));
      },
    });
  }

  cerrar(): void {
    this.abierta.set(null);
    this.ficha.set(null);
    this.errorFicha.set(null);
  }

  unidad(rotulo: string | null): string {
    return rotulo ? nombreDeUnidad(rotulo) : 'la unidad de Kepler';
  }

  nombres(ps: { name: string | null }[]): string {
    return ps.map((p) => p.name || 'Sin nombre').join(', ');
  }

  otraPersona(p: EstadoDePersona): { user_id: string; name: string } | null {
    const l = this.lista();
    if (!l || l.list.assignees.length !== 2) return null;
    const o = l.list.assignees.find((a) => a.user_id !== p.user_id);
    return o ? { user_id: o.user_id, name: o.name ?? 'la otra persona' } : null;
  }

  /** Pasar los pendientes de una persona a la otra: la otra queda sola en la lista. */
  pasar(de: EstadoDePersona, a: { user_id: string; name: string }): void {
    this.enviarDesignacion([a.user_id], `Pasar los pendientes de ${de.name} a ${a.name}`);
  }

  abrirDesignar(): void {
    const l = this.lista();
    if (!l) return;
    this.elegidas.set(l.list.assignees.map((a) => a.user_id));
    this.motivo.set(l.list.assignees.length ? '' : 'Arranque del seguimiento');
    this.buscaPersona.set('');
    this.dialogo.set(true);
    this.candidatos.set(null);
    this.errorCandidatos.set(null);
    this.api.candidatos(l.list.count_id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (cs) => this.candidatos.set(cs),
      error: (e) => this.errorCandidatos.set(motivoHttp(e, 'leer las personas')),
    });
  }

  cerrarDesignar(): void {
    this.dialogo.set(false);
  }

  alternar(userId: string, marcada: boolean): void {
    this.elegidas.update((xs) => (marcada ? (xs.includes(userId) || xs.length >= 2 ? xs : [...xs, userId]) : xs.filter((x) => x !== userId)));
  }

  notaDe(c: FollowUpCandidate): string {
    const partes = [
      c.assigned ? 'Designada' : '',
      c.same_branch ? 'De la sucursal' : '',
      c.in_count ? 'Contó en el inventario' : '',
      c.excluded_tasks ? `No puede contar ${c.excluded_tasks}` : '',
    ].filter(Boolean);
    return partes.join(' · ');
  }

  designar(): void {
    if (!this.puedeDesignar()) return;
    this.enviarDesignacion(this.elegidas(), this.motivo().trim(), true);
  }

  private enviarDesignacion(userIds: string[], motivo: string, cerrarDialogo = false): void {
    const l = this.lista();
    if (!l || this.designando()) return;
    this.designando.set(true);
    this.api.designar(l.list.count_id, userIds, motivo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.designando.set(false);
        if (cerrarDialogo) this.dialogo.set(false);
        const sinQuien = d.sin_quien.length;
        this.toast.add({
          severity: sinQuien ? 'warn' : 'success',
          summary: sinQuien ? `${sinQuien} productos quedaron sin persona: designa a alguien que no los contó en el inventario.` : 'Designado.',
        });
        this.cargarLista(l.list.count_id);
      },
      error: (e) => {
        this.designando.set(false);
        const m = motivoHttp(e, 'designar');
        if (cerrarDialogo) this.errorCandidatos.set(m);
        else this.toast.add({ severity: 'error', summary: 'No se designó', detail: m });
      },
    });
  }
}
