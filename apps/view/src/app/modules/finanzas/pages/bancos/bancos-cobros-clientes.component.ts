import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import type { CobroClienteDto, CobrosClientesDto } from '@megadulces/contracts';

import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent } from '../../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../../shared/components/side-peek/side-peek.component';
import { SegmentedComponent } from '../../../../shared/components/segmented/segmented.component';
import { ContextHelpComponent } from '../../../../shared/context-help/context-help.component';
import { CobrosClientesApi } from '../../cobros-clientes.service';
import { rangoDelPeriodo } from './bancos-terminal';
import {
  MOTIVO, cifras, clienteEnPalabras, diaCorto, filas, formaDePago, noCoinciden, porEnPalabras, respuesta, sinReferenciaEnPalabras, sucursal,
  testigoEnPalabras, vistaPorDefecto, type VistaCobros,
} from './bancos-cobros-clientes';
import { dmy } from './bancos-shared';
import { BANCOS_STYLES } from './bancos.styles';

/**
 * `[CAU.1.4]` Bancos › Contra Kepler › **Cobros de clientes**: ¿qué depósitos de clientes podría registrar la Suite
 * sola, y lo registró igual la persona en Kepler?
 *
 * Ficha: FASE_CC_COMPROBANTES_COBRANZA.md «CC.38 · La pantalla» y FASE_CAU_COBRANZA_AUTOMATICA.md R1. En R1 es tipo
 * `lista` (la semana EN SOMBRA, CAU.1.5): arriba la lectura y lo que Kepler registró distinto; luego los listos y los
 * que van a mano. Sólo lee: no hay botón de registrar hasta CAU.1.3, con su interruptor y su permiso.
 */
