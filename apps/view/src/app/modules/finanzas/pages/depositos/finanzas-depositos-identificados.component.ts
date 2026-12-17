import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { ToastModule } from 'primeng/toast';
import type { Subscription } from 'rxjs';
import { compareWarehouseCodes, warehouseName } from '@megadulces/contracts';
import type { ColaDeDeposito, DepositoIdentificadoDto, DepositosIdentificadosDto, EstadoEnKepler, RespuestaDePersona } from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';

import type { HasUnsavedChanges } from '../../../../core/guards/unsaved-changes.guard';
import { FreshnessPillComponent } from '../../../../shared/components/freshness-pill/freshness-pill.component';
import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../../shared/components/metric-strip/metric-strip.component';
import { PageTabsComponent } from '../../../../shared/components/page-tabs/page-tabs.component';
import { SidePeekComponent } from '../../../../shared/components/side-peek/side-peek.component';
import { exportXlsx } from '../../../../shared/export/xlsx-export';
import { money } from '../../../../shared/util';
import { BANCOS_CONCILIACION_TABS } from '../../bancos-conciliacion-tabs';
import { DeQuienEsDepositoComponent } from '../../components/de-quien-es-deposito.component';
import { RangoDeLlegadaComponent, rangoDeLaUrl, type RangoDeLlegada } from '../../components/rango-de-llegada.component';
import { DepositosPorIdentificarApi } from '../../depositos-por-identificar.service';
import {
  FUENTES, LISTA_DE, buscables, comoSeSupo, cuentaDe, deQuienEs, diaCorto, diaDeLaVenta, enUnaLinea, lecturaDelPrimero, loDeKepler, noCoincide, periodo, plural, porQue, quienGano, sumar,
} from './depositos.ui';

interface Fila extends DepositoIdentificadoDto {
  cuenta_t: string; quien: string; detalle: string | null; sucursales: string[]; dia: string | null; dia_orden: string; como: string; kepler_t: string; estado: EstadoEnKepler; orden: number;
}

const ESTADOS: readonly { estado: EstadoEnKepler; rotulo: string }[] = [
  { estado: 'distinto', rotulo: 'No coinciden' }, { estado: 'falta', rotulo: 'Falta capturar' }, { estado: 'coincide', rotulo: 'Coinciden' }, { estado: 'capturado', rotulo: 'Sólo en Kepler' },
  { estado: 'sin_dato', rotulo: 'Sin dato' },
];
const estadoDe = (d: DepositoIdentificadoDto): EstadoEnKepler => (noCoincide(d) ? 'distinto' : d.en_kepler);

function filaDe(d: DepositoIdentificadoDto): Fila {
  const { quien, detalle } = deQuienEs(d.destino, d.cliente_nombre), x = d.destino, estado = estadoDe(d);
  return {
    ...d, cuenta_t: cuentaDe(d), quien, detalle, dia: diaDeLaVenta(x), como: comoSeSupo(d), kepler_t: loDeKepler(d), estado, orden: ESTADOS.findIndex((e) => e.estado === estado),
    sucursales: x?.tipo === 'tienda' ? x.partes.map((p) => p.sucursal) : x?.tipo === 'cliente' ? [x.sucursal] : [],
    dia_orden: x?.tipo === 'tienda' ? (x.partes.map((p) => p.dia_venta ?? '').sort().pop() || (x.dias_posibles[0] ?? '')) : '',
  };
}

/**
 * `[CSU.51]` R1 — **Depósitos identificados** (`/finanzas/depositos-identificados`), lista. Contesta *¿qué de lo identificado no
 * coincide con Kepler?*: primero eso, y cada renglón se puede corregir. Anexo FB de CSU §17.
 *
 * La tira cuenta los mismos depósitos que la tabla (los días, la búsqueda, la sucursal y la forma elegidos) y filtra por cómo
 * está cada uno en Kepler. ⛔ Corregir aquí no cambia Kepler: sólo lo que dice la Suite.
 */
