import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
  type WritableSignal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { ToastModule } from 'primeng/toast';
import { ConfirmationService, MessageService } from 'primeng/api';
import {
  PRODUCT_PRICE_EVIDENCE_MAX_BYTES,
  warehouseName,
  type ProductPriceChangeActionResultDto,
  type ProductPriceChangeKind,
  type ProductPriceChangePlanDto,
  type ProductPriceServerStateDto,
  type ProductPriceStateDto,
  type ProposeProductPriceChangeDto,
} from '@megadulces/contracts';
import type { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CatalogoMenuComponent } from './catalogo-menu.component';
import { CambiosPrecioService } from '../cambios-precio.service';
import {
  MOTIVO_MAXIMO,
  TIPO_TEXTO,
  agruparPlan,
  armarPropuesta,
  avisosDelPlan,
  haceCuanto,
  hoyDelDescuento,
  impuestosDelPrecio,
  motivoDelCambio,
  motivoValido,
  normalizarDecimal,
  notaDeTramos,
  pesos,
  porcentaje,
  proveedorTexto,
  sucursalesTexto,
  unidadTexto,
  type CapturaDeCambio,
  type RenglonDelPlan,
} from '../cambios-precio';
import { publicadoTexto } from '../precio-por-volumen';
import { detalleDelPlan, fichaPorProponer, frenosEnLaTabla, redondeoApagado, ponerAlDia, tocada, unidadesDeHoy, type UnidadDeFicha } from '../ficha-unica-precios';
import { ComprasFichaPreciosComponent } from '../components/compras-ficha-precios.component';

/** El texto con que el servidor dice que falta el motivo: aquí el motivo tiene su propio campo. */
const FALTA_EL_MOTIVO = 'falta el motivo';
const CAMPOS_DE_FICHA: Record<string, string> = {
  proveedor: 'proveedor', unidades: 'unidades', factores: 'factores', costos: 'costos', markups: 'markups', precios: 'precios', iva: 'IVA', ieps: 'IEPS',
};
/** El documento que respalda cada tipo de cambio, con el nombre que le da quien lo usa. */
const DOCUMENTO: Record<ProductPriceChangeKind, string> = {
  supplier_cost: 'Lista o factura del proveedor',
  branch_cost: 'Lista o acuerdo de la sucursal',
  markup: 'Documento de respaldo',
  price: 'Documento de respaldo',
  volume: 'Documento de respaldo',
  price_sheet: 'Documento de respaldo',
};

const mayuscula = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** Un campo de número con texto que no es número (Postel: los adornos «$», «%» y «,» sí se aceptan). */
const noEsNumero = (v: string) => v.trim() !== '' && normalizarDecimal(v) == null;

/**
 * `[CPK.1.4]` — **Proponer cambio de costo o precio** (captura). Pregunta: «¿cómo propongo el costo o el precio nuevo
 * de este producto?». Ficha de pantalla: `FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.14.
 *
 *  · El producto y lo que tiene hoy, por unidad; qué cambia; los campos de ese cambio con el valor de hoy al lado; el
 *    plan que saldría (cada casilla en palabras, «Las 9» si es igual en todas; el historial de precios, plegado);
 *    motivo y documento; un botón.
 *  · El plan se pide al servidor medio segundo después de la última tecla (el mismo armador que compara contra Kepler);
 *    la pantalla no calcula precios.
 *  · Si el producto no es homogéneo, tiene un cambio abierto o el armador lo frena, lo dice arriba y el botón no se
 *    habilita. Con la lista adjunta, un costo del proveedor queda aprobado al proponerlo (D4): el botón dice
 *    «Proponer y aprobar» y el pie lo explica antes del clic.
 *  · Al proponer, la pantalla se queda: el motivo y la lista siguen puestos para el siguiente producto de la misma lista.
 *  · La lista es del proveedor del producto donde se adjuntó. Si el siguiente es de otro proveedor, se quita y se dice:
 *    con la de otro, un costo quedaba aprobado sin segunda firma (D4) y sin su respaldo.
 *  · `[CPK.1.8.5]` «Markup y precios» junta lo que eran tres opciones: se teclea un markup y la Suite sugiere el precio y
 *    los niveles por volumen (§4.18). Se propone con la huella de la vista previa que se vio. Con `?cambia=precio` (o la
 *    liga vieja, `volumen`) abre en esa opción.
 *  · Lo tecleado no se pierde: salir, recargar o buscar otro producto con campos escritos pide confirmación.
 */
