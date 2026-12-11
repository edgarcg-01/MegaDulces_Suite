import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import type { DepositoEfectivoDto, EfectivoTiendaDto } from '@megadulces/contracts';

import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent } from '../../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../../shared/components/side-peek/side-peek.component';
import { SegmentedComponent } from '../../../../shared/components/segmented/segmented.component';
import { ContextHelpComponent } from '../../../../shared/context-help/context-help.component';
import { EfectivoTiendaApi } from '../../efectivo-tienda.service';
import { rangoDelPeriodo } from './bancos-terminal';
import {
  cifras, diaCorto, diaEnPalabras, diasQueNoCuadran, filasDepositos, respuesta, sucursal, testigoEnPalabras, testigosQueNoCoinciden,
  vistaPorDefecto, type VistaEfectivo,
} from './bancos-efectivo';
import { dmy } from './bancos-shared';
import { BANCOS_STYLES } from './bancos.styles';

/**
 * `[CB.132.1]` Bancos › Contra Kepler › **Efectivo de tienda**: ¿a qué venta de tienda pertenece cada depósito en efectivo?
 *
 * Ficha: FASE_CB_ANEXO_EFECTIVO_DE_TIENDA_2026-12-09.md §8. Tipo `lista`: arriba el universo (los depósitos en efectivo
 * del mes) y cuántos traen la referencia de la tienda; luego lo que no cuadra (días contra su arqueo, cobros de la tienda
 * que dicen otro día); abajo los depósitos. Sólo lee: no hay botón, la Suite no escribe en Kepler desde aquí.
 */