@Component({
  selector: 'app-finanzas-depositos-identificados',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, ButtonModule, InputTextModule, SelectModule, TableModule, ToastModule, FreshnessPillComponent, LoadStateComponent, MetricStripComponent, PageTabsComponent,
    SidePeekComponent, DeQuienEsDepositoComponent, RangoDeLlegadaComponent],
  providers: [MessageService],
  template: `
    <p-toast />
    <div class="surf-page in">
      <header class="surf-page-head">
        <div class="surf-page-head-text"><h1>Depósitos identificados</h1></div>
        <div class="dp-cab">
          <a class="dp-link" routerLink="/finanzas/depositos-por-identificar" [queryParams]="mismosDias()">Ver por identificar</a>
          <app-freshness-pill measures="fetch" [since]="leidoEn()" />
          <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary dp-tap" [loading]="cargando()" (click)="cargar()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar</span></button>
        </div>
      </header>

      <app-page-tabs [tabs]="pestanas" />

      <div class="dp-resp">@if (respuesta(); as r) { <h2>{{ r.titulo }}</h2><p>{{ r.detalle }}</p> }</div>

      @if (filas().length) {
        <app-metric-strip [items]="tira()" [instant]="true" ariaLabel="Cómo están en Kepler" [selected]="estado() || null" (drill)="estado.set($any($event) === estado() ? '' : $any($event))" />
      }

      <section class="dp-bloque dt-scope" aria-label="Depósitos identificados">
        <div class="dp-filtros">
          <div class="dp-campo dp-buscar"><label for="di-q">Buscar</label>
            <input pInputText id="di-q" type="search" autocomplete="off" enterkeyhint="search" [ngModel]="q()" (ngModelChange)="q.set($event)" (keydown.escape)="q.set('')" placeholder="Importe, referencia o cliente" /></div>
          <app-rango-de-llegada [rango]="rangoVisto()" (cambio)="verDias($event)" />
          <div class="dp-campo di-elige"><label for="di-suc">Sucursal</label>
            <p-select inputId="di-suc" [options]="opcionesSucursal()" optionLabel="label" optionValue="value" [ngModel]="sucursal()" (onChange)="sucursal.set($event.value ?? '')" appendTo="body" /></div>
          <div class="dp-campo di-elige"><label for="di-como">Cómo se supo</label>
            <p-select inputId="di-como" [options]="formas" optionLabel="label" optionValue="value" [ngModel]="fuente()" (onChange)="fuente.set($event.value ?? '')" appendTo="body" /></div>
          @if (visibles().length) {
            <button pButton type="button" class="p-button-outlined p-button-secondary dp-tap di-exp" [loading]="exportando()" (click)="exportar()"><span class="p-button-label">Exportar</span></button>
          }
        </div>

        <app-load-state [loading]="!datos() && !err()" [error]="err()" [isEmpty]="!!datos() && !filas().length" [skeletonRows]="10" [emptyTitle]="datos()?.descarga_hasta ? 'Ninguno identificado en estos días' : 'No hay estado de cuenta de esos días'" (retry)="cargar()">
          @if (visibles().length) {
            <p-table [value]="visibles()" size="small" class="surf-table surf-table--sticky dt-stack dt-aire dp-tabla" dataKey="id" [rowTrackBy]="porId" [rowHover]="true"
                     [paginator]="visibles().length > 50" [rows]="50" [pageLinks]="3" [showCurrentPageReport]="true" currentPageReportTemplate="{first}–{last} de {totalRecords}">
              <ng-template #header><tr>
                <th scope="col" pSortableColumn="fecha">Llegó <p-sort-icon field="fecha" /></th>
                <th scope="col" pSortableColumn="cuenta_t">Cuenta <p-sort-icon field="cuenta_t" /></th>
                <th scope="col" class="ta-r comm-num dp-th-imp" pSortableColumn="importe">Importe con impuestos <p-sort-icon field="importe" /></th>
                <th scope="col" pSortableColumn="quien">De quién es <p-sort-icon field="quien" /></th>
                <th scope="col" pSortableColumn="dia_orden">Día de la venta <p-sort-icon field="dia_orden" /></th>
                <th scope="col" pSortableColumn="como">Cómo se supo <p-sort-icon field="como" /></th>
                <th scope="col" pSortableColumn="orden">En Kepler <p-sort-icon field="orden" /></th>
                <th scope="col"><span class="sr-only">Corregir</span></th>
              </tr></ng-template>
              <ng-template #body let-d>
                <tr>
                  <td role="cell" class="dp-nw" data-label="Llegó">{{ diaCorto(d.fecha) }}</td>
                  <td role="cell" class="di-cta" data-label="Cuenta">{{ d.cuenta_t }}</td>
                  <td role="cell" class="ta-r num" data-label="Importe con impuestos">{{ money(d.importe) }}</td>
                  <td role="cell" data-label="De quién es"><div><span class="di-fuerte">{{ d.quien }}</span>@if (d.detalle) { <span class="dp-sub">{{ d.detalle }}</span> }</div></td>
                  <td role="cell" data-label="Día de la venta">{{ d.dia ?? '—' }}</td>
                  <td role="cell" data-label="Cómo se supo">{{ d.como }}</td>
                  <td role="cell" data-label="En Kepler"><span [class.di-mal]="d.estado === 'distinto'" [class.di-gris]="d.estado === 'falta' || d.estado === 'sin_dato'">{{ d.kepler_t }}</span></td>
                  <td role="cell" class="dt-actions di-acc"><button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary dp-tap" (click)="abrir(d)" [attr.aria-label]="'Corregir ' + d.quien + ', ' + money(d.importe)"><span class="p-button-label">Corregir</span></button></td>
                </tr>
              </ng-template>
              <ng-template #footer><tr class="dp-pie">
                <td role="cell" colspan="2">{{ cuantos() }}</td>
                <td role="cell" class="ta-r num">{{ money(suma()) }}</td>
                <td role="cell" colspan="5"></td>
              </tr></ng-template>
            </p-table>
            <div class="dt-totales" role="group" aria-label="Total de lo que se ve"><dl><div><dt>{{ cuantos() }}</dt><dd><strong>{{ money(suma()) }}</strong></dd></div></dl></div>
          } @else {
            <p class="dp-vacio">Ninguno con estos filtros. <button type="button" class="dp-link" (click)="quitarFiltros()">Ver todos</button></p>
          }
        </app-load-state>
      </section>
    </div>

    <app-side-peek [open]="!!abierto()" (openChange)="$event ? null : abierto.set(null)" [width]="420" title="Corregir depósito" [sucio]="!!panel()?.tocado()">
      @if (abierto(); as d) {
        <div class="di-peek">
          @if (avisoPeek(); as a) { <p class="di-aviso" role="alert">{{ a }}</p> }
          <dl class="di-hoy">
            <div><dt>Hoy dice</dt><dd>{{ enUnaLinea(d.destino, d.cliente_nombre) }}</dd></div>
            <div><dt>Cómo se supo</dt><dd>{{ d.como }}@if (d.evidencia && !d.persona) { <span class="dp-sub">{{ d.evidencia }}</span> }</dd></div>
            <div><dt>En Kepler</dt><dd>@if (d.kepler; as k) { {{ enUnaLinea(k.destino, k.cliente_nombre) }}<span class="dp-sub">{{ k.documento }} {{ k.folio }}</span> } @else if (d.en_kepler === 'sin_dato') { Sin dato<span class="dp-sub">Esta cuenta no se concilia con Kepler todavía</span> } @else { Falta capturar }</dd></div>
          </dl>
          @if (leToca(d)) {
            <app-de-quien-es-deposito [depositos]="[d]" [lista]="d.cola" [colas]="colas()" [sucursales]="datos()?.sucursales ?? []" [guardando]="guardando()" [corrige]="d" (identificar)="guardar(d, $event)" />
            @if (d.persona) {
              <button pButton type="button" class="p-button-text p-button-secondary p-button-sm dp-tap" [disabled]="guardando()" (click)="quitar(d)"><span class="p-button-label">Quitar respuesta</span></button>
            }
          }
        </div>
      }
    </app-side-peek>
  `,
  styleUrls: ['./depositos.css'],
  styles: [`
    .di-elige { min-width:11rem; }
    .di-elige p-select { width:100%; min-height:var(--tap-min); align-items:center; }
    .di-exp { margin-left:auto; }
    @media (max-width: 40rem) { .di-elige { flex:1 1 9rem; min-width:0; } }
    .di-acc { text-align:right; }
    .di-cta { white-space:nowrap; }
    /* En tableta los ocho datos caben si el encabezado y la cuenta usan dos renglones. */
    @container densetable (min-width: 34.01rem) and (max-width: 56rem) {
      .di-cta { white-space:normal; }
      :host .dp-tabla th { white-space:normal; vertical-align:bottom; }
    }
    .di-fuerte { font-weight:var(--fw-medium); color:var(--text-main); overflow-wrap:anywhere; }
    :host .dp-tabla .di-mal { color:var(--bad-soft-fg); font-weight:var(--fw-medium); }
    .di-gris { color:var(--text-muted); }
    .di-peek { display:flex; flex-direction:column; gap:var(--sp-5); }
    .di-aviso { margin:0; padding:var(--sp-3); border:1px solid var(--border-color); border-radius:var(--r-md); color:var(--text-main); font-size:var(--fs-sm); line-height:1.45; }
    .di-hoy { display:grid; gap:var(--sp-2); margin:0; padding-bottom:var(--sp-4); border-bottom:1px solid var(--border-color); font-size:var(--fs-sm); }
    .di-hoy > div { display:grid; grid-template-columns:7rem minmax(0, 1fr); gap:var(--sp-2); }
    .di-hoy dt { color:var(--text-muted); }
    .di-hoy dd { margin:0; color:var(--text-main); overflow-wrap:anywhere; }
  `],
})
export class FinanzasDepositosIdentificadosComponent implements OnInit, HasUnsavedChanges {
  readonly pestanas = BANCOS_CONCILIACION_TABS;
  private readonly api = inject(DepositosPorIdentificarApi);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly location = inject(Location, { optional: true });
  private readonly url = inject(ActivatedRoute, { optional: true })?.snapshot.queryParamMap;
  readonly panel = viewChild(DeQuienEsDepositoComponent);
  private lectura: Subscription | null = null;