@Component({
  selector: 'app-compras-cambio-precio-nuevo',
  standalone: true,
  imports: [FormsModule, RouterLink, ButtonModule, ConfirmDialogModule, InputTextModule, SelectModule, TableModule, ToastModule, LoadStateComponent, SegmentedComponent, CatalogoMenuComponent, ComprasFichaPreciosComponent],
  providers: [MessageService, ConfirmationService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:beforeunload)': 'alCerrarVentana($event)' },
  template: `
    <p-toast />
    <p-confirmdialog />
    <div class="surf-page cpn">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Proponer cambio de costo o precio</h1>
        </div>
        <a pButton [routerLink]="deLaLista ? '/compras/catalogo/cambios/por-revisar' : '/compras/catalogo/cambios'" class="p-button-text p-button-sm">
          <i class="pi pi-arrow-left" aria-hidden="true"></i><span class="p-button-label">{{ deLaLista ? 'Volver a precios por revisar' : 'Volver a cambios' }}</span>
        </a>
      </header>

      <app-catalogo-menu />

      @if (hecho(); as h) {
        <section class="cpn-hecho" role="status" aria-labelledby="cpn-hecho-t">
          <p id="cpn-hecho-t"><i class="pi pi-check-circle" aria-hidden="true"></i>
            <strong>{{ h.folio }}</strong> {{ h.status === 'approved' ? 'aprobado' : 'propuesto' }}. {{ h.message }}
            <a routerLink="/compras/catalogo/cambios" [queryParams]="ligaDelHecho(h)">Ver el cambio</a>
          </p>
          @if (motivo().trim() || evidencia()) {
            <p class="cpn-sub">{{ evidencia() ? 'El motivo y el documento siguen puestos: busca el siguiente producto de la misma lista.' : 'El motivo sigue puesto para el siguiente producto.' }}</p>
          }
        </section>
      }

      <form class="cpn-form" (ngSubmit)="buscar()">
        <label for="cpn-sku" class="cpn-label">SKU</label>
        <div class="cpn-fila">
          <input #skuInput pInputText id="cpn-sku" name="sku" [ngModel]="sku()" (ngModelChange)="sku.set($event)" autocomplete="off"
                 enterkeyhint="search" autofocus />
          <button pButton type="submit" class="p-button-outlined p-button-sm" [disabled]="buscando() || !sku().trim()">
            <span class="p-button-label">Buscar producto</span>
          </button>
        </div>
      </form>

      @if (buscando() || errorEstado() || noExiste() || estado()) {
      <app-load-state [loading]="buscando()" [error]="errorEstado()" [isEmpty]="noExiste()" [skeletonRows]="4"
                      errorTitle="No se pudo leer el producto" emptyIcon="pi-search" emptyTitle="No existe ese SKU en Kepler"
                      emptyHint="Revisa el SKU y búscalo otra vez." (retry)="buscar()">
      @if (estado(); as st) {
        <section class="cpn-hoy" aria-labelledby="cpn-hoy-t">
          <h2 id="cpn-hoy-t" class="cpn-h2">{{ st.description || 'Sin descripción' }} <span class="cpn-sub">SKU {{ st.product_code }}</span></h2>
          @if (ficha(); as f) {
            @if (kind() !== 'price_sheet') {
            <ul class="cpn-unidades">
              @for (u of unidades(); track u.i) {
                <li><strong>{{ u.nombre }}</strong>: costo {{ pesos(f.costs[u.i]) }} sin impuestos · markup {{ porcentaje(f.markups[u.i]) }} · precio {{ pesos(f.prices[u.i]) }} {{ impuestos() }}</li>
              }
            </ul>
            }
            <p class="cpn-sub">Proveedor de la ficha: {{ proveedorTexto(f.supplier_code, st.supplier_names) }} · Leído de Kepler {{ haceCuanto(st.read_at.kdii) }}</p>
          }
          @for (a of avisosDelProducto(); track a.texto) {
            <p class="cpn-freno" role="alert"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> {{ a.texto }}
              @if (a.liga) { <a [routerLink]="a.liga.ruta" [queryParams]="a.liga.params">{{ a.liga.texto }}</a> }
            </p>
          }
        </section>

        @if (!bloqueado()) {
        <section class="cpn-paso" aria-labelledby="cpn-tipo-t">
          <h2 id="cpn-tipo-t" class="cpn-h2">Qué cambia</h2>
          <app-segmented [options]="tipos" [value]="kind()" (valueChange)="cambiarTipo($event)" ariaLabel="Qué cambia" />

          @switch (kind()) {
            @case ('price_sheet') {
              <div class="cpn-redondeo">
                <button pButton type="button" class="p-button-outlined p-button-sm" id="cpn-redondear" (click)="redondear()"><span class="p-button-label">Redondear precios</span></button>
                @if (apagado()) { <span class="cpn-sub" id="cpn-apagado">El redondeo está apagado: los precios quedan como están.</span> }
              </div>
              <app-compras-ficha-precios [impuestos]="impuestos()" [(unidades)]="hojas" [deHoy]="deHoy()" [sheet]="hoja()" [calculando]="!!propuesta() && !planVigente() && !errorPlan()" />
            }
            @default {
              <div class="cpn-campos">
                @if (kind() === 'branch_cost') {
                  <div class="cpn-campo">
                    <label for="cpn-suc">Sucursal</label>
                    <p-select inputId="cpn-suc" [options]="opcionesSucursal()" optionLabel="label" optionValue="value" [ngModel]="sucursal()"
                              (ngModelChange)="sucursal.set($event)" placeholder="Elige la sucursal" appendTo="body" />
                  </div>
                }
                <div class="cpn-campo">
                  @if (opcionesProveedor().length === 1) {
                    <span class="cpn-label">Proveedor</span>
                    <span>{{ opcionesProveedor()[0].label }}</span>
                  } @else {
                    <label for="cpn-prov">Proveedor</label>
                    <p-select inputId="cpn-prov" [options]="opcionesProveedor()" optionLabel="label" optionValue="value" [ngModel]="proveedor()"
                              (ngModelChange)="elegirProveedor($event)" appendTo="body" />
                  }
                </div>
                <div class="cpn-campo">
                  <label for="cpn-costo">Costo por {{ unidadMayor() }}, sin impuestos</label>
                  <input pInputText id="cpn-costo" inputmode="decimal" autocomplete="off" [ngModel]="costo()" (ngModelChange)="costo.set($event)"
                         (blur)="tocar('costo')" [attr.aria-invalid]="malo('costo', costo())" aria-describedby="cpn-costo-hoy" />
                  <small class="cpn-sub" id="cpn-costo-hoy">Hoy: {{ pesos(renglonDeLista()?.cost) }}</small>
                  @if (malo('costo', costo())) { <small class="cpn-error">No es un costo. Escribe solo el número, como 125.50</small> }
                </div>
                @for (i of [0, 1, 2]; track i) {
                  <div class="cpn-campo cpn-campo--corto">
                    <label [for]="'cpn-d' + i">Descuento {{ i + 1 }} (%)</label>
                    <input pInputText [id]="'cpn-d' + i" inputmode="decimal" autocomplete="off" [ngModel]="descuentos()[i]"
                           (ngModelChange)="poner(descuentos, i, $event)" (blur)="tocar('d' + i)"
                           [attr.aria-invalid]="malo('d' + i, descuentos()[i])" [attr.aria-describedby]="'cpn-d' + i + '-hoy'" />
                    <small class="cpn-sub" [id]="'cpn-d' + i + '-hoy'">{{ hoyDelDescuento(i, renglonDeLista()?.discounts?.[i], !!renglonDeLista()) }}</small>
                    @if (malo('d' + i, descuentos()[i])) { <small class="cpn-error">No es un porcentaje.</small> }
                  </div>
                }
              </div>
            }
          }
        </section>

        <section class="cpn-paso" aria-labelledby="cpn-plan-t">
          <h2 id="cpn-plan-t" class="cpn-h2">{{ esHoja() ? 'Antes de proponer' : 'Lo que cambiaría en Kepler' }}</h2>
          @if (!propuesta()) {
            <p class="cpn-sub">{{ esHoja() ? faltaDeLaHoja() ?? 'Teclea un markup o un precio, u oprime «Redondear precios».' : 'Captura el cambio para ver lo que se escribiría.' }}</p>
          } @else if (!planVigente()) {
            <p class="cpn-sub" role="status">Calculando…</p>
          } @else if (errorPlan(); as e) {
            <p class="cpn-error" role="alert">{{ e }}</p>
          } @else if (plan(); as p) {
            @if (enLaTabla(); as n) {
              <p class="cpn-freno" id="cpn-en-la-tabla" role="status"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> {{ n === 1 ? 'Hay un precio debajo de su mínimo. Corrígelo en la tabla.' : 'Hay ' + n + ' precios debajo de su mínimo. Corrígelos en la tabla.' }}</p>
            } @else {
            @for (m of frenos(); track m) {
              <p class="cpn-freno"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> {{ m }}</p>
            }
            }
            @if (frenaElVolumen()) {
              <button pButton type="button" class="p-button-outlined p-button-sm" id="cpn-a-volumen" (click)="cambiarTipo('price_sheet')"><span class="p-button-label">Corregir precios</span></button>
            }
            @for (m of avisos(); track m) {
              <p [class]="esHoja() ? 'cpn-aviso' : 'cpn-sub'"><i [class]="esHoja() ? 'pi pi-exclamation-triangle' : 'pi pi-info-circle'" aria-hidden="true"></i> {{ m }}</p>
            }
            @if (notaTramos(); as n) {
              <p class="cpn-sub" id="cpn-nota-tramos"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ n }}</p>
            }
            @if (publicados().length) {
              <h3 class="cpn-h2 cpn-publicado">En el catálogo y los pedidos</h3>
              <ul class="cpn-unidades" id="cpn-publicado">
                @for (t of publicados(); track t) { <li>{{ t }}</li> }
              </ul>
            }
            @if (esHoja() && lasQueCambian().length) {
              <button pButton type="button" class="p-button-text p-button-sm" id="cpn-detalle" [attr.aria-expanded]="conDetalle()" (click)="conDetalle.set(!conDetalle())">
                <i [class]="conDetalle() ? 'pi pi-chevron-up' : 'pi pi-chevron-down'" aria-hidden="true"></i><span class="p-button-label">{{ conDetalle() ? 'Ocultar detalle' : 'Ver detalle de Kepler' }}</span>
              </button>
            }
            @if (!esHoja() || (conDetalle() && lasQueCambian().length)) {
            <p class="cpn-sub">Costos sin impuestos · precios {{ impuestos() }}</p>
            <div class="dt-scope">
              <p-table [value]="lasQueCambian()" dataKey="clave" class="dt-stack surf-table surf-table--plain" size="small">
                <ng-template #header>
                  <tr><th>Casilla</th><th class="comm-num">Antes</th><th class="comm-num">Después</th><th>Sucursales</th></tr>
                </ng-template>
                <ng-template #body let-r>
                  <tr>
                    <td role="cell" data-label="Casilla">{{ r.rotulo }}</td>
                    <td role="cell" data-label="Antes" class="comm-num">{{ r.antes }}</td>
                    <td role="cell" data-label="Después" class="comm-num cpn-nuevo">{{ r.despues }}</td>
                    <td role="cell" data-label="Sucursales">{{ sucursales(r) }}</td>
                  </tr>
                </ng-template>
                <ng-template #footer>
                  <tr><td colspan="4" class="cpn-sub">{{ p.fields_total }} casillas en {{ conCasillas() }} sucursales</td></tr>
                </ng-template>
                <ng-template #emptymessage>
                  <tr><td colspan="4" class="cpn-sub">No cambia ninguna casilla.</td></tr>
                </ng-template>
              </p-table>
            </div>
            @if (historial().length) {
              <details class="cpn-historial">
                <summary>Historial de precios de Kepler ({{ historial().length }})</summary>
                <div class="dt-scope">
                  <p-table [value]="historial()" dataKey="clave" class="dt-stack surf-table surf-table--plain" size="small">
                    <ng-template #header>
                      <tr><th>Casilla</th><th class="comm-num">Antes</th><th class="comm-num">Después</th><th>Sucursales</th></tr>
                    </ng-template>
                    <ng-template #body let-r>
                      <tr>
                        <td role="cell" data-label="Casilla">{{ r.rotulo }}</td>
                        <td role="cell" data-label="Antes" class="comm-num">{{ r.antes }}</td>
                        <td role="cell" data-label="Después" class="comm-num">{{ r.despues }}</td>
                        <td role="cell" data-label="Sucursales">{{ sucursales(r) }}</td>
                      </tr>
                    </ng-template>
                  </p-table>
                </div>
              </details>
            }
            }
          }
        </section>

        <section class="cpn-paso" aria-labelledby="cpn-motivo-t">
          <h2 id="cpn-motivo-t" class="cpn-h2">Motivo y documento</h2>
          <div class="cpn-campo">
            <label for="cpn-motivo">Motivo</label>
            <input pInputText id="cpn-motivo" autocomplete="off" [maxlength]="motivoMaximo" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"
                   aria-describedby="cpn-motivo-cuenta" />
            <small class="cpn-sub" id="cpn-motivo-cuenta">{{ motivo().trim().length }} de {{ motivoMaximo }} · se guarda en el historial de precios de Kepler</small>
          </div>
          <div class="cpn-campo">
            <span class="cpn-label">{{ documento() }}{{ kind() === 'branch_cost' ? '' : ' (opcional)' }}</span>
            @if (archivoQuitado(); as q) {
              <p class="cpn-sub">{{ q }}</p>
            }
            @if (evidencia(); as ev) {
              <p class="cpn-archivo"><i class="pi pi-file" aria-hidden="true"></i> {{ ev.file_name }}
                <button pButton type="button" class="p-button-text p-button-sm" (click)="quitarEvidencia()"><span class="p-button-label">Quitar archivo</span></button>
              </p>
            } @else {
              <label class="cpn-subir">
                <input type="file" accept="application/pdf,image/*" (change)="subir($event)" [disabled]="subiendo()" />
                <span>{{ subiendo() ? 'Subiendo…' : 'Adjuntar PDF o foto (hasta 10 MB)' }}</span>
              </label>
            }
          </div>
        </section>

        <div class="cpn-pie">
          @if (porQueNoBoton(); as r) {
            <span class="cpn-sub">{{ r }}</span>
          } @else {
            <span class="cpn-sub">{{ sinSegundaFirma()
              ? 'Trae la lista del proveedor: queda aprobado al proponerlo, sin segunda firma.'
              : 'Queda por aprobar: lo decide quien aprueba los cambios de precio.' }}</span>
          }
          <button pButton type="button" [disabled]="!sePuede() || enviando()" (click)="proponer()">
            <span class="p-button-label">{{ sinSegundaFirma() ? 'Proponer y aprobar' : 'Proponer cambio' }}</span>
          </button>
        </div>
        }
      }
      </app-load-state>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .cpn-hecho { margin: var(--sp-4) 0 0; padding: var(--sp-3) 0; border-bottom: 1px solid var(--border-color); }
    .cpn-hecho p { margin: 0 0 var(--sp-1); }
    .cpn-hecho .pi-check-circle { color: var(--ok-fg); }
    .cpn-form { display: grid; gap: var(--sp-1); margin: var(--sp-4) 0; max-width: 32rem; }
    .cpn-fila { display: flex; gap: var(--sp-2); }
    .cpn-fila input { flex: 1; min-width: 0; }
    .cpn-label { font-size: var(--fs-sm); color: var(--text-muted); }
    .cpn-h2 { font-size: var(--fs-body); font-weight: 600; margin: 0 0 var(--sp-2); }
    .cpn-sub { color: var(--text-muted); font-size: var(--fs-sm); }
    .cpn-error, .cpn-freno { color: var(--bad-fg); font-size: var(--fs-sm); margin: var(--sp-1) 0; }
    .cpn-hoy { margin-bottom: var(--sp-5); }
    .cpn-unidades { margin: 0 0 var(--sp-2); padding-left: var(--sp-5); display: grid; gap: var(--sp-1); font-variant-numeric: tabular-nums; }
    .cpn-publicado { margin-top: var(--sp-3); }
    .cpn-paso { margin: var(--sp-5) 0; }
    .cpn-campos { display: grid; grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); gap: var(--sp-3); margin-top: var(--sp-3); }
    .cpn-campo { display: grid; gap: var(--sp-1); align-content: start; }
    .cpn-campo label { font-size: var(--fs-sm); color: var(--text-muted); }
    .cpn-campo--corto { max-width: 12rem; }
    .cpn-nuevo { font-weight: 600; }
    .cpn-historial { margin-top: var(--sp-3); }
    .cpn-historial summary { cursor: pointer; font-size: var(--fs-sm); color: var(--text-muted); }
    @media (pointer: coarse) { .cpn-historial summary { min-height: var(--tap-min); display: flex; align-items: center; } }
    .cpn-aviso { font-size: var(--fs-sm); margin: var(--sp-1) 0; }
    .cpn-aviso .pi { color: var(--warn-fg); }
    .cpn-redondeo { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); margin: var(--sp-3) 0; }
    .cpn-archivo { display: flex; align-items: center; gap: var(--sp-2); margin: 0; }
    .cpn-subir { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); }
    .cpn-pie { position: sticky; bottom: 0; display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: var(--sp-3);
      padding: var(--sp-3) 0 calc(var(--sp-3) + env(safe-area-inset-bottom)); background: var(--card-bg); border-top: 1px solid var(--border-color); }
  `],
})
export class ComprasCambioPrecioNuevoComponent implements OnInit, HasUnsavedChanges {
  private readonly svc = inject(CambiosPrecioService);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly skuInput = viewChild<ElementRef<HTMLInputElement>>('skuInput');