@Component({
  selector: 'bancos-efectivo',
  standalone: true,
  imports: [CurrencyPipe, FormsModule, TableModule, InputTextModule, IconFieldModule, InputIconModule, LoadStateComponent, FreshnessPillComponent,
    MetricStripComponent, SidePeekComponent, SegmentedComponent, ContextHelpComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-load-state [loading]="loading()" [error]="error()" (retry)="cargar()"
                    [isEmpty]="!!data() && !data()!.resumen.depositos"
                    emptyTitle="El banco no muestra depósitos en efectivo en este mes"
                    emptyHint="Salen de la descarga del banco: si falta un mes de alguna cuenta, súbelo en Estados de cuenta.">
      @if (data(); as d) {
        <section class="ef-head" aria-labelledby="ef-titulo">
          <h3 id="ef-titulo" class="ef-q">Efectivo de las tiendas <app-context-help topic="bancos_efectivo_tienda" /></h3>
          <p class="ef-primary">{{ lectura() }}</p>
          <p class="ef-secondary muted">
            <app-freshness-pill measures="fetch" [since]="leidoEn()" label="leído" [staleAfterSec]="900" />
          </p>
        </section>

        @if (noCuadran().length || noCoinciden().length) {
          <section class="ef-mal" aria-labelledby="ef-mal-t">
            <h4 id="ef-mal-t" class="fb-card-title">No cuadra <span class="muted">· {{ noCuadran().length + noCoinciden().length }}</span></h4>
            <ul class="ef-lista">
              @for (x of noCuadran(); track x.sucursal + x.dia_venta) {
                <li class="ef-item">
                  <span class="ef-item-c">{{ suc(x.sucursal) }}</span>
                  <span class="ef-item-d mono">venta {{ dc(x.dia_venta) }}</span>
                  <span class="ef-item-i mono">{{ x.depositado | currency:'MXN':'symbol-narrow':'1.2-2' }} depositado con impuestos</span>
                  <span class="ef-item-m">{{ dia(x).texto }}{{ x.efectivo_arqueo !== null ? ' · arqueo ' + dinero(x.efectivo_arqueo) : '' }}</span>
                </li>
              }
              @for (x of noCoinciden(); track x.renglon_banco) {
                <li class="ef-item">
                  <span class="ef-item-c">{{ suc(x.llave!.sucursal) }}</span>
                  <span class="ef-item-d mono">venta {{ dc(x.llave!.dia_venta) }}</span>
                  <span class="ef-item-i mono">{{ x.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                  <span class="ef-item-m">{{ testigo(x).texto }}</span>
                  <button type="button" class="p-button p-button-text p-button-sm ef-ver" (click)="sel.set(x)"
                          [attr.aria-label]="'Ver el depósito del ' + dc(x.fecha_banco) + ' de ' + suc(x.llave!.sucursal)">Ver</button>
                </li>
              }
            </ul>
          </section>
        }

        <app-metric-strip [items]="lasCifras()" density="compact" ariaLabel="Depósitos en efectivo del mes" [selected]="vista()" (drill)="elegida.set($any($event))" />

        <section class="ef-sec" aria-labelledby="ef-lista-t">
          <h4 id="ef-lista-t" class="fb-card-title">{{ vista() === 'con_llave' ? 'Con la referencia de la tienda' : 'Sin referencia' }}
            <span class="muted">· {{ filas().length }}</span></h4>
          <div class="ef-barra">
            <app-segmented [options]="opciones()" [value]="vista()" ariaLabel="Qué ver" (valueChange)="elegida.set($any($event))" />
            <p-iconfield class="ef-buscar">
              <p-inputicon class="pi pi-search" />
              <input pInputText type="search" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" enterkeyhint="search" autocomplete="off"
                     placeholder="Sucursal, banco, importe o fecha" aria-label="Buscar depósitos en efectivo" />
            </p-iconfield>
          </div>
          <div class="card-premium card-flat fb-tablewrap dt-scope">
            <p-table [value]="filas()" dataKey="renglon_banco" size="small" class="surf-table surf-table--plain dt-stack" [rowHover]="true"
                     [paginator]="filas().length > 50" [rows]="50">
              <ng-template #header>
                <tr>
                  <th class="col-w6">Fecha</th><th class="col-w8">Cuenta</th><th class="col-w6">Por</th>
                  <th class="comm-num col-w8">Importe con impuestos</th>
                  @if (vista() === 'con_llave') { <th class="col-w8">Sucursal</th><th class="col-w6">Venta</th><th>Cobro de la tienda</th> }
                  @else { <th>Concepto del banco</th> }
                </tr>
              </ng-template>
              <ng-template #body let-x>
                <tr class="fb-row-click" tabindex="0" [attr.aria-label]="'Ver el depósito del ' + dc(x.fecha_banco)"
                    (click)="sel.set(x)" (keyup.enter)="sel.set(x)">
                  <td data-label="Fecha" class="mono">{{ dc(x.fecha_banco) }}</td>
                  <td data-label="Cuenta">{{ x.banco }} {{ x.cuenta }}</td>
                  <td data-label="Por">{{ canal(x) }}</td>
                  <td data-label="Importe con impuestos" class="comm-num">{{ x.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                  @if (vista() === 'con_llave') {
                    <td data-label="Sucursal">{{ suc(x.llave.sucursal) }}</td>
                    <td data-label="Venta" class="mono">{{ dc(x.llave.dia_venta) }}</td>
                    <td data-label="Cobro de la tienda" class="ef-estado" [attr.data-tono]="testigo(x).tono">
                      <i class="pi" aria-hidden="true" [class.pi-check-circle]="testigo(x).tono === 'ok'" [class.pi-exclamation-triangle]="testigo(x).tono === 'bad'"
                         [class.pi-clock]="testigo(x).tono === 'muted'"></i> {{ testigo(x).texto }}
                    </td>
                  } @else {
                    <td data-label="Concepto del banco" class="ef-evid">{{ x.concepto }}</td>
                  }
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td [attr.colspan]="vista() === 'con_llave' ? 7 : 5"><div class="surf-empty"><p>{{ vacio() }}</p></div></td></tr>
              </ng-template>
            </p-table>
          </div>
        </section>
      }
    </app-load-state>

    <app-side-peek [open]="!!sel()" (openChange)="$event || sel.set(null)" [title]="tituloPanel()" [subtitle]="subtituloPanel()">
      @if (sel(); as x) {
        <dl class="ef-dl">
          <dt>Depósito del banco</dt><dd class="mono">{{ dl(x.fecha_banco) }} · {{ x.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</dd>
          <dt>Cuenta</dt><dd>{{ x.banco }} {{ x.cuenta }} · {{ canal(x) }}</dd>
          <dt>Concepto del banco</dt><dd class="mono">{{ x.concepto }}</dd>
          @if (x.llave) {
            <dt>Referencia</dt><dd class="mono">{{ x.llave.texto }}</dd>
            <dt>Sucursal</dt><dd>{{ suc(x.llave.sucursal) }}</dd>
            <dt>Día de venta</dt><dd class="mono">{{ dl(x.llave.dia_venta) }}</dd>
            <dt>Cobro de la tienda</dt><dd>{{ testigo(x).texto }}</dd>
            @if (x.testigo) {
              <dt>En Kepler</dt><dd class="mono">U-A-5 {{ x.testigo.folio }} de {{ suc(x.testigo.sucursal) }} · cortes de venta {{ diasDe(x) }}</dd>
            }
          } @else {
            <dt>Referencia</dt><dd class="muted">Sin referencia de tienda</dd>
          }
        </dl>
      }
    </app-side-peek>
  `,
  styles: [BANCOS_STYLES, `
    :host { display: block; container-type: inline-size; }
    .ef-head { margin-bottom: var(--sp-3); }
    .ef-q { margin: 0 0 var(--sp-1); font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); display: flex; align-items: center; gap: var(--sp-1); }
    .ef-primary { margin: 0; font-size: var(--fs-xl); font-weight: 700; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .ef-secondary { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1); }
    .ef-mal { border: 1px solid var(--bad-fg); border-radius: var(--r-md); padding: var(--sp-3); margin-bottom: var(--sp-3); }
    .ef-lista { list-style: none; margin: var(--sp-2) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    /* El color no es el único portador: lo que no cuadra va escrito en el renglón. */
    .ef-item { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-3); font-size: var(--fs-sm);
               border-left: 2px solid var(--bad-fg); padding-left: var(--sp-2); }
    .ef-item-c { font-weight: 600; color: var(--text-main); }
    .ef-item-d { color: var(--text-muted); }
    .ef-item-i { font-variant-numeric: tabular-nums; }
    .ef-item-m { color: var(--text-muted); flex: 1 1 16rem; }
    .ef-sec { margin-top: var(--sp-4); }
    .ef-barra { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); margin-bottom: var(--sp-2); }
    .ef-buscar { flex: 0 1 22rem; min-width: 0; }
    .ef-buscar input { width: 100%; }
    .ef-evid { font-size: var(--fs-sm); color: var(--text-muted); word-break: break-word; }
    .ef-estado { font-size: var(--fs-sm); }
    .ef-estado[data-tono="ok"] i { color: var(--ok-fg); }
    .ef-estado[data-tono="bad"] i { color: var(--bad-fg); }
    .ef-dl { display: grid; grid-template-columns: minmax(8rem, auto) 1fr; gap: var(--sp-1) var(--sp-3); margin: 0 0 var(--sp-3); font-size: var(--fs-sm); }
    .ef-dl dt { color: var(--text-muted); }
    .ef-dl dd { margin: 0; word-break: break-word; }
    @media (pointer: coarse) {
      .ef-ver { min-height: var(--tap-min); }
    }
  `],
})
export class BancosEfectivoComponent {
  private readonly api = inject(EfectivoTiendaApi);
  private readonly destroyRef = inject(DestroyRef);

  /** El periodo de Bancos, `YYYY-MM`. */
  readonly periodo = input<string>('');

  readonly data = signal<EfectivoTiendaDto | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly leidoEn = signal<Date | null>(null);
  readonly elegida = signal<VistaEfectivo | null>(null);
  readonly busqueda = signal('');
  readonly sel = signal<DepositoEfectivoDto | null>(null);

  readonly vista = computed<VistaEfectivo>(() => { const d = this.data(); return this.elegida() ?? (d ? vistaPorDefecto(d) : 'sin_llave'); });
  readonly lectura = computed(() => { const d = this.data(); return d ? respuesta(d) : ''; });
  readonly noCuadran = computed(() => { const d = this.data(); return d ? diasQueNoCuadran(d) : []; });
  readonly noCoinciden = computed(() => { const d = this.data(); return d ? testigosQueNoCoinciden(d) : []; });
  readonly lasCifras = computed(() => { const d = this.data(); return d ? cifras(d) : []; });
  readonly filas = computed(() => { const d = this.data(); return d ? filasDepositos(d, this.vista(), this.busqueda()) : []; });
  readonly opciones = computed(() => {
    const r = this.data()?.resumen;
    return [
      { label: 'Con referencia', value: 'con_llave', count: r?.con_llave ?? 0 },
      { label: 'Sin referencia', value: 'sin_llave', count: r ? r.depositos - r.con_llave : 0 },
    ];
  });
  readonly vacio = computed(() => {
    if (this.busqueda().trim()) return 'Nada con esa búsqueda.';
    return this.vista() === 'con_llave' ? 'Ningún depósito del mes trae la referencia de la tienda.' : 'Todos los depósitos del mes traen la referencia.';
  });
  readonly tituloPanel = computed(() => {
    const x = this.sel();
    if (!x) return 'Depósito en efectivo';
    return x.llave ? `${this.suc(x.llave.sucursal)} · venta del ${this.dl(x.llave.dia_venta)}` : `Depósito del ${this.dl(x.fecha_banco)}`;
  });
  readonly subtituloPanel = computed(() => {
    const x = this.sel();
    return x ? `${this.dinero(x.importe_con_impuestos)} con impuestos · ${x.banco}` : '';
  });

  constructor() {
    effect(() => { if (/^\d{4}-\d{2}$/.test(this.periodo())) this.cargar(); });
  }

  cargar(): void {
    const rango = rangoDelPeriodo(this.periodo(), new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date()));
    if (!rango) return;
    this.loading.set(true);
    this.error.set(null);
    this.api.leer(rango.desde, rango.hasta).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.data.set(d); this.leidoEn.set(new Date()); this.loading.set(false); },
      error: () => { this.error.set('No se pudieron leer los depósitos en efectivo.'); this.loading.set(false); },
    });
  }

  suc(c: string): string { return sucursal(c); }
  dc(f: string): string { return diaCorto(f); }
  dl(f: string): string { return dmy(f); }
  testigo(x: DepositoEfectivoDto) { return testigoEnPalabras(x); }
  dia(x: EfectivoTiendaDto['dias'][number]) { return diaEnPalabras(x); }
  canal(x: DepositoEfectivoDto): string { return x.canal === 'practicaja' ? 'Practicaja' : x.canal === 'cajero' ? 'Cajero' : 'Ventanilla'; }
  diasDe(x: DepositoEfectivoDto): string { return x.testigo?.dias_venta.map(diaCorto).join(', ') || '—'; }
  dinero(n: number): string { return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n); }
}