  readonly money = money;
  readonly diaCorto = diaCorto;
  readonly enUnaLinea = enUnaLinea;
  readonly porId = (_: number, f: Fila): string => f.id;
  readonly formas = [{ value: '', label: 'Todas' }, ...FUENTES];

  readonly datos = signal<DepositosIdentificadosDto | null>(null);
  readonly err = signal<string | null>(null);
  readonly cargando = signal(false);
  readonly leidoEn = signal<Date | null>(null);

  readonly rango = signal<RangoDeLlegada | null>(null);
  private readonly rangoDelServidor = signal<RangoDeLlegada | null>(null);
  readonly rangoVisto = computed(() => this.rango() ?? this.rangoDelServidor());
  readonly mismosDias = computed((): Record<string, string> => { const r = this.rango(); return r ? { from: r.desde, to: r.hasta } : ({} as Record<string, string>); });
  readonly q = signal('');
  readonly sucursal = signal('');
  readonly fuente = signal('');
  readonly estado = signal<EstadoEnKepler | ''>('');

  readonly colas = computed<readonly ColaDeDeposito[]>(() => this.datos()?.colas ?? []);
  readonly opcionesSucursal = computed(() => [{ value: '', label: 'Todas' }, ...[...(this.datos()?.sucursales ?? [])].sort(compareWarehouseCodes).map((s) => ({ value: s, label: warehouseName(s) }))]);
  /** Lo que no coincide, primero; después, lo más nuevo. */
  readonly filas = computed<Fila[]>(() => (this.datos()?.depositos ?? []).map(filaDe)
    .sort((a, b) => Number(b.estado === 'distinto') - Number(a.estado === 'distinto') || b.fecha.localeCompare(a.fecha) || a.cuenta_t.localeCompare(b.cuenta_t, 'es') || b.importe - a.importe));
  private readonly sinEstado = computed(() => filtrarPorBusqueda(
    this.filas().filter((f) => (!this.sucursal() || f.sucursales.includes(this.sucursal())) && (!this.fuente() || f.fuente === this.fuente())), this.q(), (f) => [...buscables(f), f.quien, f.detalle, f.kepler?.folio],
  ));
  readonly visibles = computed(() => (this.estado() ? this.sinEstado().filter((f) => f.estado === this.estado()) : this.sinEstado()));
  /** «Sin dato» sólo sale si hay alguno: es de una cuenta que todavía no se concilia. */
  private readonly estados = computed(() => ESTADOS.filter((e) => e.estado !== 'sin_dato' || this.filas().some((f) => f.estado === 'sin_dato')));
  readonly tira = computed<MetricStripItem[]>(() => this.estados().map(({ estado, rotulo }) => {
    const n = this.sinEstado().filter((f) => f.estado === estado).length;
    return { label: rotulo, value: n, drill: estado, drillLabel: `Ver ${rotulo.toLowerCase()}: ${n}`, ...(estado === 'distinto' && n ? { tone: 'bad' as const } : {}) };
  }));
  readonly suma = computed(() => sumar(this.visibles()));
  readonly cuantos = computed(() => { const [v, t] = [this.visibles().length, this.filas().length]; return v === t ? `Total de ${t.toLocaleString('es-MX')}` : `${v.toLocaleString('es-MX')} de ${t.toLocaleString('es-MX')}`; });