  readonly motivoMaximo = MOTIVO_MAXIMO;
  readonly pesos = pesos;
  readonly porcentaje = porcentaje;
  readonly hoyDelDescuento = hoyDelDescuento;
  readonly haceCuanto = haceCuanto;
  readonly proveedorTexto = proveedorTexto;
  readonly tipos: SegOption[] = (['supplier_cost', 'branch_cost', 'price_sheet'] as ProductPriceChangeKind[]).map((k) => ({ label: TIPO_TEXTO[k], value: k }));

  readonly sku = signal('');
  readonly buscando = signal(false);
  readonly errorEstado = signal<string | null>(null);
  readonly noExiste = signal(false);
  readonly estado = signal<ProductPriceStateDto | null>(null);

  readonly kind = signal<ProductPriceChangeKind>('supplier_cost');
  readonly proveedor = signal('');
  readonly costo = signal('');
  readonly descuentos = signal<[string, string, string]>(['', '', '']);
  /** `[CPK.1.8.5]` Cada unidad con su precio normal y sus niveles: como está hoy, y con lo tecleado. */
  readonly deHoy = signal<UnidadDeFicha[]>([]);
  readonly hojas = signal<UnidadDeFicha[]>([]);
  readonly conDetalle = signal(false);
  readonly sucursal = signal('');
  readonly motivo = signal('');
  readonly evidencia = signal<{ key: string; file_name: string } | null>(null);
  readonly subiendo = signal(false);
  /** De qué proveedor es el archivo: se fija al salir del producto donde se adjuntó (ahí todavía se puede corregir). */
  private evidenciaDe: { clave: string; nombre: string } | null = null;
  /** El archivo que se quitó por ser de otro proveedor: se dice junto al campo hasta que se adjunta otro. */
  readonly archivoQuitado = signal<string | null>(null);
  /** Los campos de los que ya se salió: el «no es un número» se dice al salir, no con la primera tecla. */
  private readonly tocados = signal<ReadonlySet<string>>(new Set());

