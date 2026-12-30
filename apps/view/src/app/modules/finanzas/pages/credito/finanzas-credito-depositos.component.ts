import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { DatePickerModule } from 'primeng/datepicker';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { warehouseName } from '@megadulces/contracts';
import type { DepositoCobro, DepositosRespuesta } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../../shared/components/freshness-pill/freshness-pill.component';
import { SidePeekComponent } from '../../../../shared/components/side-peek/side-peek.component';
import { SegmentedComponent } from '../../../../shared/components/segmented/segmented.component';
import { ContextHelpComponent } from '../../../../shared/context-help/context-help.component';
import { MarcaKeplerComponent } from '../../../../shared/components/marca-kepler/marca-kepler.component';
import { exportXlsx } from '../../../../shared/export/xlsx-export';
import { motivoHttp } from '../../../almacen/shared/http-motivo';
import { CreditoDepositosService } from '../../credito-depositos.service';
import {
  ETIQUETA_CLASE, aParametros, avisoDeCuenta, avisoDeInicio, avisosDeCuentas, avisosNoMedido, camposBuscables, deParametros,
  esProbable, etiquetaDe, explicacion, fechaCorta, fechaDeIso, filtrar, isoDeFecha, nombreDeCuenta, notaDeAbono, opcionesSucursal,
  pesos, plural, respuesta, resumir, subDeClase, sumar, tituloExport, universo, vacio, type FiltroClase,
  keplerDeParametros, opcionesKepler, textoDuplicado, textoKepler, type FiltroKepler,
} from './credito-depositos.shared';

type Fila = DepositoCobro & { llave: string; sucursal_nombre: string; cuenta_txt: string; etiqueta: string };

/** Filas por página (contrato de tabla: 25). */
const FILAS = 25;
/** Espera entre teclas antes de filtrar (contrato de tabla: 250 ms). */
const ESPERA_BUSQUEDA_MS = 250;

/**
 * `[CAU.8.3]` R-D1 — **Crédito › Depósitos.** Contesta una pregunta: *¿qué cobro de crédito todavía no está en el banco?*
 *
 * Tipo `lista`: consulta, no escribe nada. Arriba, la cuenta cuyo banco no llega (si la hay) y la respuesta en una línea; el filtro
 * de sucursal acota TODA la pantalla (respuesta, tira y lista) y cada tarjeta de la tira filtra la lista por clase; cada cobro abre
 * sus movimientos del banco. Lo que no se puede saber (el banco no está cargado) nunca se cuenta como «falta» (D21).
 *
 * Auditoría independiente del 2026-12-21 (🔴 en la primera versión): un solo universo, cada cifra que mezcla periodo y «de antes»
 * lo dice, lo que no está claro nunca sale como «todo bien», y la cuenta se nombra igual en el aviso y en la lista.
 */