  readonly respuesta = computed<{ titulo: string; detalle: string } | null>(() => {
    const d = this.datos(), fs = this.filas();
    if (!d || !fs.length) return null;
    const mal = fs.filter((f) => f.estado === 'distinto'), faltan = fs.filter((f) => f.estado === 'falta').length, n = fs.length.toLocaleString('es-MX');
    const sin = fs.filter((f) => f.estado === 'sin_dato').length;
    const dias = `De los que llegaron ${periodo(d.desde, d.hasta)}.${sin ? ` De ${sin.toLocaleString('es-MX')} no se sabe: su cuenta no se concilia con Kepler todavía.` : ''}`;
    if (mal.length) return { titulo: `${mal.length.toLocaleString('es-MX')} de ${n} no ${mal.length === 1 ? 'coincide' : 'coinciden'} con Kepler`, detalle: lecturaDelPrimero(mal[0]) };
    if (faltan) return { titulo: `${faltan === 1 ? 'Falta' : 'Faltan'} ${faltan.toLocaleString('es-MX')} de ${n} por capturar en Kepler`, detalle: dias };
    return { titulo: sin === fs.length ? 'No se sabe si están en Kepler' : 'Ninguno es distinto en Kepler', detalle: dias };
  });

  verDias(r: RangoDeLlegada): void { this.rango.set(r); this.datos.set(null); this.cargar(); }
  quitarFiltros(): void { this.q.set(''); this.sucursal.set(''); this.fuente.set(''); this.estado.set(''); }