  readonly plan = signal<ProductPriceChangePlanDto | null>(null);
  readonly planeando = signal(false);
  readonly errorPlan = signal<string | null>(null);
  readonly enviando = signal(false);
  /** El último cambio propuesto desde esta pantalla: se dice arriba, con su liga. */
  readonly hecho = signal<ProductPriceChangeActionResultDto | null>(null);
  /** La captura (en JSON) del último plan pedido: el botón sólo se habilita con el plan de lo que se ve. */
  private readonly pedida = signal('');

  /** La ficha de referencia: con un producto homogéneo, todas son iguales; para una sucursal, la suya. */
  readonly ficha = computed<ProductPriceServerStateDto | null>(() => {
    const st = this.estado();
    if (!st?.servers.length) return null;
    if (this.kind() === 'branch_cost' && this.sucursal()) return st.servers.find((s) => s.server === this.sucursal()) ?? st.servers[0];
    return st.servers[0];
  });

  readonly unidades = computed(() => {
    const f = this.ficha();
    if (!f) return [];
    return f.units.map((u, i) => ({ i, nombre: unidadTexto(u), u })).filter((x) => x.u != null && String(x.u).trim() !== '');
  });

  /** La unidad mayor de la ficha (la de más arriba con factor): en ella se captura el costo de la lista. */
  readonly unidadMayor = computed(() => {
    const f = this.ficha();
    if (!f) return '—';
    const i = Number(f.factors[2]) > 0 ? 2 : Number(f.factors[1]) > 0 ? 1 : 0;
    return unidadTexto(f.units[i]);
  });

