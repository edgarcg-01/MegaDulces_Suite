import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { DialogModule } from 'primeng/dialog';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { ComercialService, Warehouse } from '../../comercial/comercial.service';
import { ProductSearchComponent, ProductHit } from '../../comercial/components/product-search.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { BinLocationService, WarehouseBin, LotLocation, UnlocatedLot, BinLookup } from '../bin-location.service';
import { tipoDeUbicacion, TIPOS_UBICACION } from '../shared/tipo-ubicacion';
import { firstValueFrom } from 'rxjs';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';
import { parseLocationCode, type ProductLocationRow } from '@megadulces/contracts';
import { coincideBusqueda } from '@megadulces/ui-web';
import { codigoDeNivel, leerContenidoDeNivel, pedidoDeNivel, rotuloDeContenido, TOPE_CONTENIDO } from '../components/ubicaciones-contenido.logica';
import { motivoHttp } from '../shared/http-motivo';
import { validarMovimiento, Veredicto } from '../shared/mover-lote';
// El campo de escaneo y el cartel viven en `anden/components/` porque ahí
// nacieron. Se reusan tal cual en vez de duplicarlos; mudarlos a `shared/`
// queda como deuda con nombre (lo está editando otra rama y moverlos ahora
// sería pelearse por el mismo archivo).
import { ScanFieldComponent } from '../anden/components/scan-field.component';
import { elegirAlmacen, guardarAlmacenPreferido } from '../shared/almacen-preferido';
import { AndenCartelComponent, CartelUbicacion } from '../anden/components/anden-cartel.component';
import { UsoService } from '../../../core/services/uso.service';
import { UbicacionesBajaComponent } from '../components/ubicaciones-baja.component';
import type { Alcance, UbicacionDelAlcance } from '../components/ubicaciones-baja.logica';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';

/** Una ubicación con lo que la pantalla deriva para poder ordenarla y filtrarla. */
interface UbicacionFila extends WarehouseBin {
  unidades: number;
  tipo: string;
  tipoLabel: string;
}

/**
 * Almacén · **Ubicaciones** — cómo está acomodada la bodega.
 *
 * **Maestro–detalle por ubicación, no una tabla plana de lotes.** La pregunta que
 * se le hace a esta pantalla es *"¿qué hay en el rack 12?"* y *"¿dónde está este
 * producto?"*, y la tabla plana de `lote × posición` que había acá contestaba la
 * segunda a medias y la primera nunca: había que leer 800 renglones buscando un
 * código de bin repetido. Ahora la izquierda son **las ubicaciones** (rack,
 * tarima u otra) y la derecha es **lo que hay adentro**, en orden FEFO.
 *
 * El detalle se pide con `GET /bins/:id/contents`, que existía desde WMS-REC.3 y
 * **ninguna pantalla usaba**. Importa que sea ése y no `GET /locations`: el
 * segundo viene con `LIMIT 1000` sin decirlo, así que en una bodega cargada
 * mostraría un rack a medias sin ningún aviso — el contenido de una ubicación no
 * se puede truncar en silencio.
 *
 * **Quién entra.** La ruta y la pestaña aceptan `INVENTORY_VER` **o**
 * `INVENTORY_RECIBIR`: medido en prod, el rol `almacenista` (4 de los 5 usuarios
 * que reciben mercancía) tiene sólo `RECIBIR`, así que esta pantalla le estaba
 * oculta — acomodaba la tarima y no podía volver a ver dónde la había dejado. No
 * se reparte `INVENTORY_VER` al rol porque ese permiso abre también la consola de
 * **ajustes de stock**, que es otra cosa.
 *
 * **Escaneá el rack y decime qué tiene.** Es la entrada principal de la pantalla
 * y va arriba de todo: el cartel del rack ya se imprime con su CODE128 desde el
 * Andén, pero hasta ahora ese código no servía para *preguntar* — sólo para
 * acomodar. El escaneo resuelve por `GET /bins/lookup`, que trae la ubicación y
 * su contenido juntos y **no exige haber elegido almacén**: quien llega con la
 * pistola no eligió ninguno, y obligarlo a elegirlo primero anula la ventaja del
 * escaneo. Si el mismo código existe en dos bodegas se muestran las dos y
 * desempata la persona; si no existe, se ofrece crearlo ahí mismo.
 */

/**
 * `[UB.CR.5]` **Las dos mitades del universo, dichas antes de la lista** (decisión D11, opción a).
 *
 * El acto de esta pantalla es *ver qué hay dentro de un rack*, y quien asigna la abre cuando llega
 * producto nuevo. Hasta ahora abría con la lista cruda y con `soloConProducto` en `true`, así que
 * **la mitad vacía del almacén no se veía**: medido en prod el 2026-12-10, Padre Hidalgo tiene 471
 * ubicaciones y **466 sin ningún producto asignado** (98.9 %). Esa es la cifra que quien reparte
 * producto nuevo necesita, y era la única que la pantalla no decía.
 *
 * ⛔ Lo que NO puede decir, y por eso no lo dice: **«aquí hay lugar»**. No existe ninguna columna de
 * capacidad de una ubicación, así que «sin nada asignado» y «cabe algo» no son lo mismo y confundirlos
 * sería afirmar lo que no se sabe (ley 12). El rótulo habla de lo ASIGNADO, que es lo que sí consta.
 *
 * ⛔ Y si el conteo por código todavía no llegó (`medido: false`), no se publica un cero: «ninguna
 * tiene producto» y «todavía no sé qué tienen» se leen igual y significan lo contrario — el mismo
 * defecto que ADR-056 nombra. `productosDe()` ya devuelve `null` en ese caso; esto lo respeta.
 *
 * ⛔⛔ `[UB.RF.20]` **LAS DADAS DE BAJA NO SON LUGAR LIBRE, Y ESTABAN DENTRO DEL DENOMINADOR.**
 * Medido en prod el 2026-12-11, La Piedad Abastos: la pantalla decía «Sin nada asignado: **40**»
 * sobre 394 ubicaciones, y de esas 40 **24 estaban dadas de baja** — el pasillo TF entero, que
 * Edgar mandó eliminar el 2026-12-07 y que el servidor devuelve con su motivo escrito. Lugares
 * vivos sin producto: **16**. La cifra ofrecía dos veces y media el trabajo que existe, y lo
 * ofrecía justo a quien abre esta pantalla para repartir producto nuevo. Las de baja van en su
 * propia cifra: contar dos universos en uno es lo que la ley 12 llama un rótulo que miente.
 */
export function resumenDeContenido(activas: number, conProducto: number, medido: boolean, deBaja = 0): MetricStripItem[] {
  if (!medido) {
    return [
      { label: 'Ubicaciones', value: activas, sub: deBaja ? `activas, y ${deBaja} dadas de baja` : 'en este almacén' },
      {
        label: 'Qué tienen dentro',
        value: 'sin medir',
        format: 'text',
        state: 'no_medido',
        stateNote: 'Todavía no llegó el conteo de productos por ubicación, así que no hay con qué decir cuáles tienen algo asignado y cuáles no.',
      },
    ];
  }
  const sinNada = Math.max(0, activas - conProducto);
  const items: MetricStripItem[] = [
    { label: 'Con producto asignado', value: conProducto, sub: `de ${activas} ubicaciones activas`, drill: 'con', drillLabel: 'Ver sólo las que tienen producto' },
    {
      label: 'Sin nada asignado',
      value: sinNada,
      tone: sinNada > conProducto ? 'warn' : undefined,
      sub: 'activas, y nadie les asignó un producto',
      drill: 'sin',
      drillLabel: 'Ver sólo las que no tienen nada asignado',
    },
  ];
  // [UB.RF.20] Las de baja se dicen aparte, nunca sumadas: no son lugar donde poner nada.
  if (deBaja > 0) items.push({ label: 'Dadas de baja', value: deBaja, sub: 'no se pueden usar', drill: 'baja', drillLabel: 'Ver sólo las dadas de baja' });
  return items;
}