@Component({
  selector: 'app-finanzas-credito-depositos',
  standalone: true,
  imports: [FormsModule, RouterLink, ButtonModule, TableModule, DatePickerModule, InputTextModule, IconFieldModule, InputIconModule,
    LoadStateComponent, MetricStripComponent, FreshnessPillComponent, SidePeekComponent, SegmentedComponent, ContextHelpComponent,
    MarcaKeplerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="surf-page">
      <header class="surf-page-head">
        <h1>Depósitos <app-context-help topic="credito_depositos" /></h1>
        @if (resp(); as r) {
          <app-freshness-pill measures="data" [freshness]="r.freshness" [since]="r.freshness.data_as_of" label="Cobros actualizados" />
        }
      </header>

      <div class="cd-filtros">
        <div class="cd-campo"><label for="cd-rango">Fecha del pago</label>
          <p-datepicker inputId="cd-rango" selectionMode="range" [ngModel]="rangoSel()" (ngModelChange)="cambiarRango($event)"
                        (onClose)="alCerrarRango()" (onClear)="quitarRango()" dateFormat="dd/mm/yy" [readonlyInput]="true"
                        [showIcon]="true" [showClear]="true" appendTo="body" placeholder="Últimos 60 días" /></div>
        <div class="cd-campo cd-buscar"><label for="cd-q">Buscar</label>
          <p-iconfield>
            <p-inputicon><i class="pi pi-search" aria-hidden="true"></i></p-inputicon>
            <input pInputText id="cd-q" type="search" autocomplete="off" enterkeyhint="search" [ngModel]="qTxt()" (ngModelChange)="teclearQ($event)"
                   (keydown.escape)="ponerQ('')" placeholder="Cliente, folio, vendedor o cuenta" />
          </p-iconfield></div>
      </div>

      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="!cargando() && !error() && !cobros().length"
                      emptyIcon="pi-calendar" emptyTitle="Sin cobros de crédito en estas fechas"
                      emptyHint="Cambia el rango de fechas." (retry)="cargar()">
        @if (resp(); as r) {
          @for (c of avisos(); track c.cuenta_bancos) {
            <p class="cd-aviso"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
              <span>{{ aviso(c) }} <button type="button" class="cd-enlace" (click)="verCuenta(c.cuenta_bancos)">Ver {{ c.sin_revisar.cobros === 1 ? 'ese cobro' : 'esos cobros' }}</button></span></p>
          }
          @if (inicioMovido(); as t) {
            <p class="cd-nota"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ t }}</p>
          }
          @for (t of noMedido(); track t) {
            <p class="cd-nota"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> {{ t }}</p>
          }

          <div class="cd-veredicto">
            <p class="cd-titular">{{ titular() }}</p>
            <p class="cd-universo">{{ universoTxt() }}</p>
          </div>

          @if (opcionesSuc().length > 2) {
            <div class="cd-suc">
              <span class="cd-suc-h" id="cd-suc-h">{{ leyendaSuc() }}</span>
              <app-segmented [options]="opcionesSuc()" [value]="sucursal() ?? ''" (valueChange)="ponerSucursal($event)"
                             [ariaLabel]="leyendaSuc()" />
            </div>
          }

          @if (keplerMedido()) {
            <div class="cd-suc">
              <span class="cd-suc-h">Quién lo escribió en Kepler; el número es cuántos da la lista</span>
              <app-segmented [options]="opcionesKep()" [value]="kepler() === 'todos' ? '' : kepler()" (valueChange)="ponerKepler($event)"
                             ariaLabel="Quién lo escribió en Kepler" />
            </div>
          }

          <app-metric-strip [items]="cifras()" [instant]="true" [selected]="clase()" (drill)="ponerClase($any($event))"
                            ariaLabel="Cobros por lo que dice el banco" />

          <section class="cd-bloque dt-scope" aria-labelledby="cd-h-cobros">
            <div class="cd-bh">
              <h2 id="cd-h-cobros" class="cd-h2">{{ tituloLista() }}</h2>
              <span class="cd-cuenta" [attr.aria-live]="q().trim() ? 'polite' : null">{{ cuentaTxt() }}</span>
              @if (clase() !== 'todos') {
                <button pButton type="button" class="p-button-text p-button-sm" (click)="verTodos()">Ver todos los cobros</button>
              }
              @if (sucursal() || q().trim() || clase() !== 'falta_depositar' || kepler() !== 'todos') {
                <button pButton type="button" class="p-button-text p-button-sm" (click)="limpiar()">Quitar filtros</button>
              }
              <span class="cd-espacio"></span>
              <button pButton type="button" class="p-button-outlined p-button-sm" [disabled]="!visibles().length || exportando()" (click)="exportar()">
                <span class="p-button-icon p-button-icon-left pi pi-file-excel" aria-hidden="true"></span><span class="p-button-label">Exportar a Excel</span></button>
            </div>

            @if (visibles().length) {
              <p-table [value]="visibles()" size="small" class="surf-table surf-table--plain surf-table--sticky dt-stack" dataKey="llave"
                       [paginator]="paginada()" [rows]="FILAS" [rowHover]="true">
                <ng-template #header>
                  <tr>
                    <th scope="col" pSortableColumn="fecha">Fecha del pago <p-sort-icon field="fecha" /></th>
                    <th scope="col" pSortableColumn="sucursal_nombre">Sucursal <p-sort-icon field="sucursal_nombre" /></th>
                    <th scope="col" pSortableColumn="cliente_nombre">Cliente <p-sort-icon field="cliente_nombre" /></th>
                    <th scope="col" pSortableColumn="vendedor_nombre">Vendedor <p-sort-icon field="vendedor_nombre" /></th>
                    <th scope="col" pSortableColumn="folio">Folio del cobro <p-sort-icon field="folio" /></th>
                    <th scope="col" pSortableColumn="escrito_por">En Kepler <p-sort-icon field="escrito_por" /></th>
                    <th scope="col" pSortableColumn="cuenta_txt">Cuenta <p-sort-icon field="cuenta_txt" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="monto">Importe con impuestos <p-sort-icon field="monto" /></th>
                    @if (conColumnaClase()) {
                      <th scope="col" pSortableColumn="etiqueta">¿En el banco? <p-sort-icon field="etiqueta" /></th>
                    }
                  </tr>
                </ng-template>
                <ng-template #body let-c>
                  <tr class="cd-fila" tabindex="0" (click)="abrir(c)" (keydown.enter)="abrir(c)" (keydown.space)="abrirConTecla($event, c)">
                    <td data-label="Fecha del pago">{{ fecha(c.fecha) }}<span class="cd-sub">hace {{ plural(c.dias, 'día', 'días') }}</span>@if (c.antes_del_rango) { <span class="cd-antes">antes del periodo</span> }</td>
                    <td data-label="Sucursal">{{ c.sucursal_nombre }}</td>
                    <td data-label="Cliente"><span class="cd-fuerte">{{ c.cliente_nombre ?? 'Sin nombre' }}</span><span class="cd-sub">{{ c.cliente_code ?? 'Sin clave' }}</span></td>
                    <td data-label="Vendedor">{{ vendedorDe(c) }}</td>
                    <td class="cd-mono" data-label="Folio del cobro">{{ c.folio }}</td>
                    <td data-label="En Kepler">
                      @if (c.escrito_por) { <app-marca-kepler [quien]="c.escrito_por" /> } @else { <span class="cd-sub">Sin dato</span> }
                      @if (c.duplica_a) { <span class="cd-dup"><i class="pi pi-clone" aria-hidden="true"></i> Podría repetir el {{ c.duplica_a }}</span> }
                    </td>
                    <td data-label="Cuenta">{{ c.cuenta_txt }}</td>
                    <td class="comm-num" data-label="Importe con impuestos">{{ pesos(c.monto) }}</td>
                    @if (conColumnaClase()) {
                      <td data-label="¿En el banco?"><span class="cd-clase">
                        <i class="pi" [class.pi-exclamation-circle]="c.clase === 'falta_depositar'" [class.pi-link]="c.clase === 'falta_ligar'" [class.pi-question-circle]="c.clase === 'no_se_sabe' || c.clase === 'otro' || probable(c)"
                           [class.pi-check]="c.clase === 'en_banco' && !probable(c)" aria-hidden="true"></i> {{ c.etiqueta }}</span></td>
                    }
                  </tr>
                </ng-template>
                <ng-template #footer>
                  <tr class="cd-total">
                    <td colspan="7">{{ rotuloTotal() }}</td>
                    <td class="comm-num" data-label="Importe con impuestos">{{ pesos(totalVisible().monto) }}</td>
                    @if (conColumnaClase()) { <td></td> }
                  </tr>
                </ng-template>
              </p-table>
            } @else {
              <p class="cd-vacio"><i class="pi" [class.pi-check-circle]="vacioLista().bien" [class.pi-info-circle]="!vacioLista().bien" aria-hidden="true"></i> {{ vacioLista().texto }}</p>
            }
          </section>
        }
      </app-load-state>

      <app-side-peek [open]="!!sel()" (openChange)="$event ? null : sel.set(null)" [width]="560"
                     [title]="sel() ? 'Cobro ' + sel()!.folio : 'Cobro'" [subtitle]="sel() ? (sel()!.cliente_nombre ?? 'Sin nombre') : null">
        @if (sel(); as c) {
          <dl class="cd-ficha">
            <dt>¿En el banco?</dt><dd>{{ c.etiqueta }}</dd>
            <dt>En Kepler</dt><dd>@if (c.escrito_por) { <app-marca-kepler [quien]="c.escrito_por" [folio]="c.folio" /> } @else { Sin dato }</dd>
            <dt>Importe</dt><dd>{{ pesos(c.monto) }} con impuestos</dd>
            <dt>Fecha del pago</dt><dd>{{ fecha(c.fecha) }} · hace {{ plural(c.dias, 'día', 'días') }}@if (c.antes_del_rango) { <span class="cd-antes">antes del periodo</span> }</dd>
            <dt>Fecha del documento</dt><dd>{{ fecha(c.fecha_documento) }}</dd>
            <dt>Sucursal</dt><dd>{{ c.sucursal_nombre }}</dd>
            <dt>Cliente</dt><dd>{{ c.cliente_nombre ?? 'Sin nombre' }} · {{ c.cliente_code ?? 'sin clave' }}</dd>
            <dt>Vendedor</dt><dd>{{ vendedorDe(c) }}</dd>
            <dt>Cuenta</dt><dd>{{ c.cuenta_txt }}@if (c.libro_hasta) { <span class="cd-sub">estado de cuenta hasta el {{ fecha(c.libro_hasta) }}</span> }</dd>
          </dl>
          @if (duplicado(c); as d) { <p class="cd-dup-ficha"><i class="pi pi-clone" aria-hidden="true"></i> {{ d }}</p> }
          <p class="cd-porque">{{ porque(c) }}</p>
          @if (c.posibles.length) {
            <h3 class="cd-h3">Depósitos del mismo importe sin ligar</h3>
            <ul class="cd-renglones">
              @for (m of c.posibles; track $index) {
                <li>
                  <span class="cd-fuerte">{{ fecha(m.fecha) }} · {{ m.cuenta }}</span>
                  <span class="comm-num">{{ pesos(m.monto) }}</span>
                  @if (m.concepto) { <span class="cd-sub">{{ m.concepto }}</span> }
                </li>
              }
            </ul>
          }
          @if (c.renglones.length) {
            <h3 class="cd-h3">Movimientos del banco</h3>
            <ul class="cd-renglones">
              @for (m of c.renglones; track $index) {
                <li>
                  <span class="cd-fuerte">{{ fecha(m.fecha) }} · {{ m.cuenta }}</span>
                  <span class="comm-num">{{ pesos(m.monto) }}</span>
                  @if (m.concepto) { <span class="cd-sub">{{ m.concepto }}</span> }
                  @if (nota(c, m); as n) { <span class="cd-sub cd-nota-abono">{{ n }}</span> }
                </li>
              }
            </ul>
          }
          @if (c.cliente_code) {
            <a class="cd-salida" routerLink="/finanzas/cartera"
               [queryParams]="{ cliente: c.cliente_code, suc: c.sucursal, nombre: c.cliente_nombre }">
              <i class="pi pi-arrow-right" aria-hidden="true"></i> Ver la cartera del cliente</a>
          }
        }
      </app-side-peek>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .cd-filtros { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: flex-end; margin-bottom: var(--sp-4); }
    .cd-campo { display: flex; flex-direction: column; gap: var(--sp-1); }
    .cd-campo label { font-size: var(--fs-sm); color: var(--text-muted); }
    .cd-buscar input { min-width: 18rem; }
    .cd-aviso { display: flex; gap: var(--sp-2); align-items: baseline; margin: 0 0 var(--sp-3); padding: var(--sp-3);
      border: 1px solid var(--bad-border); border-radius: var(--r-md); background: var(--bad-soft-bg); color: var(--bad-soft-fg); font-size: var(--fs-sm); }
    .cd-nota { display: flex; gap: var(--sp-2); align-items: baseline; margin: 0 0 var(--sp-3); color: var(--text-muted); font-size: var(--fs-sm); }
    .cd-veredicto { margin-bottom: var(--sp-3); }
    .cd-titular { margin: 0; font-size: var(--fs-lg); font-weight: 600; color: var(--text-main); }
    .cd-universo { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .cd-suc { display: flex; flex-direction: column; gap: var(--sp-1); margin-bottom: var(--sp-3); overflow-x: auto; }
    .cd-suc-h { font-size: var(--fs-sm); color: var(--text-muted); }
    .cd-enlace { background: none; border: 0; padding: 0; font: inherit; color: inherit; text-decoration: underline; cursor: pointer; }
    .cd-enlace:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .cd-nota-abono { color: var(--text-main); }
    app-metric-strip { display: block; margin-bottom: var(--sp-4); }
    .cd-bloque { margin-bottom: var(--sp-6); }
    .cd-bh { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); margin-bottom: var(--sp-2); }
    .cd-h2 { margin: 0; font-size: var(--fs-h3); font-weight: 600; color: var(--text-main); }
    .cd-cuenta { font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .cd-espacio { flex: 1; }
    .cd-fila { cursor: pointer; }
    .cd-fila:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    .cd-fuerte { color: var(--text-main); font-weight: 500; }
    .cd-sub { display: block; font-size: var(--fs-xs); color: var(--text-muted); }
    .cd-antes { display: block; font-size: var(--fs-xs); font-weight: 500; color: var(--text-muted); }
    .cd-mono { font-variant-numeric: tabular-nums; }
    .cd-clase { display: inline-flex; gap: var(--sp-1); align-items: center; white-space: nowrap; color: var(--text-main); }
    .cd-total td { font-weight: 600; color: var(--text-main); }
    .cd-dup { display: flex; gap: var(--sp-1); align-items: baseline; margin-top: var(--sp-1); font-size: var(--fs-xs); font-weight: 500; color: var(--bad-soft-fg); }
    .cd-dup-ficha { display: flex; gap: var(--sp-2); align-items: baseline; margin: 0 0 var(--sp-3); padding: var(--sp-2) var(--sp-3);
      border: 1px solid var(--bad-border); border-radius: var(--r-md); background: var(--bad-soft-bg); color: var(--bad-soft-fg); font-size: var(--fs-sm); }
    .cd-vacio { display: flex; gap: var(--sp-2); align-items: center; color: var(--text-muted); font-size: var(--fs-sm); }
    .cd-ficha { display: grid; grid-template-columns: max-content 1fr; gap: var(--sp-2) var(--sp-4); margin: 0 0 var(--sp-4); font-size: var(--fs-sm); }
    .cd-ficha dt { color: var(--text-muted); }
    .cd-ficha dd { margin: 0; color: var(--text-main); }
    .cd-porque { margin: 0 0 var(--sp-4); font-size: var(--fs-sm); color: var(--text-main); }
    .cd-h3 { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); }
    .cd-renglones { list-style: none; margin: 0 0 var(--sp-4); padding: 0; display: flex; flex-direction: column; gap: var(--sp-3); font-size: var(--fs-sm); }
    .cd-renglones li { display: grid; grid-template-columns: 1fr auto; gap: 0 var(--sp-3); }
    .cd-renglones .cd-sub { grid-column: 1 / -1; }
    .cd-salida { display: inline-flex; gap: var(--sp-2); align-items: center; font-size: var(--fs-sm); color: var(--action); text-decoration: none; }
    .cd-salida:hover { text-decoration: underline; }
    .cd-salida:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    @container densetable (max-width: 34rem) {
      :host ::ng-deep .dt-stack tfoot { display: block; }
      :host ::ng-deep .dt-stack tfoot > tr.cd-total { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-2) 0; border-top: 2px solid var(--border-color); }
      :host ::ng-deep .dt-stack tfoot > tr.cd-total > td { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); border: 0; padding: 0 var(--sp-1); text-align: right; min-width: 0; }
      :host ::ng-deep .dt-stack tfoot > tr.cd-total > td:empty { display: none; }
      :host ::ng-deep .dt-stack tfoot > tr.cd-total > td[data-label]::before { content: attr(data-label); flex: 0 0 auto; max-width: 45%; color: var(--text-muted); font-size: var(--fs-xs); font-weight: 500; text-align: left; }
    }
    @media (max-width: 40rem) { .cd-buscar input { min-width: 0; width: 100%; } .cd-buscar { flex: 1 1 100%; } }
  `],
})
export class FinanzasCreditoDepositosComponent implements OnInit {
  private readonly api = inject(CreditoDepositosService);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);
  private carga: Subscription | null = null;
  private esperaQ: ReturnType<typeof setTimeout> | null = null;

  protected readonly pesos = pesos;
  protected readonly plural = plural;
  protected readonly FILAS = FILAS;

  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly resp = signal<DepositosRespuesta | null>(null);
  readonly desde = signal<string | null>(null);
  readonly hasta = signal<string | null>(null);
  /** El inicio que pidió la persona en la última carga, para decir si el servidor lo subió. */
  private readonly desdePedido = signal<string | null>(null);
  readonly rangoSel = signal<Date[] | null>(null);
  readonly clase = signal<FiltroClase>('falta_depositar');
  readonly sucursal = signal<string | null>(null);
  /** `[CAU.8.6]` Quién escribió el cobro en Kepler; acota toda la pantalla, igual que la sucursal. */
  readonly kepler = signal<FiltroKepler>('todos');
  readonly q = signal('');
  /** Lo que está tecleado en el buscador; `q` lo toma 250 ms después de la última tecla. */
  readonly qTxt = signal('');
  readonly exportando = signal(false);
  readonly sel = signal<Fila | null>(null);

  /** El universo de toda la pantalla, con lo que la tabla necesita para ordenar (el nombre de la sucursal y el de la cuenta). */
  readonly cobros = computed<Fila[]>(() => (this.resp()?.cobros ?? []).map((c) => ({
    ...c, llave: `${c.sucursal}|${c.folio}`, sucursal_nombre: warehouseName(c.sucursal),
    cuenta_txt: c.cuenta_nombre ?? c.cuenta_bancos ?? c.cuenta ?? 'Sin cuenta', etiqueta: etiquetaDe(c),
  })));
  /** El número junto a cada sucursal es el de la tarjeta elegida, y lo dice (auditoría v2, hallazgo 6). */
  readonly opcionesSuc = computed(() => opcionesSucursal(this.cobros(), this.clase()));
  readonly leyendaSuc = computed(() => {
    const c = this.clase();
    return c === 'todos' ? 'Sucursal; el número es cuántos cobros tiene' : `Sucursal; el número es cuántos tiene en «${ETIQUETA_CLASE[c]}»`;
  });
  /** Lo que se ve con la sucursal elegida, de todas las clases: de aquí salen la respuesta y la tira (hallazgo 2). */
  readonly deLaSucursal = computed(() => filtrar(this.cobros(), { clase: 'todos', sucursal: this.sucursal(), kepler: this.kepler() }));
  readonly resumen = computed(() => resumir(this.deLaSucursal()));
  readonly filtrados = computed(() => filtrar(this.cobros(), { clase: this.clase(), sucursal: this.sucursal(), kepler: this.kepler() }));
  /** El filtro de Kepler sólo se ofrece si la bitácora se leyó: sin ella, «a mano» sería una suposición. */
  readonly keplerMedido = computed(() => { const r = this.resp(); return !!r && !r.no_medido.includes('escritos'); });
  /** Cada opción cuenta sobre la lista de la clase y la sucursal elegidas: es el número que la lista va a mostrar. */
  readonly opcionesKep = computed(() => opcionesKepler(filtrar(this.cobros(), { clase: this.clase(), sucursal: this.sucursal() })));
  readonly visibles = computed(() => filtrarPorBusqueda(this.filtrados(), this.q(), camposBuscables));
  readonly totalVisible = computed(() => sumar(this.visibles()));
  readonly paginada = computed(() => this.visibles().length > FILAS);
  /** El total suma todas las páginas, y el rótulo lo dice (auditoría v2, hallazgo 2). */
  readonly rotuloTotal = computed(() => {
    const n = this.visibles().length;
    return this.paginada() ? `Total de los ${plural(n, 'cobro', 'cobros')}, todas las páginas` : `Total de ${plural(n, 'cobro', 'cobros')}`;
  });
  /** «¿En el banco?» sólo cuando la lista mezcla clases o puede traer «probable»; con una sola clase repetía el filtro. */
  readonly conColumnaClase = computed(() => this.clase() === 'todos' || this.clase() === 'en_banco');
  /** Las cuentas cuyo banco no llega, contadas sobre la sucursal elegida (auditoría v2, hallazgo 5). */
  readonly avisos = computed(() => avisosDeCuentas(this.resp()?.cuentas_sin_descarga ?? [], this.deLaSucursal()));
  readonly noMedido = computed(() => avisosNoMedido(this.resp()?.no_medido));

  readonly titular = computed(() => {
    const r = this.resp();
    return r ? respuesta(this.resumen(), r.desde, r.hoy) : '';
  });
  readonly universoTxt = computed(() => {
    const r = this.resp();
    return r ? universo(r, this.sucursal(), this.kepler()) : '';
  });
  readonly inicioMovido = computed(() => {
    const r = this.resp();
    return r ? avisoDeInicio(this.desdePedido(), r) : null;
  });

  /** La tira: cada tarjeta filtra la lista y su cifra es la que la lista da con ese filtro (Cruce 1). */
  readonly cifras = computed<MetricStripItem[]>(() => {
    const s = this.resumen();
    const r = this.resp();
    const desde = r?.desde ?? '';
    const hoy = r?.hoy ?? '';
    // El lector de pantalla oye la cifra: el `drillLabel` reemplaza el contenido del botón (auditoría v2, hallazgo 9).
    const voz = (label: string, sub: string, n: number): string => `${label}: ${plural(n, 'cobro', 'cobros')}, ${sub}. Ver la lista.`;
    const fd = subDeClase(s.falta_depositar, s.antes.falta_depositar, desde, hoy);
    const fl = subDeClase(s.falta_ligar, s.antes.falta_ligar, desde, hoy);
    const ns = subDeClase(s.no_se_sabe, s.antes.no_se_sabe, desde, hoy);
    const eb = `${pesos(s.en_banco.monto)} con impuestos · del periodo${s.probables ? ` · ${plural(s.probables, 'probable', 'probables')}` : ''}`;
    const items: MetricStripItem[] = [
      { label: 'Falta depositar', value: s.falta_depositar.cobros, format: 'number', tone: s.falta_depositar.cobros ? 'bad' : 'default',
        sub: fd, drill: 'falta_depositar', drillLabel: voz('Falta depositar', fd, s.falta_depositar.cobros) },
      { label: 'Falta ligar', value: s.falta_ligar.cobros, format: 'number', sub: fl, drill: 'falta_ligar', drillLabel: voz('Falta ligar', fl, s.falta_ligar.cobros) },
      { label: 'Todavía no se sabe', value: s.no_se_sabe.cobros, format: 'number', sub: ns, drill: 'no_se_sabe', drillLabel: voz('Todavía no se sabe', ns, s.no_se_sabe.cobros) },
      { label: 'En el banco', value: s.en_banco.cobros, format: 'number', sub: eb, drill: 'en_banco', drillLabel: voz('En el banco', eb, s.en_banco.cobros) },
    ];
    if (s.otro.cobros) {
      const ot = subDeClase(s.otro, s.antes.otro, desde, hoy);
      items.push({ label: 'En otra cuenta', value: s.otro.cobros, format: 'number', sub: ot, drill: 'otro', drillLabel: voz('En otra cuenta', ot, s.otro.cobros) });
    }
    return items;
  });

  readonly tituloLista = computed(() => {
    const c = this.clase();
    const suc = this.sucursal();
    const base = c === 'todos' ? 'Todos los cobros' : ETIQUETA_CLASE[c];
    const k = this.kepler() === 'suite' ? ' · los escribió la Suite' : this.kepler() === 'mano' ? ' · capturados a mano' : '';
    return (suc ? `${base} · ${warehouseName(suc)}` : base) + k;
  });

  readonly cuentaTxt = computed(() => {
    const v = this.visibles().length;
    const f = this.filtrados().length;
    return v === f ? plural(f, 'cobro', 'cobros') : `${v.toLocaleString('es-MX')} de ${plural(f, 'cobro', 'cobros')}`;
  });

  readonly vacioLista = computed(() => vacio(this.clase(), this.q(), this.resumen()));

  ngOnInit(): void {
    const p = deParametros(this.route.snapshot.queryParamMap);
    this.desde.set(p.desde);
    this.hasta.set(p.hasta);
    this.clase.set(p.clase);
    this.sucursal.set(p.sucursal);
    this.q.set(p.q);
    this.qTxt.set(p.q);
    this.kepler.set(keplerDeParametros(this.route.snapshot.queryParamMap));
    if (p.desde || p.hasta) this.rangoSel.set([fechaDeIso(p.desde ?? p.hasta), fechaDeIso(p.hasta)].filter((x): x is Date => !!x));
    this.destroyRef.onDestroy(() => { this.carga?.unsubscribe(); if (this.esperaQ) clearTimeout(this.esperaQ); });
    this.cargar();
  }

  /** Cada carga cancela la anterior: si la persona cambia el rango dos veces, gana la última (hallazgo 7). */
  cargar(): void {
    this.carga?.unsubscribe();
    this.cargando.set(true);
    this.error.set(null);
    const pedido = this.desde();
    this.carga = this.api.depositos(pedido, this.hasta()).subscribe({
      next: (r) => {
        this.desdePedido.set(pedido);
        this.resp.set(r);
        this.cargando.set(false);
        if (pedido && pedido < r.desde) {
          this.desde.set(r.desde);
          this.rangoSel.set([fechaDeIso(r.desde), fechaDeIso(r.hasta)].filter((x): x is Date => !!x));
          this.guardarEnDireccion();
        }
      },
      error: (e) => { this.error.set(motivoHttp(e, 'leer los depósitos')); this.cargando.set(false); },
    });
  }

  ponerClase(c: FiltroClase): void {
    this.clase.set(this.clase() === c ? 'todos' : c);
    this.guardarEnDireccion();
  }

  ponerKepler(k: string): void {
    this.kepler.set(k === 'suite' || k === 'mano' ? k : 'todos');
    this.guardarEnDireccion();
  }

  ponerSucursal(s: string): void {
    this.sucursal.set(s || null);
    this.guardarEnDireccion();
  }

  /** Al teclear, filtra 250 ms después de la última tecla (con 1,900 cobros, filtrar en cada tecla traba). */
  teclearQ(v: string): void {
    this.qTxt.set(v ?? '');
    if (this.esperaQ) clearTimeout(this.esperaQ);
    this.esperaQ = setTimeout(() => { this.esperaQ = null; this.ponerQ(this.qTxt()); }, ESPERA_BUSQUEDA_MS);
  }

  ponerQ(v: string): void {
    if (this.esperaQ) { clearTimeout(this.esperaQ); this.esperaQ = null; }
    this.qTxt.set(v ?? '');
    this.q.set(v ?? '');
    this.guardarEnDireccion();
  }

  /** Vuelve a como abre la pantalla: «Falta depositar», todas las sucursales, sin búsqueda. */
  limpiar(): void {
    this.clase.set('falta_depositar');
    this.sucursal.set(null);
    this.kepler.set('todos');
    this.ponerQ('');
  }

  verTodos(): void {
    this.clase.set('todos');
    this.guardarEnDireccion();
  }

  /** Desde el aviso de una cuenta: los cobros que no se pueden revisar, buscando esa cuenta (la cifra del aviso se recorre). */
  verCuenta(cuentaBancos: string): void {
    this.clase.set('no_se_sabe');
    this.ponerQ(cuentaBancos);
  }

  /** El rango se aplica al elegir el segundo día; con uno solo, al cerrar, es ese día. */
  cambiarRango(r: Date[] | null): void {
    if (!r || !r[0]) { this.quitarRango(); return; }
    this.rangoSel.set(r);
    if (r[1]) this.aplicarRango(isoDeFecha(r[0]), isoDeFecha(r[1]));
  }

  alCerrarRango(): void {
    const r = this.rangoSel();
    if (r?.[0] && !r[1]) {
      this.rangoSel.set([r[0], r[0]]);
      this.aplicarRango(isoDeFecha(r[0]), isoDeFecha(r[0]));
    }
  }

  quitarRango(): void {
    this.rangoSel.set(null);
    this.aplicarRango(null, null);
  }

  private aplicarRango(desde: string | null, hasta: string | null): void {
    if (desde === this.desde() && hasta === this.hasta()) return;
    this.desde.set(desde);
    this.hasta.set(hasta);
    this.guardarEnDireccion();
    this.cargar();
  }

  abrir(c: Fila): void { this.sel.set(c); }
  abrirConTecla(e: Event, c: Fila): void { e.preventDefault(); this.abrir(c); }

  protected probable(c: DepositoCobro): boolean { return esProbable(c); }
  /** Si no se pudo leer el vendedor, no se dice «sin vendedor» (auditoría v2, hallazgo 12). */
  protected vendedorDe(c: DepositoCobro): string {
    if (this.resp()?.no_medido.includes('vendedores')) return 'Sin dato';
    return c.vendedor_nombre ?? 'Sin vendedor';
  }
  protected nota(c: DepositoCobro, m: DepositoCobro['renglones'][number]): string | null { return notaDeAbono(c, m); }
  protected fecha(iso: string | null): string { return fechaCorta(iso, this.resp()?.hoy); }
  protected aviso(c: DepositosRespuesta['cuentas_sin_descarga'][number]): string {
    return avisoDeCuenta(c, nombreDeCuenta(c.cuenta_bancos, this.cobros()), this.resp()?.hoy ?? '');
  }
  protected duplicado(c: DepositoCobro): string | null { return textoDuplicado(c); }
  protected porque(c: DepositoCobro): string { return explicacion(c, this.resp()?.hoy ?? ''); }

  private guardarEnDireccion(): void {
    const p = new URLSearchParams(aParametros({ desde: this.desde(), hasta: this.hasta(), clase: this.clase(), sucursal: this.sucursal(), q: this.q(), kepler: this.kepler() }));
    this.location.replaceState(this.location.path().split('?')[0], p.toString());
  }

  /**
   * Exporta lo que se ve: con el filtro y la búsqueda (el orden es el de la pantalla al abrir, no el de una columna que se haya
   * elegido), y dice qué renglones son de antes del periodo. Un segundo clic mientras exporta no baja otro archivo.
   */
  async exportar(): Promise<void> {
    const r = this.resp();
    if (!r || this.exportando()) return;
    this.exportando.set(true);
    try {
      await this.exportarXlsx(r);
    } finally {
      this.exportando.set(false);
    }
  }

  private async exportarXlsx(r: DepositosRespuesta): Promise<void> {
    await exportXlsx(`depositos-${r.desde}-${r.hasta}`, [{
      name: 'Depósitos',
      title: tituloExport(this.tituloLista(), this.clase(), this.q(), r),
      rows: this.visibles(),
      cols: [
        { header: 'Fecha del pago', get: (c: Fila) => c.fecha, type: 'date' },
        { header: 'Antes del periodo', get: (c: Fila) => (c.antes_del_rango ? 'Sí' : 'No') },
        { header: 'Días desde el pago', get: (c: Fila) => c.dias, type: 'int' },
        { header: 'Sucursal', get: (c: Fila) => c.sucursal_nombre },
        { header: 'Cliente', get: (c: Fila) => c.cliente_nombre ?? '' },
        { header: 'Clave del cliente', get: (c: Fila) => c.cliente_code ?? '' },
        { header: 'Vendedor', get: (c: Fila) => (r.no_medido.includes('vendedores') ? 'Sin dato' : c.vendedor_nombre ?? '') },
        { header: 'Folio del cobro', get: (c: Fila) => c.folio },
        { header: 'En Kepler', get: (c: Fila) => textoKepler(c) },
        { header: 'Podría repetir el cobro', get: (c: Fila) => c.duplica_a ?? '' },
        { header: 'Cuenta', get: (c: Fila) => c.cuenta_txt },
        { header: 'Estado de cuenta hasta', get: (c: Fila) => c.libro_hasta ?? '', type: 'date' },
        { header: 'Importe con impuestos', get: (c: Fila) => Number(c.monto), type: 'money', total: true },
        { header: '¿En el banco?', get: (c: Fila) => c.etiqueta },
      ],
    }]);
  }
}