  readonly impuestos = computed(() => {
    const f = this.ficha();
    return f ? impuestosDelPrecio(f.iva, f.ieps) : '';
  });

  readonly opcionesProveedor = computed(() => {
    const f = this.ficha();
    const nombres = this.estado()?.supplier_names ?? {};
    return (f?.supplier_rows ?? []).map((r) => ({ label: proveedorTexto(r.supplier_code, nombres), value: r.supplier_code }));
  });

  readonly opcionesSucursal = computed(() =>
    (this.estado()?.servers ?? []).map((s) => ({ label: warehouseName(s.server), value: s.server })));

  readonly renglonDeLista = computed(() => this.ficha()?.supplier_rows.find((r) => r.supplier_code === this.proveedor()) ?? null);
  readonly documento = computed(() => DOCUMENTO[this.kind()]);

  /** Lo que se sabe del producto antes de capturar nada: si no se puede proponer, se dice aquí y con su liga. */
  readonly avisosDelProducto = computed(() => {
    const st = this.estado();
    if (!st) return [];
    const out: { texto: string; liga?: { ruta: string; params: Record<string, string>; texto: string } }[] = [];
    if (!st.servers.length) out.push({ texto: 'El producto no está en Kepler.' });
    if (st.missing_servers.length) out.push({ texto: `Falta la ficha en ${st.missing_servers.map((s) => warehouseName(s)).join(', ')}.` });
    if (st.mismatched_fields.length) {
      out.push({
        texto: `La ficha no es igual en todas las sucursales: ${st.mismatched_fields.map((c) => CAMPOS_DE_FICHA[c] ?? c).join(', ')}.`,
        liga: { ruta: '/compras/catalogo/mantenimiento', params: { q: st.product_code }, texto: 'Corregir en Mantenimiento' },
      });
    }
    if (st.active_change) {
      const a = st.active_change;
      out.push({
        texto: a.status === 'approved'
          ? `Ya tiene el cambio ${a.folio} aprobado: se libera solo cuando se vea en Kepler, o si se cancela.`
          : `Ya tiene el cambio ${a.folio} por aprobar: decídelo o cancélalo antes de proponer otro.`,
        liga: { ruta: '/compras/catalogo/cambios', params: { cambio: a.id }, texto: 'Ver el cambio' },
      });
    }
    return out;
  });

