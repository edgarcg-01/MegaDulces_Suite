import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { SelectModule } from 'primeng/select';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import type {
  DesgloseDeOperacion, DetalleDeSolicitud, EstadoDelPago, PagoDePersona, PagosDeLaCatorcena, RenglonDeSolicitud, ReporteDePagos, RolDelReparto,
  SinCentro, SolicitudDePersona,
} from '@megadulces/contracts';
// Por subruta, no por el barrel: ver tsconfig.base.json (bundle inicial).
import {
  corteVecino, esFecha, ESTADO_DEL_PAGO_LABEL, PROVEEDOR_DE_LA_SOLICITUD, ROL_LABEL, SIN_CENTRO_LABEL, solicitudesDelReporte,
} from '@megadulces/contracts/http/cierre-viaje';
import { coincideBusqueda } from '@megadulces/ui-web';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { motivoHttp, type ErrorHttpLike } from '../../almacen/shared/http-motivo';
import { LogisticaService } from '../logistica.service';
import { descargarCsvSolicitudes, descargarPdfSolicitudes } from '../pagos-viaje-documentos';
import { DesgloseOperacionComponent } from '../components/desglose-operacion.component';

type OrdenPersonas = 'total' | 'nombre' | 'operaciones' | 'comision' | 'viatico' | 'carga';
const ORDENES_PERSONAS: ReadonlyArray<{ value: OrdenPersonas; label: string }> = [
  { value: 'total', label: 'Orden: mayor total' },
  { value: 'nombre', label: 'Orden: por nombre' },
  { value: 'operaciones', label: 'Orden: más operaciones' },
  { value: 'comision', label: 'Orden: mayor comisión' },
  { value: 'viatico', label: 'Orden: mayor viático' },
  { value: 'carga', label: 'Orden: mayor carga' },
];

/**
 * `[CML.UN-TOTAL]` Lo que le toca a la persona en la catorcena, en UN solo total: lo que se pide hoy más lo que
 * espera que se cierre el viaje, la maniobra sin registrar y lo retenido (David, 2026-12-30: los cuatro renglones
 * confundían). Sólo se muestra: la solicitud (PDF y Excel) y el vale siguen pidiendo `total`, lo cerrado.
 */
export function aPagarDe(s: Pick<SolicitudDePersona, 'total' | 'por_cerrar' | 'maniobra_por_registrar' | 'retenido'>): number {
  const c = (n: number | undefined): number => Math.round((n ?? 0) * 100);
  return (c(s.total) + c(s.por_cerrar) + c(s.maniobra_por_registrar) + c(s.retenido)) / 100;
}

/**
 * `[CML.UN-TOTAL]` Un solo aviso, sin cifra, cuando parte del total todavía no se pide. Dice el paso que falta para
 * no afirmar lo que no es: un viaje retenido ya se cerró (no cuadró y espera liberarse) y la maniobra espera quién cargó.
 */
export function avisoDelTotal(s: Pick<SolicitudDePersona, 'por_cerrar' | 'maniobra_por_registrar' | 'retenido'>): string | null {
  if ((s.por_cerrar ?? 0) > 0) return 'Tiene viajes por cerrar: se le pagan al cerrarlos.';
  if ((s.maniobra_por_registrar ?? 0) > 0) return 'Falta registrar quién cargó: se le paga al registrarlo.';
  if ((s.retenido ?? 0) > 0) return 'Tiene viajes que no cuadraron: se le pagan al liberarlos.';
  return null;
}

/** `[EMB.52]` El orden elegido; a igualdad, por nombre. `[CML.UN-TOTAL]` «Mayor total» es el total de la columna. */
export function ordenarPersonas(xs: SolicitudDePersona[], orden: OrdenPersonas): SolicitudDePersona[] {
  const cmp: Record<OrdenPersonas, (a: SolicitudDePersona, b: SolicitudDePersona) => number> = {
    total: (a, b) => aPagarDe(b) - aPagarDe(a),
    nombre: () => 0,
    operaciones: (a, b) => b.operaciones - a.operaciones,
    comision: (a, b) => b.por_concepto.comision - a.por_concepto.comision,
    viatico: (a, b) => b.por_concepto.viatico - a.por_concepto.viatico,
    carga: (a, b) => b.por_concepto.carga - a.por_concepto.carga,
  };
  return [...xs].sort((a, b) => cmp[orden](a, b) || a.persona.localeCompare(b.persona, 'es'));
}

/** Por qué no se leyó el estado del pago. Sin respuesta y 403 van aparte: ahí `motivoHttp` habla de la bodega. */
function motivoDelPago(e: ErrorHttpLike | null | undefined): string {
  if (!e?.status) return 'No se pudo leer el estado del pago: no hubo respuesta del servidor.';
  if (e.status === 403) return 'Tu usuario no tiene permiso para leer el estado del pago.';
  return motivoHttp(e, 'leer el estado del pago');
}