@Component({
  selector: 'bancos-cobros-clientes',
  standalone: true,
  imports: [CurrencyPipe, RouterLink, FormsModule, TableModule, InputTextModule, IconFieldModule, InputIconModule, LoadStateComponent,
    FreshnessPillComponent, MetricStripComponent, SidePeekComponent, SegmentedComponent, ContextHelpComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-load-state [loading]="loading()" [error]="error()" (retry)="cargar()"
                    [isEmpty]="!!data() && !data()!.depositos"
                    emptyTitle="El banco no muestra depósitos en este periodo"
                    emptyHint="Salen de la descarga del banco: si falta un mes de alguna cuenta, súbelo en Estados de cuenta.">
      @if (data(); as d) {
        <section class="cc-head" aria-labelledby="cc-titulo">
          <h3 id="cc-titulo" class="cc-q">Cobros de clientes <app-context-help topic="bancos_cobros_clientes" /></h3>
          <p class="cc-primary">{{ lectura() }}</p>
          <p class="cc-secondary muted">
            Sólo muestra lo que la Suite registraría: todavía no registra nada.
            <app-freshness-pill measures="data" [since]="carteraAl()" label="saldos" [staleAfterSec]="86400" />
            <app-freshness-pill measures="fetch" [since]="leidoEn()" label="leído" [staleAfterSec]="900" />
          </p>
          @if (sinRef()) { <p class="cc-secondary muted">{{ sinRef() }}</p> }
        </section>

        @if (distintos().length) {
          <section class="cc-mal" aria-labelledby="cc-mal-t">
            <h4 id="cc-mal-t" class="fb-card-title">Kepler dice otra cosa <span class="muted">· {{ distintos().length }}</span></h4>
            <ul class="cc-lista">
              @for (x of distintos(); track x.renglon_banco) {
                <li class="cc-item">
                  <span class="cc-item-c">{{ cliente(x) }}</span>
                  <span class="cc-item-d mono">{{ dc(x.fecha_banco) }}</span>
                  <span class="cc-item-i mono">{{ x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</span>
                  <span class="cc-item-m">La Suite: factura {{ x.factura?.folio }} · {{ testigo(x).texto }}</span>
                  <button type="button" class="p-button p-button-text p-button-sm cc-ver" (click)="sel.set(x)"
                          [attr.aria-label]="'Ver el depósito del ' + dc(x.fecha_banco) + ' de ' + cliente(x)">Ver</button>
                </li>
              }
            </ul>
          </section>
        }

        <app-metric-strip [items]="lasCifras()" density="compact" ariaLabel="Depósitos de clientes del periodo" [selected]="vista()" (drill)="elegida.set($any($event))" />

        <section class="cc-sec" aria-labelledby="cc-lista-t">
          <h4 id="cc-lista-t" class="fb-card-title">{{ vista() === 'lista' ? 'Se registrarían solos' : 'A mano' }}
            <span class="muted">· {{ lasFilas().length }}</span></h4>
          <div class="cc-barra">
            <app-segmented [options]="opciones()" [value]="vista()" ariaLabel="Qué ver" (valueChange)="elegida.set($any($event))" />
            <p-iconfield class="cc-buscar">
              <p-inputicon class="pi pi-search" />
              <input pInputText type="search" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" enterkeyhint="search" autocomplete="off"
                     placeholder="Cliente, importe, fecha o folio" aria-label="Buscar depósitos de clientes" />
            </p-iconfield>
          </div>
          <div class="card-premium card-flat fb-tablewrap dt-scope">
            <p-table [value]="lasFilas()" dataKey="renglon_banco" size="small" class="surf-table surf-table--plain dt-stack" [rowHover]="true"
                     [paginator]="lasFilas().length > 50" [rows]="50">
              <ng-template #header>
                <tr>
                  <th class="col-w6">Fecha</th>
                  @if (vista() === 'lista') {
                    <th>Cliente</th><th class="comm-num col-w8">Importe con impuestos</th><th class="col-w8">Factura</th>
                    <th class="col-w8">Pago</th><th>En Kepler</th>
                  } @else {
                    <th class="comm-num col-w8">Importe con impuestos</th><th>Por qué va a mano</th><th>Cliente que se leyó</th>
                  }
                </tr>
              </ng-template>
              <ng-template #body let-x>
                <tr class="fb-row-click" tabindex="0" [attr.aria-label]="'Ver el depósito del ' + dc(x.fecha_banco)"
                    (click)="sel.set(x)" (keyup.enter)="sel.set(x)">
                  <td data-label="Fecha" class="mono">{{ dc(x.fecha_banco) }}</td>
                  @if (vista() === 'lista') {
                    <td data-label="Cliente">{{ cliente(x) }} <span class="muted">· {{ suc(x.sucursal) }}</span></td>
                    <td data-label="Importe con impuestos" class="comm-num">{{ x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                    <td data-label="Factura" class="mono">{{ x.factura?.folio }}</td>
                    <td data-label="Pago">{{ forma(x.forma_pago) }}</td>
                    <td data-label="En Kepler" class="cc-estado" [attr.data-tono]="testigo(x).tono">
                      <i class="pi" aria-hidden="true" [class.pi-check-circle]="testigo(x).tono === 'ok'" [class.pi-exclamation-triangle]="testigo(x).tono === 'bad'"
                         [class.pi-clock]="testigo(x).tono === 'muted'"></i> {{ testigo(x).texto }}
                    </td>
                  } @else {
                    <td data-label="Importe con impuestos" class="comm-num">{{ x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                    <td data-label="Por qué va a mano">{{ motivo(x) }}</td>
                    <td data-label="Cliente que se leyó">{{ cuentas(x) }}</td>
                  }
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td [attr.colspan]="vista() === 'lista' ? 6 : 4"><div class="surf-empty"><p>{{ vacio() }}</p></div></td></tr>
              </ng-template>
            </p-table>
          </div>
        </section>
      }
    </app-load-state>

    <app-side-peek [open]="!!sel()" (openChange)="$event || sel.set(null)" [title]="tituloPanel()" [subtitle]="subtituloPanel()">
      @if (sel(); as x) {
        <dl class="cc-dl">
          <dt>Depósito del banco</dt><dd class="mono">{{ dl(x.fecha_banco) }} · {{ x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</dd>
          <dt>Lo que se leyó del banco</dt><dd class="mono">{{ x.evidencia || '—' }}</dd>
          @if (x.estado === 'lista') {
            <dt>Cliente</dt><dd>{{ cliente(x) }} · {{ suc(x.sucursal) }} <span class="muted">({{ x.cliente }}, {{ por(x) }})</span></dd>
            <dt>Factura que salda</dt><dd class="mono">{{ x.factura?.folio }} · debía {{ x.factura?.saldo | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos ese día</dd>
            <dt>Forma de pago</dt><dd>{{ forma(x.forma_pago) }}</dd>
            <dt>En Kepler</dt><dd>{{ testigo(x).texto }}</dd>
            @if (x.cobro_kepler; as k) {
              <dt>Cobro de la persona</dt>
              <dd class="mono">{{ k.folio }} de {{ suc(k.sucursal) }} · cliente {{ k.cliente }} · {{ k.total | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos ·
                pagado {{ dl(k.fecha_pago) }} · {{ forma(k.forma_pago) }} · facturas {{ k.facturas.join(', ') || '—' }}</dd>
            }
          } @else {
            <dt>Por qué va a mano</dt><dd>{{ motivo(x) }}</dd>
            <dt>Cliente que se leyó</dt><dd>{{ cuentas(x) || '—' }}</dd>
          }
        </dl>
        @if (x.sucursal && x.cliente) {
          <a class="p-button p-button-text p-button-sm" [routerLink]="['/finanzas/cartera']" [queryParams]="{ suc: x.sucursal, cliente: x.cliente }">
            Ver la cartera del cliente
          </a>
        }
      }
    </app-side-peek>
  `,
  styles: [BANCOS_STYLES, `
    :host { display: block; container-type: inline-size; }
    .cc-head { margin-bottom: var(--sp-3); }
    .cc-q { margin: 0 0 var(--sp-1); font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); display: flex; align-items: center; gap: var(--sp-1); }
    .cc-primary { margin: 0; font-size: var(--fs-xl); font-weight: 700; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .cc-secondary { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1); }
    .cc-mal { border: 1px solid var(--bad-fg); border-radius: var(--r-md); padding: var(--sp-3); margin-bottom: var(--sp-3); }
    .cc-lista { list-style: none; margin: var(--sp-2) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    /* El color no es el único portador: lo que Kepler dice distinto va escrito en el renglón. */
    .cc-item { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-3); font-size: var(--fs-sm);
               border-left: 2px solid var(--bad-fg); padding-left: var(--sp-2); }
    .cc-item-c { font-weight: 600; color: var(--text-main); }
    .cc-item-d { color: var(--text-muted); }
    .cc-item-i { font-variant-numeric: tabular-nums; }
    .cc-item-m { color: var(--text-muted); flex: 1 1 16rem; }
    .cc-sec { margin-top: var(--sp-4); }
    .cc-barra { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); margin-bottom: var(--sp-2); }
    .cc-buscar { flex: 0 1 22rem; min-width: 0; }
    .cc-buscar input { width: 100%; }
    .cc-estado { font-size: var(--fs-sm); }
    .cc-estado[data-tono="ok"] i { color: var(--ok-fg); }
    .cc-estado[data-tono="bad"] i { color: var(--bad-fg); }
    .cc-dl { display: grid; grid-template-columns: minmax(8rem, auto) 1fr; gap: var(--sp-1) var(--sp-3); margin: 0 0 var(--sp-3); font-size: var(--fs-sm); }
    .cc-dl dt { color: var(--text-muted); }
    .cc-dl dd { margin: 0; word-break: break-word; }
    @media (pointer: coarse) {
      .cc-ver { min-height: var(--tap-min); }
    }
  `],
})
export class BancosCobrosClientesComponent {
  private readonly api = inject(CobrosClientesApi);
  private readonly destroyRef = inject(DestroyRef);

  /** El periodo de Bancos, `YYYY-MM`. */
  readonly periodo = input<string>('');

  readonly data = signal<CobrosClientesDto | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly leidoEn = signal<Date | null>(null);
  readonly elegida = signal<VistaCobros | null>(null);
  readonly busqueda = signal('');
  readonly sel = signal<CobroClienteDto | null>(null);

  readonly vista = computed<VistaCobros>(() => { const d = this.data(); return this.elegida() ?? (d ? vistaPorDefecto(d) : 'lista'); });
  readonly lectura = computed(() => { const d = this.data(); return d ? respuesta(d) : ''; });
  readonly sinRef = computed(() => { const d = this.data(); return d ? sinReferenciaEnPalabras(d) : ''; });
  readonly distintos = computed(() => { const d = this.data(); return d ? noCoinciden(d) : []; });
  readonly lasCifras = computed(() => { const d = this.data(); return d ? cifras(d) : []; });
  readonly lasFilas = computed(() => { const d = this.data(); return d ? filas(d, this.vista(), this.busqueda()) : []; });
  /** La edad de los saldos (la cartera de la que sale «debía ese día»): hora de México, sin zona en el dato. */
  readonly carteraAl = computed(() => { const s = this.data()?.cartera_al; return s ? new Date(s + ':00-06:00') : null; });
  readonly opciones = computed(() => {
    const d = this.data();
    return [
      { label: 'Se registrarían solos', value: 'lista', count: d?.resumen.listas ?? 0 },
      { label: 'A mano', value: 'a_mano', count: d ? d.renglones.filter((x) => x.estado === 'a_mano').length : 0 },
    ];
  });
  readonly vacio = computed(() => {
    if (this.busqueda().trim()) return 'Nada con esa búsqueda.';
    return this.vista() === 'lista' ? 'Ningún depósito del periodo se registraría solo.' : 'Ningún depósito con clave o RFC va a mano.';
  });
  readonly tituloPanel = computed(() => { const x = this.sel(); return x ? this.cliente(x) : 'Depósito de cliente'; });
  readonly subtituloPanel = computed(() => {
    const x = this.sel();
    return x ? `${this.dinero(x.importe)} con impuestos · ${this.dl(x.fecha_banco)}` : '';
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
      error: () => { this.error.set('No se pudieron leer los depósitos de clientes.'); this.loading.set(false); },
    });
  }

  suc(c: string | null): string { return c ? sucursal(c) : '—'; }
  dc(f: string): string { return diaCorto(f); }
  dl(f: string): string { return dmy(f); }
  cliente(x: CobroClienteDto): string { return clienteEnPalabras(x); }
  por(x: CobroClienteDto): string { return porEnPalabras(x); }
  forma(f: string | null): string { return formaDePago(f); }
  testigo(x: CobroClienteDto) { return testigoEnPalabras(x); }
  motivo(x: CobroClienteDto): string { return x.motivo ? MOTIVO[x.motivo] : '—'; }
  cuentas(x: CobroClienteDto): string {
    return x.cuentas.map((c) => `${c.nombre ?? 'Cliente ' + c.cliente} · ${sucursal(c.sucursal)}`).join('; ');
  }
  dinero(n: number): string { return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n); }
}