  /** No se puede proponer nada para este producto: se dice arriba y no se pide capturar (lo que se sabe no se pide). */
  readonly bloqueado = computed(() => this.avisosDelProducto().length > 0);

  private readonly porProponer = computed(() => fichaPorProponer(this.hojas(), this.deHoy()));
  readonly faltaDeLaHoja = computed(() => this.porProponer().falta);
  readonly esHoja = computed(() => this.kind() === 'price_sheet');
  readonly captura = computed<CapturaDeCambio>(() => ({
    product_code: this.estado()?.product_code ?? '',
    kind: this.kind(),
    supplier_code: this.proveedor(),
    cost: this.costo(),
    discounts: this.descuentos(),
    sheet: this.porProponer().sheet,
    branch: this.sucursal(),
    reason: '',
    evidence_key: this.evidencia()?.key ?? null,
  }));
  /** Lo que se manda para pedir el plan: sin motivo, para no pedirlo otra vez con cada letra. */
  readonly propuesta = computed<ProposeProductPriceChangeDto | null>(() => armarPropuesta(this.captura()));
  private readonly firma = computed(() => { const p = this.propuesta(); return p ? JSON.stringify(p) : ''; });
  readonly planVigente = computed(() => !!this.firma() && this.firma() === this.pedida() && !this.planeando());

  /** El plan por casilla, con el motivo que se está escribiendo en el renglón del historial (no un marcador). */
  readonly renglones = computed<RenglonDelPlan[]>(() => {
    const p = this.plan();
    const f = this.ficha();
    if (p && f && p.kind === 'price_sheet') return detalleDelPlan(p.servers, f.units, this.estado()?.supplier_names ?? {}, this.motivo());
    return p && f ? agruparPlan(p.servers, f.units, this.estado()?.supplier_names ?? {}, this.motivo()) : [];
  });
  readonly lasQueCambian = computed(() => this.renglones().filter((r) => !r.historial));
  readonly historial = computed(() => this.renglones().filter((r) => r.historial));
  readonly conCasillas = computed(() => (this.plan()?.servers ?? []).filter((s) => s.fields.length).length);
  /** Por qué no se puede proponer, sin el motivo (tiene su campo) y en palabras del servidor. */
  readonly frenos = computed(() => (this.plan()?.why_not ?? []).filter((m) => m !== FALTA_EL_MOTIVO).map(mayuscula));
  readonly avisos = computed(() => avisosDelPlan(this.plan()?.servers ?? []));
  /** Los precios por volumen: conservan el markup de su tramo, y cuántos se mueven un centavo por redondeo. */
  readonly notaTramos = computed(() => (this.plan()?.kind === 'price_sheet' ? null : notaDeTramos(this.plan()?.servers ?? [])));
  /** Lo que calculó el servidor, sólo si es de lo que se ve en pantalla. */
  readonly hoja = computed(() => (this.esHoja() && this.planVigente() ? this.plan()?.sheet ?? null : null));
  /** `[CPK.1.9.4]` Cuántos precios se arreglan con su botón en la tabla. 0 = hay otro freno, y se dice completo. */
  readonly enLaTabla = computed(() => frenosEnLaTabla(this.hoja(), this.frenos().length));
  readonly apagado = computed(() => this.esHoja() && this.planVigente() && redondeoApagado(this.hojas(), this.plan()));
  /** Qué precio por volumen queda a la vista en la Suite con el cambio. */
  readonly publicados = computed(() => (this.plan()?.volume?.published ?? []).map(publicadoTexto));
  /** El cambio lo frena un precio por volumen mal puesto: se corrige en su propia opción. */
  readonly frenaElVolumen = computed(() => !this.esHoja() && this.frenos().some((m) => /precios? por volumen no sale/i.test(m)));

  /** D4: un costo del proveedor con su lista adjunta queda aprobado al proponerlo (la misma regla que el servidor). */
  readonly sinSegundaFirma = computed(() => this.kind() === 'supplier_cost' && !!this.evidencia());

  /** Hay algo tecleado en los campos del cambio (de cualquier tipo: cambiar de tipo no los borra). */
  /** `[CPK.1.9.5]` Viene de «Precios por revisar»: la ficha llega con la sugerencia puesta. Salir sin tocarla no pierde nada de nadie. */
  deLaLista = false;
  private porSugerir = false;
  private readonly sugerida = signal<UnidadDeFicha[] | null>(null);
  readonly hayCampos = computed(() =>
    (this.hojas() !== this.sugerida() && this.hojas().some((u) => tocada(u, this.deHoy().find((x) => x.unidad === u.unidad)))) || [this.costo(), ...this.descuentos()].some((v) => v.trim() !== ''));