/**
 * `[EMB.47]` — **Por persona: la solicitud de gasto de cada quien en la catorcena.**
 *
 * La pregunta que contesta: ¿cuánto pide cada persona y con qué renglones lo captura en Kepler?
 * Sale de las mismas operaciones que «Operaciones» (`solicitudesDelReporte`, una sola regla): cada
 * renglón es concepto × destino, sumado en la catorcena, que es como se captura el X-A-15. El PDF
 * lleva una hoja por persona para firmar; el Excel, los renglones para trabajarlos.
 *
 * Es la MISMA pantalla en Logística › Pagos de viaje y en Finanzas › Gastos › Comisiones de
 * logística (allá con su título). Aquí no se escribe nada: la captura está en «Operaciones».
 *
 * Jerarquía: primario = el total a pedir y cuántas operaciones quedan sin repartir; secundario = la
 * fila por persona; terciario = sus renglones y de dónde sale cada peso, en el panel.
 */
@Component({
  selector: 'app-logistica-pagos-personas',
  standalone: true,
  imports: [
    CurrencyPipe, FormsModule, RouterLink, TableModule, ButtonModule, TagModule, SelectModule, LoadStateComponent, MetricStripComponent,
    FreshnessPillComponent, SidePeekComponent, SucursalPipe, DesgloseOperacionComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page pp">
      @if (titulo) {
        <header class="surf-page-head">
          <div class="surf-page-head-text">
            <h1>{{ titulo }}</h1>
            <p class="surf-page-sub">Lo que pide cada persona de Logística en la catorcena, con los renglones tal como se capturan en Kepler.</p>
          </div>
        </header>
      }
      <div class="pp-cabeza">
        <div class="pp-corte" role="group" aria-label="Catorcena">
          <button pButton type="button" [text]="true" size="small" (click)="mover(-1)"
                  [disabled]="!data()" aria-label="Catorcena anterior"><span class="p-button-icon pi pi-chevron-left" aria-hidden="true"></span></button>
          <span class="pp-corte-txt">
            @if (data(); as d) { Catorcena {{ fechaCorta(d.corte.desde) }} a {{ fechaCorta(d.corte.hasta) }} · se paga el {{ fechaCorta(d.corte.pago) }} }
            @else { Catorcena }
          </span>
          <button pButton type="button" [text]="true" size="small" (click)="mover(1)"
                  [disabled]="!data()" aria-label="Catorcena siguiente"><span class="p-button-icon pi pi-chevron-right" aria-hidden="true"></span></button>
        </div>
        <div class="pp-acciones">
          @if (data(); as d) { <app-freshness-pill measures="fetch" [since]="d.leido_at" label="operaciones de Kepler" /> }
          <button pButton type="button" size="small" [outlined]="true" [disabled]="!solicitudes().length || generando()"
                  (click)="pdf(solicitudes())"><span class="p-button-icon p-button-icon-left pi pi-file-pdf" aria-hidden="true"></span><span class="p-button-label">PDF de todos</span></button>
          <button pButton type="button" size="small" [outlined]="true" [disabled]="!solicitudes().length"
                  (click)="excel(solicitudes())"><span class="p-button-icon p-button-icon-left pi pi-file-excel" aria-hidden="true"></span><span class="p-button-label">Excel</span></button>
        </div>
      </div>

      @if (data(); as d) {
        <p class="pp-titular">{{ titular() }}</p>
        @if (pendientes(); as p) {
          @if (p.operaciones) {
            <p class="pp-aviso">
              {{ p.operaciones }} operaci{{ p.operaciones === 1 ? 'ón' : 'ones' }} todavía sin quién fue: lo suyo no aparece aquí hasta capturarlo.
              @if (!titulo) { <a routerLink="/logistica/pagos/viajes">Ir a Operaciones</a> }
            </p>
          }
        }
        <app-metric-strip [items]="kpis()" mode="strip" density="compact" ariaLabel="Solicitudes de la catorcena" />
        <!-- [CML.P] El pago: por pagar → en vale → pagado. «Pagado» lo dice Kepler, no un clic. -->
        @if (pagos(); as pg) {
          <p class="pp-pago-linea">{{ lineaDelPago() }}</p>
          @if (!pg.kepler_medido) { <p class="pp-aviso">No se pudo leer Kepler: nadie se marca pagado porque no se midió, no porque no se pagó.</p> }
          @if (pg.pagados_sin_calculo.length) {
            <p class="pp-aviso">Kepler pagó {{ pg.pagados_sin_calculo.length }} comisi{{ pg.pagados_sin_calculo.length === 1 ? 'ón' : 'ones' }} a nombres que la Suite no calculó:
              @for (k of pg.pagados_sin_calculo; track k.folio) { {{ k.beneficiario }} ({{ k.folio }}, {{ k.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}){{ $last ? '.' : ',' }} }</p>
          }
        } @else if (errorPagos()) {
          <p class="pp-aviso">{{ errorPagos() }}</p>
        }
      }

      <app-load-state [loading]="cargando() && !data()" [error]="error()" [isEmpty]="!!data() && !solicitudes().length"
                      emptyIcon="pi-users" emptyTitle="Nadie tiene nada que pedir en esta catorcena"
                      emptyHint="Las solicitudes salen de las operaciones con chofer, ayudantes o cargadores capturados."
                      (retry)="cargar()">
        <section class="pp-barra" aria-label="Filtros">
          <!-- [EMB.52] Filtro por papel y orden (también ordena la vista de tarjetas). -->
          <p-select [options]="papeles" optionLabel="label" optionValue="value" [ngModel]="papel()"
                    (ngModelChange)="papel.set($event)" [showClear]="true" placeholder="Cualquier papel"
                    ariaLabel="Papel" appendTo="body" class="pp-sel" />
          <p-select [options]="ordenes" optionLabel="label" optionValue="value" [ngModel]="orden()"
                    (ngModelChange)="orden.set($event ?? 'total')" ariaLabel="Ordenar por" appendTo="body" class="pp-sel" />
          <label class="pp-buscar">
            <span class="sr-only">Buscar persona</span>
            <input type="search" [value]="busqueda()" (input)="busqueda.set($any($event.target).value)"
                   placeholder="Nombre de la persona" autocomplete="off" spellcheck="false" />
          </label>
          <span class="pp-cuenta">{{ filtradas().length }} de {{ solicitudes().length }} personas</span>
        </section>

        <div class="dt-scope">
          <p-table [value]="filtradas()" dataKey="persona_id" selectionMode="single" [selection]="seleccion()"
                   (onRowSelect)="alSeleccionar($event.data)" size="small"
                   class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first dt-stack" [tableStyle]="{ 'min-width': '44rem' }">
            <ng-template #header>
              <tr>
                <th scope="col">Persona</th>
                <th scope="col" class="comm-num">Operaciones</th>
                <th scope="col" class="comm-num">Comisión</th>
                <th scope="col" class="comm-num">Viático</th>
                <th scope="col" class="comm-num">Carga</th>
                <th scope="col" class="comm-num">Descarga</th>
                <th scope="col" class="comm-num">A pagar</th>
                <th scope="col">Pago</th>
              </tr>
            </ng-template>
            <ng-template #body let-s>
              <tr [pSelectableRow]="s" [attr.aria-label]="'Abrir la solicitud de ' + s.persona">
                <td data-label="Persona">{{ s.persona }}<span class="pp-sub">{{ roles(s.roles) }}</span></td>
                <td data-label="Operaciones" class="comm-num">{{ s.operaciones }}</td>
                <td data-label="Comisión" class="comm-num">{{ s.por_concepto.comision | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                <td data-label="Viático" class="comm-num">{{ s.por_concepto.viatico | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                <td data-label="Carga" class="comm-num">{{ s.por_concepto.carga | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                <td data-label="Descarga" class="comm-num">{{ (s.por_concepto.descarga ?? 0) | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                <!-- [CML.UN-TOTAL] Un solo total por persona y un solo aviso. Lo pendiente sigue arriba, en sus cifras, y al abrirla. -->
                <td data-label="A pagar" class="comm-num pp-fuerte">
                  {{ aPagar(s) | currency:'MXN':'symbol-narrow':'1.2-2' }}
                  @if (aviso(s); as a) { <span class="pp-sub">{{ a }}</span> }
                </td>
                <td data-label="Pago">
                  @if (pagoDe(s.persona_id); as p) {
                    <p-tag [value]="estadoLabel(p.estado)" [severity]="estadoSeveridad(p.estado)" />
                    <span class="pp-sub">{{ detalleDelPago(p) }}</span>
                  } @else if (pagos()) { <span class="pp-sub">—</span> }
                  @else { <span class="pp-sub">{{ errorPagos() ? 'no medido' : 'leyendo…' }}</span> }
                </td>
              </tr>
            </ng-template>
            <ng-template #footer>
              <tr>
                <!-- [CML.UN-TOTAL] Una celda por columna: el total cae bajo «A pagar» y suma lo mismo que la columna. -->
                <td>Total</td><td></td><td></td><td></td><td></td><td></td>
                <td class="comm-num pp-fuerte">{{ totalAPagar() | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                <td></td>
              </tr>
            </ng-template>
            <ng-template #emptymessage>
              <tr><td colspan="7" class="pp-vacio">Nadie con ese nombre.</td></tr>
            </ng-template>
          </p-table>
        </div>
      </app-load-state>

      <app-side-peek [open]="!!sel()" (openChange)="!$event && cerrar()" [width]="704"
                     [title]="sel()?.persona ?? ''" [subtitle]="sel() ? roles(sel()!.roles) : null">
        @if (sel(); as s) {
          <div class="pp-peek">
            @if (opAbierta(); as op) {
              <!-- [EMB.51] Una guía de la solicitud, abierta aquí mismo: qué le toca de ella y su movimiento. -->
              <button pButton type="button" [text]="true" size="small" class="pp-volver" (click)="cerrarOperacion()"><span class="p-button-icon p-button-icon-left pi pi-arrow-left" aria-hidden="true"></span><span class="p-button-label">Volver a la solicitud</span></button>
              <h3>Guía {{ op.guia }} · {{ op.sucursal | sucursal }} · {{ fechaCorta(op.fecha) }}</h3>
              <ul class="pp-lineas">
                @for (l of lineasDeOperacion(); track $index) {
                  <li>
                    <span><strong>{{ l.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</strong> · {{ rol(l.rol) }} · {{ l.codigo }}</span>
                    <span class="pp-sub">{{ l.calculo }}</span>
                  </li>
                }
              </ul>
              @if (!titulo && data(); as d) {
                <a class="pp-link" [routerLink]="['/logistica/pagos/viajes']"
                   [queryParams]="{ op: op.sucursal + '|' + op.guia, desde: d.corte.desde, hasta: d.corte.hasta }">Abrir en Operaciones (para capturar quién fue)</a>
              }
              <h3>Movimiento</h3>
              <app-load-state [loading]="cargandoOp()" [error]="errorOp()" [isEmpty]="!!desgloseOp() && !desgloseOp()!.documentos.length"
                              emptyIcon="pi-file" emptyTitle="Kepler no trae documentos de esta guía" [skeletonRows]="3" (retry)="verOperacion(op)">
                <app-desglose-operacion [desglose]="desgloseOp()" />
              </app-load-state>
            } @else {
              <div class="pp-peek-head">
                <div>
                  <span class="pp-sub">Total a pedir</span>
                  <span class="pp-total">{{ s.total | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                  @if (s.por_cerrar) { <span class="pp-sub">Además {{ s.por_cerrar | currency:'MXN':'symbol-narrow':'1.2-2' }} de viajes sin cerrar: se pide cuando se cierren.</span> }
                  @if (s.maniobra_por_registrar) { <span class="pp-sub">Además {{ s.maniobra_por_registrar | currency:'MXN':'symbol-narrow':'1.2-2' }} de maniobra, su mitad con un ayudante: se pide cuando se registre quién cargó.</span> }
                  @if (s.retenido) { <span class="pp-sub">Y {{ s.retenido | currency:'MXN':'symbol-narrow':'1.2-2' }} retenido de viajes que no cuadraron: se pide cuando cuadren o Logística los libere.</span> }
                </div>
                <div class="pp-acciones">
                  <button pButton type="button" size="small" [disabled]="generando()" (click)="pdf([s])"><span class="p-button-icon p-button-icon-left pi pi-file-pdf" aria-hidden="true"></span><span class="p-button-label">PDF de la solicitud</span></button>
                  <button pButton type="button" size="small" [outlined]="true" (click)="excel([s])"><span class="p-button-icon p-button-icon-left pi pi-file-excel" aria-hidden="true"></span><span class="p-button-label">Excel</span></button>
                </div>
              </div>

              <!-- [CML.P] El pago de esta persona en la catorcena. -->
              <section class="pp-pago" aria-label="Pago de la catorcena">
                <h3>Pago de la catorcena</h3>
                @if (pagoDe(s.persona_id); as p) {
                  <p class="pp-pago-estado"><p-tag [value]="estadoLabel(p.estado)" [severity]="estadoSeveridad(p.estado)" /> {{ detalleDelPago(p) }}</p>
                  @for (v of p.vales; track v.id) {
                    <p class="pp-sub">Vale de Gastos {{ valeEstado(v.status) }} · {{ v.importe | currency:'MXN':'symbol-narrow':'1.2-2' }} · {{ v.folio_solicitud ? 'X-A-15 ' + v.folio_solicitud : 'sin casar con Kepler' }}</p>
                  }
                  @for (k of p.pagos_kepler; track k.folio) {
                    <p class="pp-sub">Kepler pagó {{ k.importe | currency:'MXN':'symbol-narrow':'1.2-2' }} el {{ fechaCorta(k.fecha) }} (X-A-10 {{ k.folio }}, sucursal {{ k.sucursal }})</p>
                  }
                } @else {
                  <p class="pp-sub">{{ errorPagos() ? 'No se pudo leer el estado del pago.' : 'Leyendo el estado del pago…' }}</p>
                }
              </section>

              <h3>Solicitud de gasto para capturar en Kepler (X-A-15)</h3>
              <!-- [EMB.53] Los datos de la cabecera, tal como los lleva la solicitud real de Logística. -->
              <dl class="pp-x15">
                <div><dt>Proveedor</dt><dd><span class="pp-codigo">{{ proveedor.codigo }}</span> · {{ proveedor.nombre }}</dd></div>
                <div><dt>Beneficiario</dt><dd>{{ s.persona }}</dd></div>
                <div><dt>Área · moneda</dt><dd>{{ proveedor.area }} · {{ proveedor.moneda }}</dd></div>
              </dl>
              <p class="pp-sub">Un renglón por concepto y centro de costo. Haz clic en uno para ver de qué operaciones sale.</p>
              <div class="dt-scope">
                <p-table [value]="renglonesDeSel()" dataKey="clave" selectionMode="single" [selection]="renglonSel()"
                         (onRowSelect)="alFiltrar($event.data)" (onRowUnselect)="filtro.set(null)"
                         size="small" class="surf-table surf-table--plain dt-stack">
                  <ng-template #header>
                    <tr><th scope="col">Concepto</th><th scope="col">Cuenta</th><th scope="col">Centro de costo</th><th scope="col" class="comm-num">Operaciones</th><th scope="col" class="comm-num">Importe</th></tr>
                  </ng-template>
                  <ng-template #body let-r>
                    <tr [pSelectableRow]="r" [attr.aria-label]="'Ver las operaciones de ' + r.codigo + ' a ' + r.destino">
                      <td data-label="Concepto"><span class="pp-codigo">{{ r.codigo }}</span><span class="pp-sub">{{ r.nombre_concepto }}</span></td>
                      <td data-label="Cuenta"><span class="pp-codigo">{{ r.cuenta || '—' }}</span></td>
                      <td data-label="Centro de costo">
                        @if (r.centro; as c) { <span class="pp-codigo">{{ c.codigo }}</span><span class="pp-sub">{{ c.nombre }}</span> }
                        @else { <span class="pp-aviso-texto">{{ sinCentro(r.sin_centro) }}</span><span class="pp-sub">{{ r.destino }}</span> }
                      </td>
                      <td data-label="Operaciones" class="comm-num">{{ r.operaciones }}</td>
                      <td data-label="Importe" class="comm-num">{{ r.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>

              <h3>De dónde sale</h3>
              @if (renglonSel(); as r) {
                <p class="pp-filtro">Sólo {{ r.codigo }} · {{ r.destino }} ({{ detalleVisible().length }} de {{ s.detalle.length }})
                  <button pButton type="button" [text]="true" size="small" (click)="filtro.set(null)"><span class="p-button-label">Ver todas</span></button></p>
              }
              <div class="dt-scope">
                <p-table [value]="detalleVisible()" size="small" class="surf-table surf-table--plain dt-stack">
                  <ng-template #header>
                    <tr><th scope="col">Fecha</th><th scope="col">Guía</th><th scope="col">Destino</th><th scope="col">Cómo se calcula</th><th scope="col" class="comm-num">Importe</th></tr>
                  </ng-template>
                  <ng-template #body let-d>
                    <tr>
                      <td data-label="Fecha">{{ fechaCorta(d.fecha) }}</td>
                      <td data-label="Guía">
                        <button type="button" class="pp-guia" (click)="verOperacion(d)" [attr.aria-label]="'Ver el movimiento de la guía ' + d.guia">{{ d.guia }}</button>
                        <span class="pp-sub">{{ d.sucursal | sucursal }}</span>
                      </td>
                      <td data-label="Destino">{{ d.destino }}</td>
                      <td data-label="Cómo se calcula">{{ rol(d.rol) }} · {{ d.codigo }}@if (d.fuente === 'kepler') { · {{ d.concepto === 'carga' ? 'por registrar' : 'por cerrar' }} (no se pide todavía) }@if (d.fuente === 'retenido') { · retenido: no cuadró (no se pide todavía) }<span class="pp-sub">{{ d.calculo }}</span></td>
                      <td data-label="Importe" class="comm-num">{{ d.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
            }
          </div>
        }
      </app-side-peek>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .pp { display: flex; flex-direction: column; gap: var(--sp-3); padding-top: var(--sp-4); }
    .pp-cabeza { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--sp-2); }
    .pp-corte { display: flex; align-items: center; gap: var(--sp-1); }
    .pp-corte-txt { font-weight: var(--fw-medium); font-variant-numeric: tabular-nums; }
    .pp-acciones { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
    .pp-titular { margin: 0; font-size: var(--fs-lg); font-weight: var(--fw-bold); color: var(--fg-1); }
    .pp-aviso { margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); font-size: var(--fs-sm); background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .pp-barra { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); margin-bottom: var(--sp-2); }
    .pp-sel { min-width: 12rem; }
    .pp-x15 { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: var(--sp-1) var(--sp-3); margin: 0; }
    .pp-x15 dt { font-size: var(--fs-xs); color: var(--text-muted); }
    .pp-x15 dd { margin: 0; font-size: var(--fs-sm); }
    .pp-aviso-texto { display: block; font-size: var(--fs-xs); color: var(--warn-soft-fg); }
    .pp-buscar input { min-width: 16rem; padding: var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md); background: transparent; color: inherit; font: inherit; }
    .pp-buscar input:focus-visible { outline: 2px solid var(--action); outline-offset: 1px; }
    .pp-cuenta { margin-left: auto; font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .pp-sub { display: block; font-size: var(--fs-xs); color: var(--text-muted); }
    .pp-codigo { font-family: var(--font-mono); font-weight: var(--fw-medium); }
    .pp-fuerte { font-weight: var(--fw-bold); }
    .pp-vacio { padding: var(--sp-4); color: var(--text-muted); }
    .pp-peek { display: flex; flex-direction: column; gap: var(--sp-2); }
    .pp-peek-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--sp-3); }
    .pp-total { display: block; font-size: var(--fs-h2); font-weight: var(--fw-bold); font-variant-numeric: tabular-nums; }
    .pp-peek h3 { margin: var(--sp-3) 0 var(--sp-1); font-size: var(--fs-sm); font-weight: var(--fw-bold); }
    .pp-volver { align-self: flex-start; }
    .pp-lineas { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .pp-link { font-size: var(--fs-sm); }
    .pp-filtro { margin: 0; font-size: var(--fs-sm); display: flex; align-items: center; gap: var(--sp-2); }
    .pp-guia { padding: 0; border: 0; background: none; color: var(--action); font: inherit; font-family: var(--font-mono); font-weight: var(--fw-medium); text-decoration: underline; cursor: pointer; }
    .pp-guia:focus-visible { outline: 2px solid var(--action); outline-offset: 1px; }
    .pp-pago-linea { margin: 0; font-size: var(--fs-sm); color: var(--fg-2); font-variant-numeric: tabular-nums; }
    .pp-pago { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .pp-pago-estado { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    @container (max-width: 40rem) { .pp-cuenta { margin-left: 0; } }
  `],
})
export class LogisticaPagosPersonasComponent {
  private readonly api = inject(LogisticaService);
  /** Dentro de Logística › Pagos de viaje el título lo pone el shell; desde Finanzas, la ruta. */
  private readonly ruta = inject(ActivatedRoute);
  readonly titulo: string | null = this.ruta.snapshot.data?.['titulo'] ?? null;
  /** `[EMB.51]` `?persona=ID`: llegar desde «Operaciones» con su solicitud ya abierta. */
  private ligaPersona: string | null = this.ruta.snapshot.queryParamMap.get('persona');

  readonly data = signal<ReporteDePagos | null>(null);
  // [CML.P] El pago de la catorcena: se lee aparte del reporte (si falla, el reporte sigue).
  readonly pagos = signal<PagosDeLaCatorcena | null>(null);
  readonly errorPagos = signal<string | null>(null);
  private readonly pagosPorPersona = computed(() => new Map((this.pagos()?.personas ?? []).map((p) => [p.persona_id, p])));
  readonly lineaDelPago = computed(() => {
    const ps = (this.pagos()?.personas ?? []).filter((p) => p.estado !== 'sin_monto');
    if (!ps.length) return 'Pago: nadie tiene nada que cobrar todavía.';
    const n = (e: EstadoDelPago) => ps.filter((p) => p.estado === e).length;
    const falta = ps.reduce((t, p) => t + (p.estado === 'pagado' ? 0 : p.falta_en_vale), 0);
    return `Pago: ${n('pagado')} pagad${n('pagado') === 1 ? 'a' : 'as'} en Kepler · ${n('en_vale')} en vale · ${n('por_pagar')} por pagar (${this.dinero(falta)} sin vale).`;
  });
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly busqueda = signal('');
  private readonly selId = signal<string | null>(null);
  readonly generando = signal(false);

  // `[EMB.51]` Todo se abre: un renglón filtra sus operaciones; una guía muestra su movimiento.
  /** El renglón de Kepler elegido (`codigo|destino`): filtra «De dónde sale». */
  readonly filtro = signal<string | null>(null);
  /** La guía abierta dentro del panel, con lo que le toca a la persona de ella. */
  readonly opAbierta = signal<DetalleDeSolicitud | null>(null);
  readonly desgloseOp = signal<DesgloseDeOperacion | null>(null);
  readonly cargandoOp = signal(false);
  readonly errorOp = signal<string | null>(null);

  /** Una sola regla con «Operaciones»: las solicitudes salen de los renglones de las operaciones. */
  readonly solicitudes = computed<SolicitudDePersona[]>(() => solicitudesDelReporte(this.data()?.operaciones ?? []));
  /** `[EMB.53]` El proveedor y el área con que Logística pide en Kepler (medido en sus X-A-15). */
  readonly proveedor = PROVEEDOR_DE_LA_SOLICITUD;

  // `[EMB.52]` Filtro por papel y orden.
  readonly papel = signal<RolDelReparto | null>(null);
  readonly orden = signal<OrdenPersonas>('total');
  readonly papeles = (['chofer', 'ayudante', 'cargador'] as const).map((value) => ({ value, label: ROL_LABEL[value] }));
  readonly ordenes = [...ORDENES_PERSONAS];   // copia: p-select pide un arreglo mutable

  readonly filtradas = computed(() => {
    const q = this.busqueda();
    const papel = this.papel();
    const lista = this.solicitudes().filter((s) => coincideBusqueda(q, s.persona) && (!papel || s.roles.includes(papel)));
    return ordenarPersonas(lista, this.orden());
  });
  readonly sel = computed(() => this.solicitudes().find((s) => s.persona_id === this.selId()) ?? null);
  readonly seleccion = computed(() => this.sel());
  readonly renglonesDeSel = computed<Array<RenglonDeSolicitud & { clave: string }>>(() =>
    (this.sel()?.renglones ?? []).map((r) => ({ ...r, clave: `${r.codigo}|${r.destino}` })));
  readonly renglonSel = computed(() => this.renglonesDeSel().find((r) => r.clave === this.filtro()) ?? null);
  readonly detalleVisible = computed(() => {
    const r = this.renglonSel();
    const d = this.sel()?.detalle ?? [];
    return r ? d.filter((x) => x.codigo === r.codigo && x.destino === r.destino) : d;
  });
  /** Lo que la persona abierta tiene de la guía abierta (puede ser comisión Y viático). */
  readonly lineasDeOperacion = computed(() => {
    const op = this.opAbierta();
    return op ? (this.sel()?.detalle ?? []).filter((x) => x.sucursal === op.sucursal && x.guia === op.guia) : [];
  });
  readonly total = computed(() => Math.round(this.solicitudes().reduce((a, s) => a + s.total, 0) * 100) / 100);
  /** `[CML.UN-TOTAL]` La suma de la columna «A pagar» (lo que se pide hoy y lo que falta). `total` no cambia: es lo que se pide. */
  readonly totalAPagar = computed(() => this.solicitudes().reduce((a, s) => a + Math.round(aPagarDe(s) * 100), 0) / 100);
  /** `[CML.UN-TOTAL]` Para la plantilla. */
  readonly aPagar = aPagarDe;
  readonly aviso = avisoDelTotal;
  /** `[CML.K]` Lo de viajes sin cerrar: se dice, no se pide. */
  readonly porCerrar = computed(() => Math.round(this.solicitudes().reduce((a, s) => a + (s.por_cerrar ?? 0), 0) * 100) / 100);
  /** `[CML.3]` Lo de viajes cerrados que no cuadraron: se ve, no se pide. */
  readonly retenido = computed(() => Math.round(this.solicitudes().reduce((a, s) => a + (s.retenido ?? 0), 0) * 100) / 100);

  /** `[CML.C]` La mitad de la maniobra de los choferes donde nadie ha registrado quién cargó. */
  readonly maniobraPorRegistrar = computed(() => Math.round(this.solicitudes().reduce((a, s) => a + (s.maniobra_por_registrar ?? 0), 0) * 100) / 100);

  /** Lo que todavía no se puede pedir porque nadie dijo quién fue (se declara, no se esconde). */
  readonly pendientes = computed(() => {
    const os = this.data()?.operaciones ?? [];
    return { operaciones: os.filter((o) => o.faltan.length > 0).length };
  });

  readonly titular = computed(() => {
    const n = this.solicitudes().length;
    if (!n) return 'Todavía nadie tiene nada que pedir en esta catorcena.';
    const pc = this.porCerrar() ? ` Faltan ${this.dinero(this.porCerrar())} de viajes sin cerrar.` : '';
    const rt = this.retenido() ? ` Hay ${this.dinero(this.retenido())} retenidos porque no cuadraron.` : '';
    return `${n} persona${n === 1 ? '' : 's'} pide${n === 1 ? '' : 'n'} ${this.dinero(this.total())} en total esta catorcena.${pc}${rt}`;
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    const ss = this.solicitudes();
    const por = (k: 'comision' | 'viatico' | 'carga' | 'descarga') => Math.round(ss.reduce((a, s) => a + (s.por_concepto[k] ?? 0), 0) * 100) / 100;
    return [
      { label: 'Total a pedir', value: this.total(), format: 'currency2', tone: 'brand', sub: `${ss.length} personas` },
      { label: 'Comisión', value: por('comision'), format: 'currency2' },
      { label: 'Viático', value: por('viatico'), format: 'currency2' },
      { label: 'Carga', value: por('carga'), format: 'currency2' },
      { label: 'Descarga', value: por('descarga'), format: 'currency2', sub: 'chofer y ayudantes' },
      { label: 'Por cerrar', value: this.porCerrar(), format: 'currency2', tone: this.porCerrar() ? 'warn' : 'muted', sub: 'no se pide hasta cerrar el viaje' },
      { label: 'Maniobra por registrar', value: this.maniobraPorRegistrar(), format: 'currency2', tone: this.maniobraPorRegistrar() ? 'warn' : 'muted', sub: 'falta quién cargó' },
      { label: 'Retenido', value: this.retenido(), format: 'currency2', tone: this.retenido() ? 'warn' : 'muted', sub: 'no cuadró: se pide al liberarlo' },
      { label: 'Operaciones sin repartir', value: this.pendientes().operaciones, format: 'number', tone: this.pendientes().operaciones ? 'warn' : 'muted', sub: 'falta quién fue' },
    ];
  });

  constructor() {
    const q = this.ruta.snapshot.queryParamMap;
    const desde = q.get('desde');
    const hasta = q.get('hasta');
    this.cargar(esFecha(desde) && esFecha(hasta) ? { desde, hasta } : undefined);
  }

  cargar(corte?: { desde: string; hasta: string }): void {
    this.cargando.set(true);
    this.error.set(null);
    const d = this.data();
    this.api.getReportePagos(corte ?? (d ? { desde: d.corte.desde, hasta: d.corte.hasta } : undefined)).subscribe({
      next: (r) => {
        this.data.set(r);
        this.cargando.set(false);
        this.cargarPagos(r.corte);
        // La liga se usa una vez: la persona que pidió quien llegó desde «Operaciones».
        if (this.ligaPersona) { this.selId.set(this.ligaPersona); this.ligaPersona = null; }
      },
      error: (e) => { this.cargando.set(false); this.error.set(e?.error?.message ?? 'No se pudo leer la catorcena.'); },
    });
  }

  /** `[CML.P]` El estado del pago; un error aquí no tumba el reporte: se dice «no medido». */
  cargarPagos(corte: { desde: string; hasta: string }): void {
    this.errorPagos.set(null);
    this.api.getPagosCatorcena({ desde: corte.desde, hasta: corte.hasta }).subscribe({
      next: (p) => this.pagos.set(p),
      error: (e) => { this.pagos.set(null); this.errorPagos.set(motivoDelPago(e)); },
    });
  }

  pagoDe(personaId: string): PagoDePersona | null {
    return this.pagosPorPersona().get(personaId) ?? null;
  }

  estadoLabel(e: EstadoDelPago): string {
    return ESTADO_DEL_PAGO_LABEL[e];
  }
  estadoSeveridad(e: EstadoDelPago): 'success' | 'info' | 'warn' | 'secondary' {
    return e === 'pagado' ? 'success' : e === 'en_vale' ? 'info' : e === 'por_pagar' ? 'warn' : 'secondary';
  }
  valeEstado(status: string): string {
    return status === 'recibida' ? 'por aprobar' : status === 'validada' || status === 'aprobada' ? 'aprobado' : status;
  }
  /** La línea de una persona: cuánto falta, qué está en vale o qué pagó Kepler (y si difiere). */
  detalleDelPago(p: PagoDePersona): string {
    if (p.estado === 'pagado') {
      const pagado = p.pagos_kepler.reduce((t, k) => t + k.importe, 0);
      const dif = p.diferencia ? (p.diferencia > 0 ? ` · pagó ${this.dinero(p.diferencia)} de más` : ` · faltaron ${this.dinero(-p.diferencia)}`) : '';
      return `${this.dinero(pagado)} el ${this.fechaCorta(p.pagos_kepler[0].fecha)}${dif}`;
    }
    if (p.estado === 'en_vale') return `${this.dinero(p.en_vale)} en vale`;
    if (p.estado === 'por_pagar') return p.en_vale > 0 ? `faltan ${this.dinero(p.falta_en_vale)} (ya ${this.dinero(p.en_vale)} en vale)` : `${this.dinero(p.falta_en_vale)} sin vale`;
    return '';
  }

  mover(paso: -1 | 1): void {
    const d = this.data();
    if (!d) return;
    const c = corteVecino(d.corte, paso);
    this.cerrar();
    this.data.set(null);
    this.pagos.set(null);
    this.cargar({ desde: c.desde, hasta: c.hasta });
  }

  /** La tabla entrega una fila, varias o ninguna: aquí la selección es de UNA fila. */
  alSeleccionar(s: SolicitudDePersona | SolicitudDePersona[] | undefined): void {
    if (s && !Array.isArray(s)) {
      this.selId.set(s.persona_id);
      this.filtro.set(null);
      this.cerrarOperacion();
    }
  }

  cerrar(): void {
    this.selId.set(null);
    this.filtro.set(null);
    this.cerrarOperacion();
  }

  alFiltrar(r: (RenglonDeSolicitud & { clave: string }) | Array<RenglonDeSolicitud & { clave: string }> | undefined): void {
    if (r && !Array.isArray(r)) this.filtro.set(r.clave);
  }

  /** `[EMB.51]` Abre una guía de la solicitud en el mismo panel. Una respuesta tardía de otra guía se descarta. */
  verOperacion(d: DetalleDeSolicitud): void {
    this.opAbierta.set(d);
    this.desgloseOp.set(null);
    this.errorOp.set(null);
    this.cargandoOp.set(true);
    const pedida = `${d.sucursal}|${d.guia}`;
    const sigue = () => { const o = this.opAbierta(); return !!o && `${o.sucursal}|${o.guia}` === pedida; };
    this.api.getDesgloseOperacion(d.sucursal, d.guia).subscribe({
      next: (x) => { if (!sigue()) return; this.desgloseOp.set(x); this.cargandoOp.set(false); },
      error: (e) => { if (!sigue()) return; this.cargandoOp.set(false); this.errorOp.set(e?.error?.message ?? 'No se pudo leer el movimiento de Kepler.'); },
    });
  }

  cerrarOperacion(): void {
    this.opAbierta.set(null);
    this.desgloseOp.set(null);
    this.errorOp.set(null);
    this.cargandoOp.set(false);
  }

  async pdf(ss: SolicitudDePersona[]): Promise<void> {
    const d = this.data();
    if (!d || !ss.length || this.generando()) return;
    this.generando.set(true);
    try {
      await descargarPdfSolicitudes(ss, d.corte, d.leido_at);
    } finally {
      this.generando.set(false);
    }
  }

  excel(ss: SolicitudDePersona[]): void {
    const d = this.data();
    if (d && ss.length) descargarCsvSolicitudes(ss, d.corte);
  }

  sinCentro(m: SinCentro | null): string {
    return m ? SIN_CENTRO_LABEL[m] : '—';
  }
  roles(rs: RolDelReparto[]): string {
    return rs.map((r) => ROL_LABEL[r]).join(' · ');
  }
  rol(r: RolDelReparto): string {
    return ROL_LABEL[r];
  }
  fechaCorta(iso: string): string {
    const d = new Date(String(iso).slice(0, 10) + 'T12:00:00');
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  private dinero(n: number): string {
    return Number(n || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  }
}