  cargar(): void {
    this.lectura?.unsubscribe();
    this.cargando.set(true);
    if (!this.datos()) this.err.set(null);
    this.lectura = this.api.identificados({ ...this.rango() }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.datos.set(d);
        this.rangoDelServidor.set({ desde: d.desde, hasta: d.hasta });
        this.err.set(null);
        this.leidoEn.set(new Date());
        this.cargando.set(false);
      },
      error: (e) => {
        this.cargando.set(false);
        if (this.datos()) this.toast.add({ severity: 'warn', summary: 'No se actualizó la lista', detail: porQue(e, 'ver los depósitos') });
        else this.err.set(porQue(e, 'ver los depósitos'));
      },
    });
  }

  // ── Corregir ────────────────────────────────────────────────────────────────────────────────────────────────────
  readonly abierto = signal<Fila | null>(null);
  readonly avisoPeek = signal('');
  readonly guardando = signal(false);
  abrir(d: Fila): void { this.avisoPeek.set(''); this.abierto.set(d); }
  /** Lo que otra área contestó mientras tanto lo corrige esa área o Tesorería: aquí sólo se ve. */
  leToca(d: Fila): boolean { return this.colas().includes('tesoreria') || this.colas().includes(d.cola); }
  hasUnsavedChanges(): boolean { return !!this.abierto() && !!this.panel()?.tocado(); }
  @HostListener('window:beforeunload', ['$event'])
  alCerrarLaPestana(e: BeforeUnloadEvent): void { if (this.hasUnsavedChanges()) e.preventDefault(); }

  guardar(d: Fila, respuesta: RespuestaDePersona): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.avisoPeek.set('');
    this.api.identificar({ ids: [d.id], respuesta, corrige: d.persona?.act_id ?? null }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.guardando.set(false);
        const no = r.no_guardados[0];
        if (!no) { this.listo('Depósito corregido', d, d.kepler ? ' En Kepler sigue igual.' : ''); return; }
        // Otra persona contestó entre que se abrió y se guardó: se ve su respuesta, y desde ahí se decide otra vez.
        if (no.actual) this.abierto.set(filaDe({ ...d, cola: LISTA_DE[no.actual.destino.tipo], destino: no.actual.destino, cliente_nombre: no.actual.cliente_nombre, fuente: 'persona', persona: { act_id: no.actual.act_id, por: no.actual.por, en: no.actual.en } }));
        this.avisoPeek.set(`No se guardó. ${no.actual ? quienGano(no.actual, Date.now()) : no.detalle}`);
        this.cargar();
      },
      error: (e) => { this.guardando.set(false); this.avisoPeek.set(`No se guardó. ${porQue(e, 'corregir depósitos')}`); },
    });
  }

  /** Deshace lo que alguien dijo de este depósito: queda lo que la Suite o Kepler sepan solos; si no saben, vuelve a «Por identificar». */
  quitar(d: Fila): void {
    if (!d.persona || this.guardando()) return;
    this.guardando.set(true);
    this.api.deshacer({ act_id: d.persona.act_id, ids: [d.id] }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ deshechos }) => {
        this.guardando.set(false);
        if (deshechos.length) this.listo('Se quitó la respuesta', d);
        else { this.avisoPeek.set('No se quitó: otra persona la cambió antes.'); this.cargar(); }
      },
      error: (e) => { this.guardando.set(false); this.avisoPeek.set(`No se quitó. ${porQue(e, 'corregir depósitos')}`); },
    });
  }
  private listo(que: string, d: Fila, ademas = ''): void {
    this.abierto.set(null);
    this.toast.add({ severity: 'success', summary: que, detail: `${d.cuenta_t}, ${money(d.importe)}.${ademas}` });
    this.cargar();
  }

  // ── Exportar lo que se ve ───────────────────────────────────────────────────────────────────────────────────────
  readonly exportando = signal(false);
  async exportar(): Promise<void> {
    const r = this.rangoVisto();
    if (!r || this.exportando()) return;
    this.exportando.set(true);
    try {
      await exportXlsx(`depositos-identificados-${r.desde}-a-${r.hasta}`, [{
        name: 'Depósitos identificados', subtitle: `Llegaron ${periodo(r.desde, r.hasta)}. ${plural(this.visibles().length, 'depósito', 'depósitos')}.`, rows: this.visibles(),
        cols: [
          { header: 'Llegó', get: (f: Fila) => f.fecha, type: 'date' }, { header: 'Cuenta', get: (f: Fila) => f.cuenta_t, width: 18 }, { header: 'Referencia', get: (f: Fila) => f.referencia, width: 18 },
          { header: 'Importe con impuestos', get: (f: Fila) => f.importe, type: 'money', total: true }, { header: 'De quién es', get: (f: Fila) => f.quien, width: 32 }, { header: 'Cliente', get: (f: Fila) => f.detalle, width: 24 },
          { header: 'Día de la venta', get: (f: Fila) => f.dia, width: 18 }, { header: 'Cómo se supo', get: (f: Fila) => f.como, width: 26 }, { header: 'En Kepler', get: (f: Fila) => f.kepler_t, width: 26 },
          { header: 'Documento de Kepler', get: (f: Fila) => (f.kepler ? `${f.kepler.documento} ${f.kepler.folio}` : null), width: 22 }, { header: 'Texto del banco', get: (f: Fila) => f.texto, width: 60 },
        ],
      }]);
    } catch {
      this.toast.add({ severity: 'error', summary: 'No se exportó', detail: 'Vuelve a intentarlo.' });
    } finally {
      this.exportando.set(false);
    }
  }

  // ── La dirección (T.5) ──────────────────────────────────────────────────────────────────────────────────────────
  private urlLista = false;
  readonly sincronizaUrl = effect(() => {
    const p = new URLSearchParams(this.mismosDias());
    for (const [k, v] of [['q', this.q()], ['branch', this.sucursal()], ['source', this.fuente()], ['kepler', this.estado()]]) if (v) p.set(k, v);
    if (this.urlLista && this.location) this.location.replaceState(this.location.path().split('?')[0], p.toString());
  });

  ngOnInit(): void {
    const u = this.url;
    this.rango.set(rangoDeLaUrl(u?.get('from'), u?.get('to')));
    this.q.set(u?.get('q') ?? '');
    this.sucursal.set(u?.get('branch') ?? '');
    this.fuente.set(this.formas.some((f) => f.value === u?.get('source')) ? (u?.get('source') ?? '') : '');
    this.estado.set(ESTADOS.find((e) => e.estado === u?.get('kepler'))?.estado ?? '');
    this.urlLista = true;
    this.cargar();
  }
}