  readonly sePuede = computed(() => {
    const p = this.plan();
    return !!p && this.planVigente() && this.frenos().length === 0 && p.fields_total > 0 && motivoValido(this.motivo())
      && (this.kind() !== 'branch_cost' || !!this.evidencia());
  });
  readonly porQueNoBoton = computed(() => {
    if (!this.propuesta()) return (this.esHoja() && this.faltaDeLaHoja()) || 'Falta capturar el cambio.';
    if (!this.planVigente()) return 'Calculando lo que cambiaría…';
    // Aunque ningún botón lo arregle: hay salida, y «no se puede proponer» sonaría a que no.
    if (this.frenos().length && this.hoja()?.unit_gap_brakes?.length === this.frenos().length) return 'Falta corregir lo marcado en la tabla.';
    if (this.frenos().length) return 'Este cambio no se puede proponer.';
    if (this.errorPlan()) return 'No se pudieron calcular los precios.';
    if ((this.plan()?.fields_total ?? 0) === 0) return this.esHoja() ? 'Los precios ya están así.' : 'No cambia ninguna casilla.';
    if (!motivoValido(this.motivo())) return 'Falta el motivo (de 3 a 80 letras).';
    if (this.kind() === 'branch_cost' && !this.evidencia()) return 'Falta la lista o el acuerdo de la sucursal.';
    return null;
  });

  constructor() {
    // El plan se pide solo, medio segundo después de la última tecla: lo calcula el servidor, no la pantalla.
    effect((onCleanup) => {
      const firma = this.firma();
      if (!firma) return;
      const t = setTimeout(() => this.pedirPlan(), 450);
      onCleanup(() => clearTimeout(t));
    });
  }

  ngOnInit(): void {
    this.porSugerir = this.deLaLista = this.route.snapshot.queryParamMap.get('sugerir') === '1';
    if (['precio', 'volumen'].includes(this.route.snapshot.queryParamMap.get('cambia') ?? '')) this.kind.set('price_sheet');
    const sku = this.route.snapshot.queryParamMap.get('sku');
    if (sku) { this.sku.set(sku); this.buscar(); }
  }

  /** Estado sucio: lo tecleado en los campos, o el motivo y el documento de un cambio que todavía no se propone. */
  hasUnsavedChanges(): boolean {
    if (this.enviando()) return false;
    return this.hayCampos() || (!this.hecho() && (this.motivo().trim() !== '' || !!this.evidencia()));
  }

  mensajeDeSalida(): string {
    return 'Tienes un cambio sin proponer. ¿Descartarlo y salir de la pantalla?';
  }

