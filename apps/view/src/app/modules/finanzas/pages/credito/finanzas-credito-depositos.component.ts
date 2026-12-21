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
import { exportXlsx } from '../../../../shared/export/xlsx-export';
import { motivoHttp } from '../../../almacen/shared/http-motivo';
import { CreditoDepositosService } from '../../credito-depositos.service';
import {
  ETIQUETA_CLASE, aParametros, avisoDeCuenta, avisoDeInicio, camposBuscables, deParametros, explicacion, fechaCorta, fechaDeIso,
  filtrar, isoDeFecha, nombreDeCuenta, opcionesSucursal, pesos, plural, resumir, subDeClase, sumar, universo, vacio, veredicto,
  type FiltroClase,
} from './credito-depositos.shared';

type Fila = DepositoCobro & { llave: string; sucursal_nombre: string; cuenta_txt: string };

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
    LoadStateComponent, MetricStripComponent, FreshnessPillComponent, SidePeekComponent, SegmentedComponent, ContextHelpComponent],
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
            <input pInputText id="cd-q" type="search" autocomplete="off" enterkeyhint="search" [ngModel]="q()" (ngModelChange)="ponerQ($event)"
                   (keydown.escape)="ponerQ('')" placeholder="Cliente, folio o vendedor" />
          </p-iconfield></div>
      </div>

      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="!cargando() && !error() && !cobros().length"
                      emptyIcon="pi-calendar" emptyTitle="Sin cobros de clientes en estas fechas"
                      emptyHint="Cambia el rango de fechas." (retry)="cargar()">
        @if (resp(); as r) {
          @for (c of r.cuentas_sin_descarga; track c.cuenta_bancos) {
            <p class="cd-aviso" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ aviso(c) }}</p>
          }
          @if (inicioMovido(); as t) {
            <p class="cd-nota" role="status"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ t }}</p>
          }

          <div class="cd-veredicto">
            <p class="cd-titular">{{ titular() }}</p>
            <p class="cd-universo">{{ universoTxt() }}</p>
          </div>

          @if (opcionesSuc().length > 2) {
            <div class="cd-suc">
              <app-segmented [options]="opcionesSuc()" [value]="sucursal() ?? ''" (valueChange)="ponerSucursal($event)"
                             ariaLabel="Sucursal; el número es cuántos cobros falta depositar" />
            </div>
          }

          <app-metric-strip [items]="cifras()" [instant]="true" [selected]="clase()" (drill)="ponerClase($any($event))"
                            ariaLabel="Cobros por lo que dice el banco" />

          <section class="cd-bloque dt-scope" aria-labelledby="cd-h-cobros">
            <div class="cd-bh">
              <h2 id="cd-h-cobros" class="cd-h2">{{ tituloLista() }}</h2>
              <span class="cd-cuenta" [attr.aria-live]="q().trim() ? 'polite' : null">{{ cuentaTxt() }}</span>
              @if (sucursal() || q().trim()) {
                <button pButton type="button" class="p-button-text p-button-sm" (click)="limpiar()">Quitar filtros</button>
              }
              <span class="cd-espacio"></span>
              <button pButton type="button" class="p-button-outlined p-button-sm" [disabled]="!visibles().length" (click)="exportar()">
                <span class="p-button-icon p-button-icon-left pi pi-file-excel" aria-hidden="true"></span><span class="p-button-label">Exportar a Excel</span></button>
            </div>

            @if (visibles().length) {
              <p-table [value]="visibles()" size="small" class="surf-table surf-table--plain surf-table--sticky dt-stack" dataKey="llave"
                       [paginator]="visibles().length > 100" [rows]="100" [rowHover]="true">
                <ng-template #header>
                  <tr>
                    <th scope="col" pSortableColumn="fecha">Fecha del pago <p-sort-icon field="fecha" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="dias">Días desde el pago <p-sort-icon field="dias" /></th>
                    <th scope="col" pSortableColumn="sucursal_nombre">Sucursal <p-sort-icon field="sucursal_nombre" /></th>
                    <th scope="col" pSortableColumn="cliente_nombre">Cliente <p-sort-icon field="cliente_nombre" /></th>
                    <th scope="col" pSortableColumn="vendedor_nombre">Vendedor <p-sort-icon field="vendedor_nombre" /></th>
                    <th scope="col" pSortableColumn="folio">Folio del cobro <p-sort-icon field="folio" /></th>
                    <th scope="col" pSortableColumn="cuenta_txt">Cuenta <p-sort-icon field="cuenta_txt" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="monto">Importe con impuestos <p-sort-icon field="monto" /></th>
                    <th scope="col" pSortableColumn="clase">¿En el banco? <p-sort-icon field="clase" /></th>
                  </tr>
                </ng-template>
                <ng-template #body let-c>
                  <tr class="cd-fila" tabindex="0" (click)="abrir(c)" (keydown.enter)="abrir(c)">
                    <td data-label="Fecha del pago">{{ fecha(c.fecha) }}@if (c.antes_del_rango) { <span class="cd-antes">antes del periodo</span> }</td>
                    <td class="comm-num" data-label="Días desde el pago">{{ c.dias }}</td>
                    <td data-label="Sucursal">{{ c.sucursal_nombre }}</td>
                    <td data-label="Cliente"><span class="cd-fuerte">{{ c.cliente_nombre ?? 'Sin nombre' }}</span><span class="cd-sub">{{ c.cliente_code ?? 'Sin clave' }}</span></td>
                    <td data-label="Vendedor">{{ c.vendedor_nombre ?? 'Sin vendedor' }}</td>
                    <td class="cd-mono" data-label="Folio del cobro">{{ c.folio }}</td>
                    <td data-label="Cuenta">{{ c.cuenta_txt }}</td>
                    <td class="comm-num" data-label="Importe con impuestos">{{ pesos(c.monto) }}</td>
                    <td data-label="¿En el banco?"><span class="cd-clase">
                      <i class="pi" [class.pi-exclamation-circle]="c.clase === 'falta_depositar'" [class.pi-link]="c.clase === 'falta_ligar'" [class.pi-question-circle]="c.clase === 'no_se_sabe' || c.clase === 'otro'"
                         [class.pi-check]="c.clase === 'en_banco'" aria-hidden="true"></i> {{ etiquetaDe(c) }}</span></td>
                  </tr>
                </ng-template>
                <ng-template #footer>
                  <tr class="cd-total">
                    <td data-label="Fecha del pago" colspan="7">Total de lo que ves</td>
                    <td class="comm-num" data-label="Importe con impuestos">{{ pesos(totalVisible().monto) }}<span class="cd-sub">{{ plural(totalVisible().cobros, 'cobro', 'cobros') }}</span></td>
                    <td></td>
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
            <dt>¿En el banco?</dt><dd>{{ etiquetaDe(c) }}</dd>
            <dt>Importe</dt><dd>{{ pesos(c.monto) }} con impuestos</dd>
            <dt>Fecha del pago</dt><dd>{{ fecha(c.fecha) }} · hace {{ plural(c.dias, 'día', 'días') }}@if (c.antes_del_rango) { <span class="cd-antes">antes del periodo</span> }</dd>
            <dt>Fecha del documento</dt><dd>{{ fecha(c.fecha_documento) }}</dd>
            <dt>Sucursal</dt><dd>{{ c.sucursal_nombre }}</dd>
            <dt>Cliente</dt><dd>{{ c.cliente_nombre ?? 'Sin nombre' }} · {{ c.cliente_code ?? 'sin clave' }}</dd>
            <dt>Vendedor</dt><dd>{{ c.vendedor_nombre ?? 'Sin vendedor' }}</dd>
            <dt>Cuenta</dt><dd>{{ c.cuenta_txt }}@if (c.libro_hasta) { <span class="cd-sub">estado de cuenta hasta el {{ fecha(c.libro_hasta) }}</span> }</dd>
          </dl>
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
    .cd-suc { margin-bottom: var(--sp-3); overflow-x: auto; }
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

  protected readonly pesos = pesos;
  protected readonly plural = plural;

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
  readonly q = signal('');
  readonly sel = signal<Fila | null>(null);

  /** El universo de toda la pantalla, con lo que la tabla necesita para ordenar (el nombre de la sucursal y el de la cuenta). */
  readonly cobros = computed<Fila[]>(() => (this.resp()?.cobros ?? []).map((c) => ({
    ...c, llave: `${c.sucursal}|${c.folio}`, sucursal_nombre: warehouseName(c.sucursal),
    cuenta_txt: c.cuenta_nombre ?? c.cuenta_bancos ?? c.cuenta ?? 'Sin cuenta',
  })));
  readonly opcionesSuc = computed(() => opcionesSucursal(this.cobros()));
  /** Lo que se ve con la sucursal elegida, de todas las clases: de aquí salen la respuesta y la tira (hallazgo 2). */
  readonly deLaSucursal = computed(() => filtrar(this.cobros(), { clase: 'todos', sucursal: this.sucursal() }));
  readonly resumen = computed(() => resumir(this.deLaSucursal()));
  readonly filtrados = computed(() => filtrar(this.cobros(), { clase: this.clase(), sucursal: this.sucursal() }));
  readonly visibles = computed(() => filtrarPorBusqueda(this.filtrados(), this.q(), camposBuscables));
  readonly totalVisible = computed(() => sumar(this.visibles()));

  readonly titular = computed(() => {
    const r = this.resp();
    return r ? veredicto(this.resumen(), r.desde, r.hoy) : '';
  });
  readonly universoTxt = computed(() => {
    const r = this.resp();
    return r ? universo(r, this.sucursal()) : '';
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
    const items: MetricStripItem[] = [
      { label: 'Falta depositar', value: s.falta_depositar.cobros, format: 'number', tone: s.falta_depositar.cobros ? 'bad' : 'default',
        sub: subDeClase(s.falta_depositar, s.antes.falta_depositar, desde, hoy), drill: 'falta_depositar', drillLabel: 'Ver los cobros que falta depositar' },
      { label: 'Falta ligar', value: s.falta_ligar.cobros, format: 'number',
        sub: subDeClase(s.falta_ligar, s.antes.falta_ligar, desde, hoy), drill: 'falta_ligar', drillLabel: 'Ver los cobros que falta ligar' },
      { label: 'Todavía no se sabe', value: s.no_se_sabe.cobros, format: 'number',
        sub: subDeClase(s.no_se_sabe, s.antes.no_se_sabe, desde, hoy), drill: 'no_se_sabe', drillLabel: 'Ver los cobros que todavía no se saben' },
      { label: 'En el banco', value: s.en_banco.cobros, format: 'number',
        sub: `${pesos(s.en_banco.monto)} con impuestos · del periodo`, drill: 'en_banco', drillLabel: 'Ver los cobros que ya están en el banco' },
    ];
    if (s.otro.cobros) {
      items.push({ label: 'Sin cuenta de banco', value: s.otro.cobros, format: 'number',
        sub: `${pesos(s.otro.monto)} con impuestos`, drill: 'otro', drillLabel: 'Ver los cobros sin cuenta de banco' });
    }
    return items;
  });

  readonly tituloLista = computed(() => {
    const c = this.clase();
    const suc = this.sucursal();
    const base = c === 'todos' ? 'Todos los cobros' : ETIQUETA_CLASE[c];
    return suc ? `${base} · ${warehouseName(suc)}` : base;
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
    if (p.desde || p.hasta) this.rangoSel.set([fechaDeIso(p.desde ?? p.hasta), fechaDeIso(p.hasta)].filter((x): x is Date => !!x));
    this.destroyRef.onDestroy(() => this.carga?.unsubscribe());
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

  ponerSucursal(s: string): void {
    this.sucursal.set(s || null);
    this.guardarEnDireccion();
  }

  ponerQ(v: string): void {
    this.q.set(v ?? '');
    this.guardarEnDireccion();
  }

  /** Quita la sucursal y la búsqueda; la tarjeta elegida se cambia en la tira. */
  limpiar(): void {
    this.sucursal.set(null);
    this.q.set('');
    this.guardarEnDireccion();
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

  protected etiquetaDe(c: DepositoCobro): string { return ETIQUETA_CLASE[c.clase]; }
  protected fecha(iso: string | null): string { return fechaCorta(iso, this.resp()?.hoy); }
  protected aviso(c: DepositosRespuesta['cuentas_sin_descarga'][number]): string {
    return avisoDeCuenta(c, nombreDeCuenta(c.cuenta_bancos, this.cobros()), this.resp()?.hoy ?? '');
  }
  protected porque(c: DepositoCobro): string { return explicacion(c, this.resp()?.hoy ?? ''); }

  private guardarEnDireccion(): void {
    const p = new URLSearchParams(aParametros({ desde: this.desde(), hasta: this.hasta(), clase: this.clase(), sucursal: this.sucursal(), q: this.q() }));
    this.location.replaceState(this.location.path().split('?')[0], p.toString());
  }

  /** Exporta lo que se ve: con el filtro, la búsqueda y el orden de la lista, y dice qué renglones son de antes del periodo. */
  async exportar(): Promise<void> {
    const r = this.resp();
    if (!r) return;
    await exportXlsx(`depositos-${r.desde}-${r.hasta}`, [{
      name: 'Depósitos',
      title: `${this.tituloLista()} — pagos del ${fechaCorta(r.desde, r.hoy)} al ${fechaCorta(r.hasta, r.hoy)} y lo de antes `
        + `(desde el ${fechaCorta(r.conciliacion_desde, r.hoy)}) que sigue sin estar en el banco; importes con impuestos`,
      rows: this.visibles(),
      cols: [
        { header: 'Fecha del pago', get: (c: Fila) => c.fecha, type: 'date' },
        { header: 'Antes del periodo', get: (c: Fila) => (c.antes_del_rango ? 'Sí' : 'No') },
        { header: 'Días desde el pago', get: (c: Fila) => c.dias, type: 'int' },
        { header: 'Sucursal', get: (c: Fila) => c.sucursal_nombre },
        { header: 'Cliente', get: (c: Fila) => c.cliente_nombre ?? '' },
        { header: 'Clave del cliente', get: (c: Fila) => c.cliente_code ?? '' },
        { header: 'Vendedor', get: (c: Fila) => c.vendedor_nombre ?? '' },
        { header: 'Folio del cobro', get: (c: Fila) => c.folio },
        { header: 'Cuenta', get: (c: Fila) => c.cuenta_txt },
        { header: 'Estado de cuenta hasta', get: (c: Fila) => c.libro_hasta ?? '', type: 'date' },
        { header: 'Importe con impuestos', get: (c: Fila) => Number(c.monto), type: 'money', total: true },
        { header: '¿En el banco?', get: (c: Fila) => ETIQUETA_CLASE[c.clase] },
      ],
    }]);
  }
}