@Component({
  selector: 'app-almacen-ubicaciones',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ButtonModule, TableModule, TagModule, SelectModule,
    InputTextModule, DialogModule, ToastModule, ProductSearchComponent, LoadStateComponent,
    ScanFieldComponent, AndenCartelComponent, MetricStripComponent, UbicacionesBajaComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page in">
      <p-toast></p-toast>

      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Ubicaciones</h1>
          <p class="surf-page-sub">Qué hay dentro de cada rack o tarima</p>
        </div>
        <div class="ub-head-actions">
          <p-select [options]="warehouseOptions()" [(ngModel)]="warehouseId" optionLabel="label"
            optionValue="value" placeholder="Almacén" (onChange)="cambiarAlmacen()" styleClass="ub-w"></p-select>
          <button pButton [text]="true" size="small" severity="secondary" (click)="reload()" [loading]="loading()">
            <span class="p-button-icon pi pi-refresh" aria-hidden="true"></span>
          </button>
        </div>
      </header>

      <!-- [UB.CR.5] Las dos mitades del universo, antes de la lista. La de «sin nada asignado» es
           la que no se veía: arranca filtrada fuera, y en Padre Hidalgo son 466 de 471. -->
      <app-metric-strip [items]="resumen()" ariaLabel="Qué hay dentro de las ubicaciones"
        (drill)="verDesdeResumen($event)" />

      <!-- ── Escaneá el rack: la pregunta más frecuente de la bodega ──────── -->
      <section class="surf-card ub-scan">
        <div class="ub-scan-main">
          <app-scan-field
            [valor]="codigoRack()"
            etiqueta="Escanea el cartel del rack"
            placeholder="R-12 · o escríbelo y Enter"
            [refocoTick]="refocoScan()"
            (valorChange)="codigoRack.set($event)"
            (enter)="escanearRack()"
            (sinCamara)="avisoCamara($event)" (falloCamara)="registrarFalloCamara($event)"></app-scan-field>
          @if (escaneando()) { <span class="ub-scan-busy"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Buscando…</span> }
        </div>

        @if (escaneoSinMatch(); as c) {
          <div class="ub-scan-miss" role="status">
            <i class="pi pi-info-circle" aria-hidden="true"></i>
            <span>No existe ninguna ubicación con el código <b>{{ c }}</b>.</span>
            @if (canAssign() && warehouseId) {
              <button pButton size="small" [text]="true" (click)="crearDesdeEscaneo(c)" [loading]="savingBin()">
                Crearla en este almacén
              </button>
            } @else if (canAssign() && !warehouseId) {
              <span class="ub-scan-hint">Elige primero el almacén para poder darla de alta.</span>
            }
          </div>
        }

        @if (escaneoCandidatos().length) {
          <div class="ub-scan-cands" role="group" aria-label="Elige el almacén">
            <span class="ub-scan-hint">Ese código existe en {{ escaneoCandidatos().length }} almacenes — elige cuál:</span>
            @for (c of escaneoCandidatos(); track c.id) {
              <button type="button" class="ub-scan-cand" (click)="abrirDesdeLookup(c)">
                <b>{{ c.code }}</b>
                <span>{{ c.warehouse_name || c.warehouse_code }}</span>
              </button>
            }
          </div>
        }
      </section>

      @if (!warehouseId) {
        <div class="comm-empty">
          <div class="comm-empty-icon"><i class="pi pi-map-marker" aria-hidden="true"></i></div>
          <h3>Elige un almacén</h3>
          <p>Selecciona un almacén para ver cómo está acomodado — o escanea un rack arriba y te llevo solo.</p>
        </div>
      } @else {
        <!--
          [UB.RF.31] Los tres numeros contaban cosas distintas con la misma pinta: dos eran conteos
          de UBICACIONES y el tercero una CANTIDAD de mercancia sin unidad. Y el primero sumaba las
          carretas, que no son ubicaciones. Medido el 2026-11-30: Zamora Centro publicaba «3
          ubicaciones» (sus 3 carretas) y Padre Hidalgo «471 · 0 · 4,332».
        -->
        <!--
          [UB.RF.39] UNA linea, no tres cifras de familias distintas. Antes la tira comparaba dos
          conteos de UBICACIONES con una CANTIDAD de mercancia sin unidad, y la del medio decia
          «sin medir» ocupando un tercio del ancho. Lo que esta pantalla contesta es «que hay en cada
          lugar»: eso va primero y lo demas se dice en palabras, cuando aplica.
        -->
        <p class="ub-resumen">
          <!-- [UB.RF.20] El mismo universo que la tira de arriba: activas. Si dijera el total con
               las bajas adentro, las dos cifras de la misma pantalla se contradirían. -->
          <b>{{ conProducto().length | number }}</b> de {{ ubicacionesActivas().length | number }} ubicaciones activas tienen producto.
          @if (fueraDelMapa() > 0) { <span class="ub-sub">Y {{ fueraDelMapa() }} {{ fueraDelMapa() === 1 ? 'carreta o lugar de espera' : 'carretas y lugares de espera' }}, fuera del mapa.</span> }
          @if (porUbicarTotal() > 0) { <span class="ub-sub">Hay {{ porUbicarTotal() | number }} unidades recibidas por acomodar — abajo.</span> }
          @if (conMercancia() === 0) { <span class="ub-sub">El acomodo con escaneo todavía no registra mercancía en este almacén: lo que se ve son los lugares, no las existencias.</span> }
        </p>

        <div class="ub-layout">
          <!-- ── MAESTRO: las ubicaciones ───────────────────────────────── -->
          <section class="ub-left surf-card">
            <div class="ub-side-head">
              <h2 class="ub-h2">Ubicaciones</h2>
              @if (canAssign()) {
                <button pButton [text]="true" size="small" severity="secondary" (click)="binsOpen.set(true)">
                  <span class="p-button-icon p-button-icon-left pi pi-cog" aria-hidden="true"></span> Administrar
                </button>
              }
            </div>

            <input pInputText class="ub-buscar" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)"
              placeholder="Buscar por código o nombre (R-12, Tarima 3…)" />

            <!--
              [UB.RF.39] DOS ejes, dos grupos. Antes «Todas» (que filtra por TIPO) y «Con producto»
              (que filtra por CONTENIDO) vivian en el mismo renglon y los dos se pintaban encendidos a
              la vez: se leia como dos filtros peleados. Son preguntas distintas y ahora se ven asi.
            -->
            @if (conteoPorCodigo().size) {
              <div class="ub-chips" role="group" aria-label="Qué ubicaciones ver">
                <button type="button" class="ub-chip" [class.ub-chip-on]="soloConProducto()" [attr.aria-pressed]="soloConProducto()"
                  (click)="verDesdeResumen('con')">Con producto ({{ conProducto().length }})</button>
                <button type="button" class="ub-chip" [class.ub-chip-on]="soloSinProducto()" [attr.aria-pressed]="soloSinProducto()"
                  (click)="verDesdeResumen('sin')">Sin nada ({{ sinProducto().length }})</button>
                <button type="button" class="ub-chip" [class.ub-chip-on]="!soloConProducto() && !soloSinProducto()"
                  [attr.aria-pressed]="!soloConProducto() && !soloSinProducto()"
                  (click)="verDesdeResumen('todas')">Todas ({{ ubicacionesReales().length }})</button>
              </div>
            }
            @if (hayTipoViejo()) {
              <div class="ub-chips" role="group" aria-label="Filtrar por tipo">
                <button type="button" class="ub-chip" [class.ub-chip-on]="tipoFiltro() === ''"
                  (click)="tipoFiltro.set('')">Todos los tipos</button>
                @for (t of tipos; track t.key) {
                  <button type="button" class="ub-chip" [class.ub-chip-on]="tipoFiltro() === t.key"
                    (click)="tipoFiltro.set(t.key)">{{ t.label }}</button>
                }
              </div>
            }

            <app-load-state [loading]="loading()" [error]="error()" [isEmpty]="!filasVisibles().length"
              emptyIcon="pi-map-marker"
              [emptyTitle]="filas().length ? 'Nada coincide' : 'Sin ubicaciones todavía'"
              [emptyHint]="filas().length
                ? 'Prueba con otro código o quita el filtro de tipo.'
                : 'Ninguna ubicación dada de alta en este almacén. Se crean desde Entradas al acomodar, o acá con Administrar.'"
              (retry)="reload()">
              <ul class="ub-lista">
                @for (b of filasVisibles(); track b.id) {
                  <li>
                    <button type="button" class="ub-row" [class.ub-row-on]="seleccionada()?.id === b.id"
                      (click)="abrir(b)">
                      <span class="ub-row-code">{{ b.code }}</span>
                      <span class="ub-row-lbl">{{ etiquetaDe(b) }}</span>
                      <!--
                        [UB.RF.38] El renglon dice CUANTOS PRODUCTOS tienen su lugar ahi, que es el dato
                        que el sistema si tiene. Las unidades fisicas se declaran aparte: el acomodo por
                        escaneo tiene UNA fila en toda la base (medido 2026-11-30), asi que un 0 ahi no
                        es «esta vacia», es «no se midio» (ADR-056).
                      -->
                      @if (productosDe(b); as n) {
                        <span class="ub-row-qty">{{ n }} {{ n === 1 ? 'producto' : 'productos' }}</span>
                      } @else if (productosDe(b) === 0) {
                        <span class="ub-row-qty ub-row-vacia">sin productos</span>
                      } @else {
                        <span class="ub-row-qty ub-row-vacia">sin medir</span>
                      }
                    </button>
                  </li>
                }
              </ul>
            </app-load-state>
          </section>

          <!-- ── DETALLE: qué hay adentro ───────────────────────────────── -->
          <section class="ub-right">
            @if (seleccionada(); as b) {
              <div class="surf-card">
                <div class="ub-side-head">
                  <div>
                    <h2 class="ub-h2">{{ b.code }}</h2>
                    <p class="ub-sub">{{ b.label || b.tipoLabel }}@if (b.unidades) { · {{ b.unidades | number }} unidades acomodadas con escaneo }</p>
                  </div>
                  <div class="ub-det-acts">
                    <!-- Un cartel se despega, se moja o se rompe. Sin reimpresión,
                         la única forma de recuperarlo era dar de alta otra ubicación. -->
                    <button pButton [text]="true" size="small" severity="secondary" (click)="reimprimirCartel(b)">
                      <span class="p-button-icon p-button-icon-left pi pi-print" aria-hidden="true"></span> Cartel
                    </button>
                    @if (puedeGestionar() && b.estado !== 'baja') {
                      <!-- [UB.VN.9] La baja va DONDE SE VE EL ERROR: con el nivel abierto. En rojo y
                           separada de la navegacion, que es lo unico mas que hay en este renglon. -->
                      <button pButton [text]="true" size="small" severity="danger" (click)="pedirBaja(b)"
                        [attr.aria-label]="'Dar de baja ' + b.code">
                        <span class="p-button-icon p-button-icon-left pi pi-ban" aria-hidden="true"></span> Dar de baja
                      </button>
                    }
                    <button pButton [text]="true" size="small" severity="secondary" (click)="cerrarDetalle()">
                      <span class="p-button-icon pi pi-times" aria-hidden="true"></span>
                    </button>
                  </div>
                </div>
                <!--
                  [UB.RF.38] QUE HAY ADENTRO, que es la pregunta de quien esta parado frente al anaquel.
                  Sale del catalogo de lugares (lo que el sistema si sabe), no del acomodo por escaneo.
                -->
                @if (cargandoDentro()) {
                  <p class="ub-sub" aria-live="polite">Leyendo lo que hay en {{ b.code }}…</p>
                } @else if (productosDentro().length) {
                  <!-- [UB.VN.7] El rótulo dice de qué universo habla: el NIVEL, no el anaquel. -->
                  <p class="ub-dentro-h">{{ rotuloDentro() }}</p>
                  <ul class="ub-dentro" [attr.aria-label]="'Productos en ' + b.code">
                    @for (r of productosDentro(); track r.product_id) {
                      <li class="ub-dentro-i">
                        <span class="ub-dentro-n">{{ r.nombre }} <span class="ub-mono ub-sub">{{ r.sku }}</span></span>
                        @if (puedeGestionar() && lugarDe(r); as l) {
                          <button pButton [text]="true" size="small" severity="secondary" [attr.aria-label]="'Quitar ' + r.nombre + ' de ' + l.code" [disabled]="quitando()" (click)="quitarDeLaUbicacion(r, l)">Quitar</button>
                        }
                      </li>
                    }
                  </ul>
                  @if (topeDentro(); as t) {
                    <!-- [UB.VN.7] Si se topa, se dice: toda cifra publicada se tiene que poder recorrer. -->
                    <p class="ub-sub">{{ t }}</p>
                  }
                } @else {
                  <p class="ub-hint">{{ b.code }} no tiene ningún producto con su lugar aquí.</p>
                }

                <app-load-state [loading]="cargandoDetalle()" [error]="errorDetalle()"
                  [isEmpty]="!contenido().length" emptyIcon="pi-inbox"
                  emptyTitle="Esta ubicación está vacía"
                  emptyHint="Nada acomodado acá todavía." (retry)="abrir(b)">
                  <p-table [value]="contenido()" styleClass="p-datatable-sm surf-table"
                    [scrollable]="true" scrollHeight="420px">
                    <ng-template #header>
                      <tr>
                        <th scope="col">Producto</th>
                        <th scope="col">Lote</th>
                        <th scope="col">Caduca</th>
                        <th scope="col" class="num">Cant.</th>
                        <th scope="col"><span class="sr-only">Mover</span></th>
                      </tr>
                    </ng-template>
                    <ng-template #body let-l>
                      <tr>
                        <td class="ub-name">
                          {{ l.product_name || l.product_id }}
                          @if (l.sku) { <small class="ub-sku">{{ l.sku }}</small> }
                        </td>
                        <td class="ub-mono">{{ l.lot_code }}</td>
                        <td class="ub-mono">
                          {{ l.expiry_date || '—' }}
                          @if (l.days_to_expiry != null && l.days_to_expiry <= 30) {
                            <p-tag [value]="l.days_to_expiry + 'd'"
                              [severity]="l.days_to_expiry < 0 ? 'danger' : 'warn'"></p-tag>
                          }
                        </td>
                        <td class="num ub-strong">{{ l.quantity | number }}</td>
                        <td>
                          @if (canReceive()) {
                            <!-- La bodega se reacomoda: sin esto, un lote quedaba
                                 clavado en su rack para siempre. -->
                            <button pButton size="small" [text]="true" severity="secondary"
                              (click)="abrirMover(b, l)" [attr.aria-label]="'Mover ' + (l.product_name || '')"
                              title="Mover a otra ubicación">
                              <span class="pi pi-arrow-right-arrow-left" aria-hidden="true"></span>
                            </button>
                          }
                        </td>
                      </tr>
                    </ng-template>
                  </p-table>
                </app-load-state>
              </div>
            } @else {
              <div class="surf-card ub-hint-card">
                <i class="pi pi-arrow-left" aria-hidden="true"></i>
                <p>Elige una ubicación de la izquierda para ver qué tiene adentro, en orden de caducidad.</p>
              </div>
            }

            <!-- ── Dónde está un producto ─────────────────────────────── -->
            <div class="surf-card">
              <div class="ub-side-head">
                <h2 class="ub-h2">¿Dónde está este producto?</h2>
                <app-product-search (productSelected)="onFilterProduct($event)"></app-product-search>
              </div>
              @if (filterProductId) {
                <app-load-state [loading]="loading()" [error]="error()" [isEmpty]="!locations().length"
                  emptyIcon="pi-search" emptyTitle="No está acomodado en ningún lado"
                  emptyHint="Puede estar en existencia sin ubicar — mira 'Por acomodar' abajo." (retry)="reload()">
                  <p-table [value]="locations()" styleClass="p-datatable-sm surf-table" [scrollable]="true"
                    scrollHeight="260px">
                    <ng-template #header>
                      <tr><th scope="col">Ubicación</th><th scope="col">Lote</th><th scope="col">Caduca</th><th scope="col" class="num">Cant.</th></tr>
                    </ng-template>
                    <ng-template #body let-l>
                      <tr class="ub-row-click" (click)="abrirPorCodigo(l.bin_code)">
                        <td class="ub-mono ub-strong">{{ l.bin_code }}</td>
                        <td class="ub-mono">{{ l.lot_code }}</td>
                        <td class="ub-mono">{{ l.expiry_date || '—' }}</td>
                        <td class="num">{{ l.quantity | number }}</td>
                      </tr>
                    </ng-template>
                  </p-table>
                </app-load-state>
              } @else {
                <p class="ub-hint">Busca un producto para ver en qué racks está repartido.</p>
              }
            </div>

            <!-- ── Por acomodar + put-away ────────────────────────────── -->
            <div class="surf-card">
              <div class="ub-side-head">
                <h2 class="ub-h2">Por acomodar</h2>
                @if (unlocated().length) { <span class="ub-badge">{{ unlocated().length }}</span> }
              </div>
              <app-load-state [loading]="loading()" [error]="error()" [isEmpty]="!unlocated().length"
                emptyIcon="pi-check-circle" emptyTitle="Nada pendiente"
                emptyHint="Todo lo recibido está colocado." (retry)="reload()">
                <p-table [value]="unlocated()" styleClass="p-datatable-sm surf-table" [scrollable]="true" scrollHeight="240px">
                  <ng-template #header>
                    <tr><th scope="col">Producto</th><th scope="col">Lote</th><th scope="col">Caduca</th><th scope="col" class="num">Falta</th></tr>
                  </ng-template>
                  <ng-template #body let-u>
                    <tr [class.ub-row-click]="canReceive()" (click)="prefillFromUnlocated(u)">
                      <td class="ub-name">{{ u.product_name || u.product_id }}</td>
                      <td class="ub-mono">{{ u.lot_code }}</td>
                      <td class="ub-mono">{{ u.expiry_date || '—' }}</td>
                      <td class="num ub-strong">{{ u.to_locate }}</td>
                    </tr>
                  </ng-template>
                </p-table>
              </app-load-state>

              @if (canReceive()) {
                <div class="ub-putaway">
                  <h3 class="ub-h3">Acomodar</h3>
                  <label class="ub-field"><span>Producto</span>
                    <app-product-search (productSelected)="onPuProduct($event)"></app-product-search>
                    @if (puProductLabel()) { <small class="ub-hint">{{ puProductLabel() }}</small> }
                  </label>
                  <div class="ub-row2">
                    <label class="ub-field"><span>Lote</span><input pInputText [(ngModel)]="puLot" placeholder="NA" /></label>
                    <label class="ub-field"><span>Caducidad</span><input pInputText type="date" [(ngModel)]="puExpiry" /></label>
                  </div>
                  <div class="ub-row2">
                    <label class="ub-field"><span>Ubicación</span>
                      <p-select [options]="binOptions()" [(ngModel)]="puBin" optionLabel="label" optionValue="value"
                        placeholder="Elige dónde" [filter]="true" styleClass="ub-w"></p-select>
                    </label>
                    <label class="ub-field"><span>Cantidad</span><input pInputText type="number" min="1" [(ngModel)]="puQty" /></label>
                  </div>
                  <button pButton (click)="doPutAway()" [disabled]="!canDoPutAway()" [loading]="placing()">
                    <span class="p-button-icon p-button-icon-left pi pi-arrow-down" aria-hidden="true"></span> Acomodar
                  </button>
                </div>
              }
            </div>
          </section>
        </div>
      }

      <!-- Mover un lote a otra ubicación -->
      <p-dialog [visible]="!!mover()" (visibleChange)="!$event && cerrarMover()" [modal]="true"
        [style]="{ width: '460px' }" header="Mover de ubicación" [dismissableMask]="true">
        @if (mover(); as m) {
          <div class="ub-mv">
            <div class="ub-mv-q">
              <div class="ub-mv-nm">{{ m.linea.product_name || m.linea.product_id }}</div>
              <div class="ub-mv-sub">
                lote <b>{{ m.linea.lot_code }}</b>
                @if (m.linea.expiry_date) { · caduca {{ m.linea.expiry_date }} }
                · hay <b>{{ m.linea.quantity | number }}</b> en {{ m.desde.code }}
              </div>
            </div>

            <div class="ub-mv-flujo">
              <div class="ub-mv-bin">
                <span class="ub-mv-lbl">Desde</span>
                <strong>{{ m.desde.code }}</strong>
              </div>
              <i class="pi pi-arrow-right" aria-hidden="true"></i>
              <div class="ub-mv-bin ub-mv-bin--on">
                <span class="ub-mv-lbl">Hasta</span>
                <strong>{{ destinoCodigo().trim().toUpperCase() || '—' }}</strong>
              </div>
            </div>

            <label class="ub-field">
              <span>Escanea el rack de destino</span>
              <input pInputText [ngModel]="destinoCodigo()" (ngModelChange)="destinoCodigo.set($event)"
                placeholder="R-11" />
              @if (destinoAviso(); as av) { <small class="ub-hint">{{ av }}</small> }
            </label>

            <label class="ub-field">
              <span>Cuánto</span>
              <input pInputText type="number" min="1" [max]="+m.linea.quantity"
                [ngModel]="cantidadMover()" (ngModelChange)="cantidadMover.set(+$event)" />
              <small class="ub-hint">Se puede mover una parte: el resto se queda en {{ m.desde.code }}.</small>
            </label>

            <p class="ub-hint ub-mv-nota">
              Mover <b>no cambia la existencia</b> del almacén: sólo dónde está.
            </p>

            <div class="ub-mv-acts">
              <button pButton [text]="true" severity="secondary" (click)="cerrarMover()">Cancelar</button>
              <button pButton [disabled]="!puedeMover()" [loading]="moviendo()" (click)="confirmarMover()">
                Mover
              </button>
            </div>
          </div>
        }
      </p-dialog>

      <!-- Cartel para reimprimir (mismo componente y mismo formato que el Andén:
           dos carteles por hoja carta, con su CODE128). -->
      <!-- [UB.VN.9] Una sola pieza para la baja; el alcance es lo que cambia. -->
      <app-ubicaciones-baja [warehouseId]="warehouseId" [alcance]="bajaAlcance()" [ubicaciones]="bajaUbis()"
        (cerrado)="bajaAlcance.set(null)" (cambio)="reload()" />

      <p-dialog [visible]="!!cartel()" (visibleChange)="!$event && cartel.set(null)" [modal]="true"
        [style]="{ width: '640px' }" header="Cartel de la ubicación" [dismissableMask]="true">
        @if (cartel(); as cs) {
          <app-anden-cartel [ubicaciones]="cs" (cerrar)="cartel.set(null)" />
        }
      </p-dialog>

      <!-- Administrar ubicaciones -->
      <p-dialog [visible]="binsOpen()" (visibleChange)="binsOpen.set($event)" [modal]="true"
        [style]="{ width: '620px' }" header="Administrar ubicaciones" [dismissableMask]="true">
        <div class="ub-bin-form">
          <div class="ub-row2">
            <label class="ub-field"><span>Código *</span><input pInputText [(ngModel)]="newBinCode" placeholder="R-12" /></label>
            <label class="ub-field"><span>Nombre</span><input pInputText [(ngModel)]="newBinLabel" placeholder="Rack 12" /></label>
          </div>
          <button pButton size="small" (click)="createBin()" [disabled]="!newBinCode.trim()" [loading]="savingBin()">
            <span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span> Crear
          </button>
          <p class="ub-hint">
            El cartel para pegar en el rack se imprime desde el Andén, al crear la ubicación mientras se acomoda.
          </p>
        </div>
        <p-table [value]="filas()" styleClass="p-datatable-sm surf-table" [scrollable]="true" scrollHeight="280px">
          <ng-template #header>
            <tr><th scope="col">Código</th><th scope="col">Nombre</th><th scope="col" class="num">Unidades</th><th scope="col"><span class="sr-only">Acciones</span></th></tr>
          </ng-template>
          <ng-template #body let-b>
            <tr>
              <td class="ub-mono ub-strong">{{ b.code }}</td>
              <td>{{ b.label || '—' }}</td>
              <td class="num">{{ b.unidades | number }}</td>
              <td>
                <!--
                  [UB.VN.9] Antes llamaba a DELETE /commercial/inventory/bins/:id, que se niega si la
                  ubicacion TUVO alguna vez una asignacion aunque este quitada: un boton que casi
                  siempre falla. Ahora da de baja, que es lo que la persona queria hacer, y deja
                  rastro de quien y por que. El DELETE sigue vivo para otros modulos ([UB.VN.6]).
                -->
                <button pButton size="small" severity="danger" [text]="true" (click)="pedirBaja(b)"
                  [title]="b.estado === 'baja' ? 'Ya está de baja' : 'Dar de baja'"
                  [disabled]="b.estado === 'baja'" [attr.aria-label]="'Dar de baja ' + b.code">
                  <span class="pi pi-ban" aria-hidden="true"></span>
                </button>
              </td>
            </tr>
          </ng-template>
          <ng-template #emptymessage>
            <tr><td colspan="4" class="comm-empty-cell"><div class="comm-empty"><p>Sin ubicaciones. Crea la primera.</p></div></td></tr>
          </ng-template>
        </p-table>
      </p-dialog>
    </div>
  `,
  styles: [`
    .ub-head-actions { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
    /* Escaneo: es la entrada principal, va ancha y arriba. */
    .ub-scan { display: grid; gap: .6rem; padding: .9rem; margin-bottom: 1rem; }
    .ub-scan-main { display: flex; align-items: flex-end; gap: .6rem; flex-wrap: wrap; }
    .ub-scan-main > app-scan-field { flex: 1 1 320px; min-width: 0; }
    .ub-scan-busy { display: inline-flex; align-items: center; gap: .35rem; font-size: var(--fs-xs, .72rem); color: var(--text-muted); }
    .ub-scan-miss { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap;
      padding: .5rem .65rem; border-radius: var(--r-md, 8px); font-size: var(--fs-sm, .85rem);
      border: 1px solid var(--border-color); background: var(--card-bg); }
    .ub-scan-hint { font-size: var(--fs-xs, .72rem); color: var(--text-muted); }
    .ub-scan-cands { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; }
    .ub-scan-cand { display: inline-flex; flex-direction: column; gap: .1rem; text-align: left;
      padding: .45rem .6rem; min-height: 44px; cursor: pointer; font: inherit;
      border: 1px solid var(--border-color); border-radius: var(--r-md, 8px);
      background: var(--card-bg); color: var(--text-main); }
    .ub-scan-cand:hover { border-color: var(--action); }
    .ub-scan-cand span { font-size: var(--fs-xs, .72rem); color: var(--text-muted); }
    .ub-det-acts { display: flex; flex-wrap: wrap; gap: .25rem; align-items: center; }
    .ub-mv { display: grid; gap: .9rem; }
    .ub-mv-q { padding: .7rem .8rem; border: 1px solid var(--border-color); border-radius: var(--r-md, 8px); background: var(--card-bg); }
    .ub-mv-nm { font-weight: 700; font-size: .95rem; }
    .ub-mv-sub { margin-top: .2rem; font-size: .78rem; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ub-mv-flujo { display: flex; flex-wrap: wrap; align-items: center; gap: .6rem; }
    .ub-mv-bin { flex: 1 1 0; min-width: 0; text-align: center; padding: .6rem;
      border: 1px solid var(--border-color); border-radius: var(--r-md, 8px); background: var(--card-bg); }
    .ub-mv-bin--on { border-color: var(--action); border-width: 2px; }
    /* [GP.RF.12] 11 px (antes 10): piso de letra para etiquetas y chips. */ .ub-mv-lbl { display: block; font-size: var(--fs-micro); font-weight: 700; letter-spacing: .06em;
      text-transform: uppercase; color: var(--text-muted); }
    .ub-mv-bin strong { display: block; margin-top: .2rem; font-family: var(--font-mono, monospace);
      font-size: 1.35rem; font-variant-numeric: tabular-nums; }
    .ub-mv-nota { margin: 0; }
    .ub-mv-acts { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: .5rem; }
    :host ::ng-deep .ub-w { width: 100%; min-width: 200px; }
    .ub-kpis { display: flex; gap: .75rem; margin-bottom: 1rem; flex-wrap: wrap; }
    .ub-kpi {
      flex: 1 1 140px; padding: .6rem .9rem; border-radius: var(--radius-lg, 12px);
      background: var(--surface-card, var(--surface-0)); border: 1px solid var(--surface-border);
      display: flex; flex-direction: column; gap: 2px;
    }
    .ub-kpi-n { font-size: 1.35rem; font-weight: 800; font-variant-numeric: tabular-nums; }
    .ub-kpi-l { font-size: var(--fs-xs); color: var(--text-muted); }
    /* [UB.RF.31] El sub-rotulo dice QUE universo cuenta el numero: sin el, tres cifras de familias
       distintas se leen como tres cifras de lo mismo. */
    .ub-kpi-s { font-size: var(--fs-micro); color: var(--text-muted); line-height:1.25; }
    /* [UB.RF.38] Lo que hay adentro: se agrupa con espacio y un filete, sin caja nueva. */
    /* [UB.RF.39] El resumen en UNA línea: lo que la pantalla contesta, antes de la lista. */
    .ub-resumen { margin:.25rem 0 .75rem; font-size:var(--fs-sm); color:var(--text-main); display:flex; flex-wrap:wrap; gap:.15rem .6rem; }
    /* [UB.VN.7] El rótulo del universo: de qué nivel es la lista que sigue. */
    .ub-dentro-h { margin:.5rem 0 0; padding:.5rem 0 0; border-top:1px solid var(--border-color);
      font-size:var(--fs-sm); font-weight:600; color:var(--text-main); }
    .ub-dentro { list-style:none; margin:.15rem 0 0; padding:0;
      display:flex; flex-direction:column; gap:.15rem; }
    .ub-dentro-i { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:.25rem .75rem;
      min-height:2.25rem; padding:.1rem 0; }
    .ub-dentro-n { font-weight:600; overflow-wrap:anywhere; flex:1 1 12rem; }
    @media (pointer: coarse) { .ub-dentro-i { min-height:2.75rem; } }
    .ub-kpi-nm { font-size: var(--fs-body); color: var(--text-muted); font-style:italic; }
    .ub-kpi-warn .ub-kpi-n { color: var(--bad-fg, #b91c1c); }
    .ub-layout { display: grid; grid-template-columns: minmax(300px, 380px) 1fr; gap: 1rem; align-items: start; }
    @media (max-width: 60rem) { .ub-layout { grid-template-columns: 1fr; } }
    .surf-card { background: var(--surface-card, var(--surface-0)); border: 1px solid var(--surface-border); border-radius: var(--radius-lg, 12px); padding: 1rem; margin-bottom: 1rem; }
    .ub-left, .ub-right { display: flex; flex-direction: column; }
    .ub-h2 { font-size: .95rem; font-weight: 700; margin: 0; }
    .ub-h3 { font-size: .85rem; font-weight: 700; margin: 0 0 .5rem; }
    .ub-sub { margin: 2px 0 0; font-size: .78rem; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ub-side-head { display: flex; justify-content: space-between; align-items: center; gap: .5rem; margin-bottom: .75rem; flex-wrap: wrap; }
    .ub-buscar { width: 100%; margin-bottom: .5rem; }
    .ub-chips { display: flex; gap: .35rem; margin-bottom: .75rem; flex-wrap: wrap; }
    .ub-chip {
      padding: .25rem .7rem; cursor: pointer; font: inherit; font-size: .78rem;
      background: transparent; color: var(--text-muted);
      border: 1px solid var(--surface-border); border-radius: 999px;
    }
    .ub-chip-on { border-color: var(--action); color: var(--action); font-weight: 700; }
    .ub-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; max-height: 520px; overflow: auto; }
    .ub-row {
      display: grid; grid-template-columns: auto 1fr auto; gap: .5rem; align-items: center;
      width: 100%; min-height: 44px; padding: .4rem .6rem; text-align: left; cursor: pointer;
      background: transparent; color: inherit; border: 1px solid transparent; border-radius: var(--radius-md, 8px); font: inherit;
    }
    .ub-row:hover { background: var(--surface-hover); }
    .ub-row-on { border-color: var(--action); background: var(--surface-hover); }
    .ub-row-code { font-family: var(--font-mono, monospace); font-weight: 700; font-size: .85rem; }
    .ub-row-lbl { font-size: .78rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ub-row-qty { font-size: .82rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .ub-row-vacia { font-weight: 400; font-size: var(--fs-xs); color: var(--text-muted); }
    .ub-hint-card { display: flex; align-items: center; gap: .75rem; color: var(--text-muted); font-size: .85rem; }
    .ub-badge {
      min-width: 22px; padding: 0 6px; border-radius: 999px; font-size: var(--fs-xs); font-weight: 700;
      background: var(--warn-soft-bg, var(--surface-ground)); color: var(--warn-fg, inherit); text-align: center;
    }
    .ub-field { display: flex; flex-direction: column; gap: .25rem; margin-bottom: .75rem; }
    .ub-field > span { font-size: .8rem; color: var(--text-muted); font-weight: 600; }
    .ub-field input[pInputText], .ub-field input[type=number], .ub-field input[type=date] { width: 100%; }
    .ub-row2 { display: grid; grid-template-columns: 1fr 1fr; gap: .75rem; }
    .ub-hint { font-size: .78rem; color: var(--text-muted); margin: .25rem 0 0; }
    .ub-mono { font-family: var(--font-mono, monospace); }
    .ub-strong { font-weight: 700; }
    .ub-name { max-width: 260px; }
    .ub-name small { display: block; font-size: .72rem; color: var(--text-muted); font-family: var(--font-mono, monospace); }
    .ub-sku { font-family: var(--font-mono, monospace); }
    .ub-row-click { cursor: pointer; }
    .ub-putaway { margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--surface-border); }
    .ub-bin-form { margin-bottom: 1rem; }
  `],
})
export class AlmacenUbicacionesComponent implements OnInit {
  private readonly svc = inject(BinLocationService);
  private readonly comercial = inject(ComercialService);
  private readonly catalogo = inject(AlmacenUbicacionesCatalogoService); // [UB.RF.38] el mismo que dibuja el Mapa
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  private readonly perms = inject(PermissionsService);
  private readonly uso = inject(UsoService);

  readonly tipos = TIPOS_UBICACION;

  readonly warehouses = signal<Warehouse[]>([]);
  readonly warehouseOptions = computed(() => this.warehouses().map((w) => ({ label: w.name, value: w.id })) /* [UB.RF.7] por nombre */);
  warehouseId = '';

  readonly bins = signal<WarehouseBin[]>([]);
  readonly locations = signal<LotLocation[]>([]);
  readonly unlocated = signal<UnlocatedLot[]>([]);
  readonly loading = signal(false);
  /**
   * El error se GUARDA y se muestra. Antes los tres `subscribe` de esta pantalla
   * hacían `error: () => set([])`, así que un 403 —el que de hecho tenía el rol
   * `almacenista`— se veía igual que una bodega vacía: sin racks, sin pendientes
   * y sin una sola pista de por qué.
   */
  readonly error = signal<string | null>(null);

  readonly busqueda = signal('');
  readonly tipoFiltro = signal('');

  readonly seleccionada = signal<UbicacionFila | null>(null);

  /** `[UB.VN.9]` Qué se está por dar de baja, y con qué contarlo antes de confirmar. */
  readonly bajaAlcance = signal<Alcance | null>(null);
  readonly bajaUbis = signal<readonly UbicacionDelAlcance[]>([]);
  readonly contenido = signal<LotLocation[]>([]);
  readonly cargandoDetalle = signal(false);
  readonly errorDetalle = signal<string | null>(null);

  filterProductId = '';

  // ── escaneo del rack ──
  readonly codigoRack = signal('');
  readonly escaneando = signal(false);
  /** Código que se escaneó y no existe. Se muestra con la salida (crearlo). */
  readonly escaneoSinMatch = signal<string | null>(null);
  /** El mismo código en varios almacenes: desempata la persona, no el sistema. */
  readonly escaneoCandidatos = signal<WarehouseBin[]>([]);
  /** Se incrementa para devolver el foco: sin esto no hay ráfaga de escaneos. */
  readonly refocoScan = signal(0);
  /** Carteles a imprimir (null = diálogo cerrado). */
  readonly cartel = signal<CartelUbicacion[] | null>(null);

  // ── mover un lote de rack ──
  /** Lote en movimiento (null = diálogo cerrado). */
  readonly mover = signal<{ desde: UbicacionFila; linea: LotLocation } | null>(null);
  readonly destinoCodigo = signal('');
  readonly cantidadMover = signal(0);
  readonly moviendo = signal(false);

  /**
   * El veredicto del movimiento, calculado MIENTRAS se teclea.
   *
   * La regla vive en `shared/mover-lote.ts` (pura y con candados propios) y no
   * acá: es la misma que el servidor vuelve a aplicar, y tenerla escrita dos
   * veces es cómo se desincronizan. La pantalla sólo la muestra.
   */
  readonly veredictoMover = computed<Veredicto>(() => {
    const m = this.mover();
    if (!m) return { puede: false, aviso: null, esProblema: false };
    return validarMovimiento({
      desdeCodigo: m.desde.code,
      hastaCodigo: this.destinoCodigo(),
      disponible: Number(m.linea.quantity),
      cantidad: Number(this.cantidadMover()),
      conocidas: this.filas(),
    });
  });

  readonly destinoAviso = computed(() => this.veredictoMover().aviso);
  readonly puedeMover = computed(() => !this.moviendo() && this.veredictoMover().puede);
  /**
   * `[UB.RF.38]` Quitar un lugar es tocar el CATALOGO de ubicaciones, no el inventario: por eso pide la
   * misma clave que el Mapa y Asignacion, no la de recibir. Si no la tiene, ve el contenido y no lo toca.
   */
  readonly puedeGestionar = computed(
    () => this.perms.isAdmin() || !!this.auth.user()?.permissions?.[Permission.ALMACEN_UBICACIONES_GESTIONAR],
  );

  // put-away
  readonly puProductLabel = signal<string>('');
  puProductId = '';
  puLot = '';
  puExpiry = '';
  puBin = '';
  puQty: number | null = null;
  readonly placing = signal(false);

  // administrar
  readonly binsOpen = signal(false);
  readonly savingBin = signal(false);
  newBinCode = '';
  newBinLabel = '';

  /** Las ubicaciones con su tipo derivado y las unidades como número. */
  readonly filas = computed<UbicacionFila[]>(() =>
    this.bins().map((b) => {
      const t = tipoDeUbicacion(b.code, b.label);
      return { ...b, unidades: Number(b.units || 0), tipo: t.key, tipoLabel: t.label };
    }),
  );

  /**
   * `[UB.RF.39]` Qué ES esta ubicación, dicho con lo que su código ya dice. `tipoDeUbicacion` deriva
   * «Rack / Tarima / Otra» del vocabulario VIEJO (`R-12`, `T-3`), y con el formato `BA053` **todo cae en
   * «Otra»**: medido en la pantalla viva el 2026-11-30, las 253 ubicaciones de Yurécuaro decían «Otra»,
   * una palabra que no informa nada y que se repetía 253 veces. Con un código del formato nuevo se dice
   * su zona y su nivel, que es lo que el código afirma; con uno viejo, lo de siempre.
   */
  etiquetaDe(b: UbicacionFila): string {
    const p = parseLocationCode(b.code);
    if (p.ok) return `${p.parts.zona === 'B' ? 'Bodega' : 'Tienda'} · pasillo ${p.parts.pasillo} · nivel ${p.parts.nivel}`;
    return b.label || b.tipoLabel;
  }

  /**
   * `[UB.RF.39]` ¿Sirve de algo filtrar por «Rack / Tarima / Otra»? Sólo si alguna ubicación usa ese
   * vocabulario. Donde todas son del formato `BA053`, los tres botones filtran por una palabra que
   * ninguna lleva de verdad: ocupan lugar y no deciden nada.
   */
  readonly hayTipoViejo = computed(() => this.ubicacionesReales().some((b) => !parseLocationCode(b.code).ok));

  /**
   * `[UB.RF.38]` Abre por **las que tienen producto, la mas cargada primero**: eso es el trabajo. Antes
   * abria con todas mezcladas, vacias incluidas, ordenadas por codigo — y en Yurecuaro eso son 324
   * renglones donde las 226 que importan no se distinguen. El chip «Todas» sigue a un toque.
   */
  /**
   * `[UB.VN.10]` La busqueda usa el buscador UNICO del repo (`coincideBusqueda`, fase BU), no un
   * `.includes()` propio. Lo que cambia para quien la usa: tolera acentos y acepta las palabras en
   * cualquier orden, asi que «053 BA» encuentra `BA053` igual que «BA 053». Antes no: era un solo
   * bloque literal en minusculas, y el que tecleaba al reves creia que la ubicacion no existia.
   */
  readonly filasVisibles = computed(() => {
    const q = this.busqueda();
    const t = this.tipoFiltro();
    const m = this.conteoPorCodigo();
    // `[UB.CR.8]` Tres mitades, no dos: con producto · sin nada · todas. Sin conteos (`m` vacío)
    // no se puede decir cuál es cuál, así que se cae a «todas» en vez de dibujar una lista falsa.
    const base = !m.size
      ? this.ubicacionesReales()
      : this.soloSinProducto()
        ? this.sinProducto()
        : this.soloConProducto()
          ? this.conProducto()
          : this.ubicacionesReales();
    return base.filter((b) => {
      if (t && b.tipo !== t) return false;
      return coincideBusqueda(q, b.code, b.label, b.tipoLabel);
    });
  });

  /**
   * `[UB.RF.31]` Las que SON ubicaciones de almacen. `listBins` devuelve todo `warehouse_bins`, y ahi
   * viven tambien las carretas y los lugares de espera: contarlas como ubicaciones es lo que hacia que
   * esta pantalla dijera 3 donde el Mapa dice 0. Un renglon sin `familia` (dato viejo) cuenta como
   * ubicacion, que es lo que era antes de que la columna existiera.
   */
  readonly ubicacionesReales = computed(() => this.filas().filter((b) => !b.familia || b.familia === 'ubicacion' || b.familia === 'legado'));
  /** `[UB.RF.20]` Las que se pueden usar, y las que alguien dio de baja: dos universos, dos cifras. */
  readonly ubicacionesActivas = computed(() => this.ubicacionesReales().filter((b) => b.estado !== 'baja'));
  readonly ubicacionesDeBaja = computed(() => this.ubicacionesReales().filter((b) => b.estado === 'baja'));
  readonly fueraDelMapa = computed(() => this.filas().length - this.ubicacionesReales().length);
  readonly conMercancia = computed(() => this.filas().filter((b) => b.unidades > 0).length);
  readonly porUbicarTotal = computed(() => this.unlocated().reduce((a, u) => a + Number(u.to_locate || 0), 0));

  readonly binOptions = computed(() =>
    this.filas().map((b) => ({ label: `${b.code}${b.label ? ' · ' + b.label : ''}`, value: b.id })),
  );

  ngOnInit(): void {
    this.comercial.listWarehouses().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (ws: Warehouse[]) => {
        this.warehouses.set(ws || []);
        // [UB.RF.7] Antes abría vacío («elige un almacén») aunque la persona viniera de elegirlo en el
        // Mapa. Abre el que eligió en Ubicaciones; si no, el suyo; si sólo maneja uno, ése.
        if (this.warehouseId) return;
        const lista = ws || [];
        const suyo = lista.find((w) => w.code === this.auth.user()?.warehouse_code)?.id ?? (lista.length === 1 ? lista[0].id : null);
        const elegido = elegirAlmacen(lista, suyo);
        if (elegido) { this.warehouseId = elegido; this.reload(); }
      },
      error: () => this.warehouses.set([]),
    });
  }

  /** [UB.RF.7] Cambiar de almacén aquí lo recuerda también para el Mapa y Asignación. */
  cambiarAlmacen(): void {
    guardarAlmacenPreferido(this.warehouseId);
    this.reload();
  }

  /**
   * `[UB.RF.38]` **Cuántos productos tiene cada ubicación.** Es el dato que convierte esta pantalla en
   * algo útil: el catálogo de ubicaciones sí sabe dónde VA cada producto (1,946 lugares en Yurécuaro,
   * 52 en Padre Hidalgo, medido el 2026-11-30), mientras que lo que esta pantalla publicaba —mercancía
   * acomodada con escaneo— tiene **una fila en toda la base**, del 5 de octubre.
   *
   * Se pide al mismo endpoint que dibuja el Mapa, así que las dos pantallas cuentan lo mismo.
   */
  readonly conteoPorCodigo = signal<ReadonlyMap<string, number>>(new Map());

  private cargarConteos(): void {
    const w = this.warehouseId;
    if (!w) return;
    this.catalogo.list(w).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        const m = new Map<string, number>();
        for (const u of d.ubicaciones ?? []) m.set(u.code.toUpperCase(), u.productos_asignados ?? 0);
        this.conteoPorCodigo.set(m);
      },
      // Sin conteos la pantalla sigue sirviendo: se declara, no se dibuja un cero.
      error: () => this.conteoPorCodigo.set(new Map()),
    });
  }

  /** `[UB.RF.38]` Cuántos productos tienen su lugar en esta ubicación. `null` = todavía no se midió. */
  productosDe(b: UbicacionFila): number | null {
    const m = this.conteoPorCodigo();
    if (!m.size) return null;
    return m.get(b.code.toUpperCase()) ?? 0;
  }

  /** `[UB.RF.38]` Las ubicaciones QUE TIENEN producto, la más cargada primero: eso es el trabajo. */
  readonly conProducto = computed(() => {
    const m = this.conteoPorCodigo();
    return this.ubicacionesReales()
      .filter((b) => (m.get(b.code.toUpperCase()) ?? 0) > 0)
      .sort((a, b) => (m.get(b.code.toUpperCase()) ?? 0) - (m.get(a.code.toUpperCase()) ?? 0));
  });

  /**
   * `[UB.CR.5]` Las dos mitades del universo, antes de la lista. `conteoPorCodigo()` vacío es
   * «todavía no sé», no «ninguna tiene»: es la misma guarda que ya hace `productosDe()`.
   */
  readonly resumen = computed(() =>
    resumenDeContenido(
      this.ubicacionesActivas().length,
      this.conProducto().filter((b) => b.estado !== 'baja').length,
      this.conteoPorCodigo().size > 0,
      this.ubicacionesDeBaja().length,
    ),
  );

  /** `[UB.RF.38]` Mostrar sólo las que tienen producto (por omisión) o todas, con su conteo dicho. */
  readonly soloConProducto = signal(true);

  /**
   * `[UB.CR.8]` **La mitad vacía también se puede LISTAR, no sólo contar.**
   *
   * `[UB.CR.5]` puso arriba «Sin nada asignado: N», que es la cifra que busca quien llega con
   * producto nuevo. Pero la lista sólo sabía dos cosas —«Con producto» y «Todas»—, así que para
   * ver esas N había que apagar un filtro y después encontrarlas a ojo entre las demás. Una cifra
   * que se publica y no se puede recorrer es la ley 12: el número denuncia y no lleva a arreglarlo.
   *
   * Medido en prod el 2026-12-12 (una fila por ubicación; el `LEFT JOIN` a `bin_assignments`
   * multiplica y daba 3,252 donde hay 370): La Piedad Abastos **16 vacías de 370**, Yurécuaro
   * **71 de 324**, Padre Hidalgo **402 de 407**. En Abastos son 16 renglones entre 370: a ojo no
   * se encuentran.
   *
   * ⛔ Las dadas de baja NO entran acá, por `[UB.RF.20]`: no tener producto y no poder usarse son
   * cosas distintas, y mezclarlas ofrecería como lugar lo que Edgar mandó eliminar.
   */
  readonly soloSinProducto = signal(false);

  /** `[UB.CR.8]` Activas (no de baja) a las que nadie asignó producto. Vacío si aún no se midió. */
  readonly sinProducto = computed(() => {
    const m = this.conteoPorCodigo();
    if (!m.size) return [];
    return this.ubicacionesActivas().filter((b) => (m.get(b.code.toUpperCase()) ?? 0) === 0);
  });

  /** `[UB.CR.8]` Un clic en una cifra de arriba deja la lista en esa mitad. */
  verDesdeResumen(llave: string): void {
    this.soloConProducto.set(llave === 'con');
    this.soloSinProducto.set(llave === 'sin');
    if (llave === 'baja') this.busqueda.set('');
  }

  /**
   * `[UB.VN.7]` Los productos de la ubicación abierta, **pedidos por nivel**. Antes se pedía el RACK
   * entero cortado en 50 y se afinaba al nivel en el navegador: cortar primero y filtrar después
   * pierde justo lo que se busca. Medido en prod el 2026-12-07, 22 de 115 racks pasan de 50
   * productos (el mayor, 97) y 121 niveles cuelgan de ellos: podían leerse vacíos siendo falso.
   *
   * Agravante que esto cierra: el número del renglón sale del catálogo y es correcto, la lista
   * salía del corte. El encabezado decía 28 y la lista pintaba 4, sin que nada lo explicara.
   */
  readonly productosDentro = signal<ProductLocationRow[]>([]);
  readonly cargandoDentro = signal(false);
  /** De cuántos es la lista abierta, según el servidor. Rótulo y aviso de tope salen de acá. */
  readonly totalDentro = signal(0);
  /** `null` = no se topó; si no, «Se muestran 50 de 97». */
  readonly topeDentro = signal<string | null>(null);
  private folioDentro = 0;

  /** `[UB.VN.7]` «Los 28 de BA051»: el rótulo nombra el nivel del que habla. */
  readonly rotuloDentro = computed(() => rotuloDeContenido(this.seleccionada()?.code ?? '', this.totalDentro()));

  private cargarProductosDe(code: string): void {
    const w = this.warehouseId;
    const bin = codigoDeNivel(code);
    const folio = ++this.folioDentro;
    this.productosDentro.set([]);
    this.totalDentro.set(0);
    this.topeDentro.set(null);
    if (!w || !bin) return;
    this.cargandoDentro.set(true);
    this.catalogo.products(w, { ...pedidoDeNivel(bin), limit: TOPE_CONTENIDO })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (l) => {
          if (folio !== this.folioDentro) return;
          this.cargandoDentro.set(false);
          const c = leerContenidoDeNivel(bin, l);
          this.productosDentro.set(c.filas);
          this.totalDentro.set(c.total);
          this.topeDentro.set(c.tope);
        },
        error: () => { if (folio === this.folioDentro) this.cargandoDentro.set(false); },
      });
  }

  /** `[UB.RF.38]` El lugar de ESTE producto en la ubicación abierta, para poder quitarlo desde acá. */
  lugarDe(r: ProductLocationRow): { id: string; code: string } | null {
    const code = this.seleccionada()?.code?.toUpperCase();
    const l = code ? (r.lugares ?? []).find((x) => x.code.toUpperCase() === code) : null;
    return l ? { id: l.id, code: l.code } : null;
  }

  /**
   * `[UB.RF.38]` Quitar el lugar desde donde se ve el error, parado frente al anaquel. Mismo endpoint
   * que ya usa Asignación (`removeAssignment`): no es un camino de escritura nuevo.
   */
  async quitarDeLaUbicacion(r: ProductLocationRow, l: { id: string; code: string }): Promise<void> {
    if (this.quitando()) return;
    this.quitando.set(true);
    try {
      await firstValueFrom(this.catalogo.removeAssignment(l.id));
      this.productosDentro.update((xs) => xs.filter((x) => x.product_id !== r.product_id));
      this.totalDentro.update((n) => Math.max(0, n - 1));
      this.conteoPorCodigo.update((m) => {
        const n = new Map(m);
        n.set(l.code.toUpperCase(), Math.max(0, (n.get(l.code.toUpperCase()) ?? 1) - 1));
        return n;
      });
      this.toast.add({ severity: 'success', summary: 'Listo', detail: `${r.nombre} se quitó de ${l.code}.` });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo quitar', detail: this.motivo(e) });
    } finally {
      this.quitando.set(false);
    }
  }
  readonly quitando = signal(false);

  reload(): void {
    if (!this.warehouseId) return;
    this.loading.set(true);
    this.error.set(null);
    this.cerrarDetalle();

    this.svc.listBins(this.warehouseId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.bins.set(r || []); this.loading.set(false); },
      error: (e) => { this.loading.set(false); this.error.set(this.motivo(e)); },
    });
    this.cargarConteos(); // [UB.RF.38] cuántos productos tiene cada ubicación
    // El auxiliar sólo se pide con un producto elegido: sin filtro trae hasta 1000
    // renglones que nadie va a leer, y el contenido por ubicación ya lo da el detalle.
    if (this.filterProductId) {
      this.svc.locations(this.warehouseId, this.filterProductId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => this.locations.set(r || []),
        error: (e) => this.error.set(this.motivo(e)),
      });
    } else {
      this.locations.set([]);
    }
    this.svc.unlocated(this.warehouseId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.unlocated.set(r || []),
      error: (e) => this.error.set(this.motivo(e)),
    });
  }

  /** Un 403 tiene que decir que es un 403, no quedar como "no hay nada". */
  private motivo(e: unknown): string {
    const x = e as { status?: number; error?: { message?: string } };
    if (x?.status === 403) return 'Tu rol no tiene permiso para ver las ubicaciones de este almacén.';
    return x?.error?.message || 'No se pudo leer cómo está acomodado el almacén.';
  }

  abrir(b: UbicacionFila): void {
    this.cargarProductosDe(b.code); // [UB.RF.38] que hay adentro
    this.seleccionada.set(b);
    this.contenido.set([]);
    this.errorDetalle.set(null);
    this.cargandoDetalle.set(true);
    // `binContents` y no `locations`: el segundo corta en 1000 sin avisar, y el
    // contenido de un rack no se puede mostrar a medias.
    this.svc.binContents(b.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.contenido.set(r || []); this.cargandoDetalle.set(false); },
      error: (e) => { this.cargandoDetalle.set(false); this.errorDetalle.set(this.motivo(e)); },
    });
  }

  /**
   * Un disparo de la pistola (o Enter a mano) sobre el cartel del rack.
   *
   * Resuelve contra el servidor y **no contra la lista ya cargada**: la lista es
   * de un solo almacén y el que escanea puede no haber elegido ninguno. Un
   * código que no existe NO es un error — es la respuesta, y trae la salida
   * (darlo de alta).
   */
  escanearRack(): void {
    const code = this.codigoRack().trim();
    if (!code || this.escaneando()) return;
    this.escaneando.set(true);
    this.escaneoSinMatch.set(null);
    this.escaneoCandidatos.set([]);

    this.svc.lookupBin(code, this.warehouseId || undefined)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => {
          this.escaneando.set(false);
          if (r.match) { this.abrirDesdeLookup(r.match, r); return; }
          if (r.candidates?.length) { this.escaneoCandidatos.set(r.candidates); return; }
          this.escaneoSinMatch.set(r.code);
          this.refocoScan.update((n) => n + 1);
        },
        error: (e) => {
          this.escaneando.set(false);
          this.toast.add({
            severity: 'error', summary: 'No se pudo leer la ubicación', life: 8000,
            detail: motivoHttp(e, 'buscar la ubicación escaneada'),
          });
        },
      });
  }

  /**
   * Muestra el rack resuelto por el escaneo.
   *
   * Si es de otro almacén, **se cambia el selector**: dejar la pantalla en el
   * almacén anterior mostrando el contenido de un rack de otro es la forma más
   * rápida de acomodar mercancía en la bodega equivocada.
   *
   * Cuando el lookup ya trajo el contenido (`match` + `contents`) se pinta ése y
   * no se vuelve a pedir: es la misma consulta y el que escanea está esperando.
   */
  abrirDesdeLookup(b: WarehouseBin, r?: BinLookup): void {
    this.escaneoCandidatos.set([]);
    this.escaneoSinMatch.set(null);

    const cambiaAlmacen = this.warehouseId !== b.warehouse_id;
    if (cambiaAlmacen) {
      this.warehouseId = b.warehouse_id;
      this.reload(); // `reload` limpia el detalle; por eso la selección va después
    }

    const t = tipoDeUbicacion(b.code, b.label);
    const unidades = r?.totals?.unidades ?? Number(b.units || 0);
    this.seleccionada.set({ ...b, unidades, tipo: t.key, tipoLabel: t.label });
    this.errorDetalle.set(null);

    if (r?.contents) {
      this.contenido.set(r.contents);
      this.cargandoDetalle.set(false);
    } else {
      this.abrir({ ...b, unidades, tipo: t.key, tipoLabel: t.label });
    }
    this.codigoRack.set('');
    this.refocoScan.update((n) => n + 1);
  }

  /** Da de alta la ubicación que se acaba de escanear y no existía. */
  crearDesdeEscaneo(code: string): void {
    if (!this.warehouseId) return;
    this.newBinCode = code;
    this.newBinLabel = '';
    this.createBin();
  }

  /** La cámara no abrió (sin HTTPS o sin permiso): se dice el motivo real. */
  avisoCamara(msg: string): void {
    this.toast.add({ severity: 'warn', summary: 'Cámara no disponible', detail: msg, life: 8000 });
  }

  /** `[UB.VN.12]` Deja constancia del fallo de cámara: hoy no se cuenta ninguno (ver gemelo en Asignación). */
  registrarFalloCamara(f: { motivo: string; seguro: boolean | null }): void {
    this.uso.reportarIncidente('camara_no_abrio', { motivo: f.motivo, contexto_seguro: f.seguro, pantalla: 'ubicaciones_contenido' });
  }

  /** Abre el movimiento de un lote, con la cantidad completa precargada. */
  abrirMover(desde: UbicacionFila, linea: LotLocation): void {
    this.mover.set({ desde, linea });
    this.destinoCodigo.set('');
    this.cantidadMover.set(Number(linea.quantity) || 0);
  }

  cerrarMover(): void {
    this.mover.set(null);
    this.destinoCodigo.set('');
    this.cantidadMover.set(0);
  }

  confirmarMover(): void {
    const m = this.mover();
    if (!m || !this.puedeMover()) return;
    this.moviendo.set(true);
    this.svc.moveLot({
      warehouse_id: this.warehouseId,
      product_id: m.linea.product_id,
      lot_code: m.linea.lot_code,
      expiry_date: m.linea.expiry_date ? String(m.linea.expiry_date).slice(0, 10) : undefined,
      from_bin_id: m.desde.id,
      to_bin_code: this.destinoCodigo().trim(),
      quantity: Number(this.cantidadMover()),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.moviendo.set(false);
        const destino = this.destinoCodigo().trim().toUpperCase();
        this.cerrarMover();
        this.toast.add({
          severity: 'success', summary: 'Movido',
          detail: `${r.quantity} a ${destino}` + (r.queda_en_origen > 0
            ? ` · quedan ${r.queda_en_origen} en ${m.desde.code}`
            : ` · ${m.desde.code} queda vacío`),
        });
        // Se recarga y se vuelve a abrir el rack de origen: el operario está
        // mirando ESE rack y quiere ver cómo quedó, no volver a la lista.
        this.reload();
        this.abrirPorCodigo(m.desde.code);
      },
      error: (e) => {
        this.moviendo.set(false);
        this.toast.add({
          severity: 'error', summary: 'No se pudo mover', life: 8000,
          detail: motivoHttp(e, 'mover la mercancía de ubicación'),
        });
      },
    });
  }

  /** Reimprime el cartel de una ubicación ya existente (se despegan, se mojan). */
  reimprimirCartel(b: UbicacionFila): void {
    const w = this.warehouses().find((x) => x.id === b.warehouse_id);
    this.cartel.set([{ code: b.code, label: b.label || b.tipoLabel, almacen: b.warehouse_code || w?.code || null }]);
  }

  /** Salta al rack desde el resultado de "dónde está este producto". */
  abrirPorCodigo(code: string | null | undefined): void {
    if (!code) return;
    const b = this.filas().find((x) => x.code.trim().toLowerCase() === String(code).trim().toLowerCase());
    if (b) this.abrir(b);
  }

  cerrarDetalle(): void {
    this.seleccionada.set(null);
    this.contenido.set([]);
    this.errorDetalle.set(null);
  }

  onPuProduct(hit: ProductHit | null): void {
    this.puProductId = hit?.id || '';
    this.puProductLabel.set(hit ? `${hit.sku || ''} · ${hit.label}` : '');
  }

  onFilterProduct(hit: ProductHit | null): void {
    this.filterProductId = hit?.id || '';
    this.reload();
  }

  prefillFromUnlocated(u: UnlocatedLot): void {
    if (!this.canReceive()) return;
    this.puProductId = u.product_id;
    this.puProductLabel.set(`${u.sku || ''} · ${u.product_name || u.product_id}`);
    this.puLot = u.lot_code;
    this.puExpiry = u.expiry_date || '';
    this.puQty = Number(u.to_locate);
    this.toast.add({ severity: 'info', summary: 'Precargado', detail: 'Elige la ubicación y confirma' });
  }

  canDoPutAway(): boolean {
    return !!this.warehouseId && !!this.puProductId && !!this.puBin && !!this.puQty && this.puQty > 0;
  }

  doPutAway(): void {
    if (!this.canDoPutAway()) return;
    this.placing.set(true);
    this.svc.putAway({
      warehouse_id: this.warehouseId,
      product_id: this.puProductId,
      lot_code: this.puLot?.trim() || undefined,
      expiry_date: this.puExpiry || undefined,
      bin_id: this.puBin,
      quantity: Number(this.puQty),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.placing.set(false);
        this.toast.add({ severity: 'success', summary: 'Acomodado', detail: `${this.puQty} unidades` });
        this.puLot = ''; this.puExpiry = ''; this.puQty = null;
        this.reload();
      },
      error: (e) => {
        this.placing.set(false);
        this.toast.add({ severity: 'error', summary: 'No se pudo acomodar', life: 8000, detail: motivoHttp(e, 'acomodar la mercancía') });
      },
    });
  }

  canReceive(): boolean {
    return this.perms.isAdmin() || !!this.auth.user()?.permissions?.[Permission.COMMERCIAL_INVENTORY_RECIBIR];
  }

  /**
   * Administrar = dar de alta y borrar ubicaciones. **Crear** también lo puede
   * quien recibe (WMS-REC.9b: la bodega se rotula a medida que se usa), así que
   * el panel se abre con cualquiera de los dos; el borrado lo sigue frenando el
   * backend con `ASIGNAR`.
   */
  canAssign(): boolean {
    return this.perms.isAdmin()
      || !!this.auth.user()?.permissions?.[Permission.COMMERCIAL_INVENTORY_ASIGNAR]
      || this.canReceive();
  }

  createBin(): void {
    if (!this.newBinCode.trim() || !this.warehouseId) return;
    this.savingBin.set(true);
    this.svc.createBin({
      warehouse_id: this.warehouseId,
      code: this.newBinCode.trim().toUpperCase(),
      label: this.newBinLabel?.trim() || undefined,
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (b) => {
        this.savingBin.set(false);
        this.newBinCode = ''; this.newBinLabel = '';
        this.escaneoSinMatch.set(null);
        this.toast.add({
          severity: 'success', summary: 'Ubicación creada',
          detail: `${b.code} — imprime el cartel y pégalo antes de acomodar.`,
        });
        // El cartel se ofrece de una: una ubicación sin cartel pegado es una
        // ubicación que nadie vuelve a encontrar ni la pistola puede leer.
        this.cartel.set([{ code: b.code, label: b.label || null, almacen: b.warehouse_code || null }]);
        this.reload();
      },
      error: (e) => {
        this.savingBin.set(false);
        // `motivoHttp` y no `e.error.message || 'Error'`: un 500 y una petición que
        // ni salió llegan SIN mensaje, y las dos se veían como "Error" — que es lo
        // que dejó la falla de la bodega sin diagnóstico.
        this.toast.add({ severity: 'error', summary: 'No se pudo crear', life: 9000, detail: motivoHttp(e, 'crear la ubicación') });
      },
    });
  }

  /**
   * `[UB.VN.9]` Pide dar de baja UN nivel. La cuenta sale de lo que la pantalla ya tiene —estado y
   * productos asignados— así que el diálogo abre con la cifra puesta, sin ir al servidor primero.
   */
  pedirBaja(b: UbicacionFila): void {
    const code = b.code.toUpperCase();
    this.bajaUbis.set([{ code, estado: b.estado, productos: this.conteoPorCodigo().get(code) ?? 0 }]);
    this.bajaAlcance.set({ tipo: 'niveles', binIds: [b.id], codes: [b.code] });
  }

  deleteBin(b: UbicacionFila): void {
    this.svc.deleteBin(b.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.toast.add({ severity: 'info', summary: 'Ubicación eliminada' }); this.reload(); },
      error: (e) => this.toast.add({
        severity: 'error', summary: 'No se pudo eliminar', life: 8000,
        detail: e?.status === 403
          ? 'Borrar una ubicación exige el permiso de asignar layout (no alcanza con el de recibir).'
          : motivoHttp(e, 'borrar la ubicación'),
      }),
    });
  }
}