  alCerrarVentana(e: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) e.preventDefault();
  }

  /** Busca el producto; si hay campos escritos del anterior, pregunta antes de borrarlos (el motivo se queda; el documento, si es del mismo proveedor). */
  buscar(): void {
    const codigo = this.sku().trim();
    if (!codigo || this.buscando()) return;
    if (!this.hayCampos()) { this.leer(codigo); return; }
    this.confirm.confirm({
      header: '¿Buscar otro producto?',
      message: 'Se borran los valores que capturaste para este producto. El motivo se queda; el documento también, si es del mismo proveedor.',
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Sí, buscar otro',
      rejectLabel: 'Seguir con este',
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => this.leer(codigo),
    });
  }

  private leer(codigo: string): void {
    this.fijarDuenoDelArchivo();
    this.archivoQuitado.set(null);
    this.buscando.set(true);
    this.errorEstado.set(null);
    this.noExiste.set(false);
    this.estado.set(null);
    this.reiniciarCampos();
    this.svc.estado(codigo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (st) => {
        this.estado.set(st);
        const hoy = unidadesDeHoy(st.servers);
        this.deHoy.set(hoy);
        this.hojas.set(hoy);
        if (this.porSugerir) { this.porSugerir = false; this.redondear(); this.sugerida.set(this.hojas()); }
        this.buscando.set(false);
        // Lo que el sistema ya sabe no se pregunta: el proveedor de la ficha viene puesto.
        this.elegirProveedor(st.servers[0]?.supplier_code ?? '');
      },
      error: (e) => {
        this.buscando.set(false);
        if (Number((e as { status?: number })?.status) === 404) this.noExiste.set(true);
        else this.errorEstado.set(motivoHttp(e, 'leer el producto'));
      },
    });
  }

  /** Pone el proveedor y, si el archivo adjunto es de otro, lo quita y lo dice. */
  elegirProveedor(clave: string): void {
    this.proveedor.set(clave);
    const archivo = this.evidencia();
    const de = this.evidenciaDe;
    if (!archivo || !de || de.clave === clave) return;
    this.quitarEvidencia();
    this.archivoQuitado.set(`Se quitó «${archivo.file_name}»: es de ${de.nombre}. Adjunta el documento de este proveedor.`);
    // El campo queda abajo de la pantalla: sin este aviso, quien captura no se entera hasta que baja.
    this.toast.add({ severity: 'warn', summary: 'Se quitó el documento', detail: `«${archivo.file_name}» es de ${de.nombre}.` });
  }

  /** Al dejar el producto, el archivo queda ligado a su proveedor; si ya venía de un producto anterior, no cambia. */
  private fijarDuenoDelArchivo(): void {
    if (this.evidencia() && this.estado()) this.evidenciaDe ??= this.proveedorActual();
  }

  private proveedorActual(): { clave: string; nombre: string } {
    const clave = this.proveedor();
    return { clave, nombre: clave ? proveedorTexto(clave, this.estado()?.supplier_names ?? {}) : 'un producto sin proveedor' };
  }

  /** Cambiar de tipo no borra lo tecleado en el otro: volver a él lo recupera (ninguna acción pierde trabajo). */
  cambiarTipo(v: string): void {
    this.kind.set(v as ProductPriceChangeKind);
  }

  /** Sugiere en todas las unidades desde su markup de hoy; donde ya se tecleó un precio normal, manda lo tecleado. */
  redondear(): void {
    this.hojas.update((us) => us.map((u) => (u.normal ? u : { ...u, redondear: true })));
  }

  poner(s: WritableSignal<[string, string, string]>, i: number, v: string): void {
    const copia = [...s()] as [string, string, string];
    copia[i] = v ?? '';
    s.set(copia);
  }

  tocar(campo: string): void {
    if (this.tocados().has(campo)) return;
    this.tocados.set(new Set([...this.tocados(), campo]));
  }

  /** El campo ya se dejó y lo que tiene no es un número. */
  malo(campo: string, valor: string): boolean {
    return this.tocados().has(campo) && noEsNumero(valor);
  }

  sucursales(r: RenglonDelPlan): string {
    return sucursalesTexto(r.sucursales, this.conCasillas());
  }

  ligaDelHecho(h: ProductPriceChangeActionResultDto): Record<string, string> {
    return h.status === 'approved' ? { cambio: h.id, estado: 'approved' } : { cambio: h.id };
  }

  /** Pide el plan si la captura cambió desde la última vez; una respuesta vieja no pisa a la nueva. */
  pedirPlan(): void {
    const p = this.propuesta();
    const firma = this.firma();
    if (!p || firma === this.pedida()) return;
    this.pedida.set(firma);
    this.planeando.set(true);
    this.errorPlan.set(null);
    this.svc.vistaPrevia(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (plan) => { if (firma === this.pedida()) { this.plan.set(plan); this.planeando.set(false); } },
      error: (e) => { if (firma === this.pedida()) { this.plan.set(null); this.errorPlan.set(motivoDelCambio(e, 'calcular el plan')); this.planeando.set(false); } },
    });
  }

  subir(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo) return;
    if (archivo.size > PRODUCT_PRICE_EVIDENCE_MAX_BYTES) {
      this.toast.add({ severity: 'error', summary: 'No se subió el archivo', detail: 'Pasa de 10 MB. Adjunta uno más chico.' });
      return;
    }
    this.subiendo.set(true);
    const producto = this.estado();
    const de = this.proveedorActual();
    this.svc.subirEvidencia(archivo).subscribe({
      next: (r) => {
        this.quitarEvidencia();
        this.evidencia.set({ key: r.key, file_name: r.file_name });
        this.subiendo.set(false);
        if (this.estado() === producto) return;
        // Se buscó otro producto mientras subía: el archivo es del proveedor de antes.
        this.evidenciaDe = de;
        if (this.estado()) this.elegirProveedor(this.proveedor());
      },
      error: (e) => { this.subiendo.set(false); this.toast.add({ severity: 'error', summary: 'No se subió el archivo', detail: motivoDelCambio(e, 'subir el archivo') }); },
    });
  }

  quitarEvidencia(): void {
    this.evidencia.set(null);
    this.evidenciaDe = null;
    this.archivoQuitado.set(null);
  }

  /**
   * Propone (o propone y aprueba, D4). La pantalla se queda: el resultado va arriba con su liga, el producto se limpia y
   * el motivo y el documento siguen puestos, porque una lista del proveedor trae varios productos (del mismo proveedor).
   */
  proponer(): void {
    const p = this.propuesta();
    if (!p || !this.sePuede() || this.enviando()) return;
    this.enviando.set(true); // síncrono en el primer clic: el doble clic no repite (y el servidor devuelve el mismo)
    // Se propone lo que se vio: la huella de la vista previa dice si Kepler o la regla cambiaron desde entonces.
    const huella = p.kind === 'price_sheet' ? { fingerprint: this.plan()?.fingerprint ?? '' } : {};
    this.svc.proponer({ ...p, ...huella, reason: this.motivo().trim() }).subscribe({
      next: (r) => {
        this.enviando.set(false);
        this.hecho.set(r);
        this.fijarDuenoDelArchivo();
        this.toast.add({ severity: 'success', summary: `${r.folio}: ${r.status === 'approved' ? 'aprobado' : 'propuesto'}`, detail: r.message });
        this.estado.set(null);
        this.sku.set('');
        this.reiniciarCampos();
        queueMicrotask(() => this.skuInput()?.nativeElement.focus());
      },
      error: (e) => {
        this.enviando.set(false);
        if ((e as { error?: { code?: string } })?.error?.code === 'VISTA_PREVIA_VIEJA') this.releer(p.product_code);
        this.toast.add({ severity: 'error', summary: 'No se propuso el cambio', detail: motivoDelCambio(e, 'proponer cambios de precio') });
      },
    });
  }

  /** Los precios cambiaron: se lee otra vez el producto y se piden de nuevo; lo tecleado se queda. Si no se puede leer, al menos se recalcula. */
  private releer(codigo: string): void {
    this.pedida.set('');
    this.svc.estado(codigo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (st) => {
        if (this.estado()?.product_code !== codigo) return; // ya se buscó otro
        const hoy = unidadesDeHoy(st.servers);
        this.hojas.set(ponerAlDia(this.hojas(), this.deHoy(), hoy));
        this.deHoy.set(hoy);
        this.estado.set(st);
        this.pedirPlan();
      },
      error: () => this.pedirPlan(),
    });
  }

  private reiniciarCampos(): void {
    this.costo.set('');
    this.descuentos.set(['', '', '']);
    this.deHoy.set([]);
    this.hojas.set([]);
    this.conDetalle.set(false);
    this.sucursal.set('');
    this.tocados.set(new Set());
    this.plan.set(null);
    this.errorPlan.set(null);
    this.pedida.set('');
  }
}
