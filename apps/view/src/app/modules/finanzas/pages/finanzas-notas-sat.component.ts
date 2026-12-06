import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { coincideBusqueda } from '@megadulces/ui-web';
import {
  warehouseName,
  type NotaSatClase, type NotaSatClaseTotal, type NotaSatGrupo, type NotaSatRevision, type NotasSatResponse,
} from '@megadulces/contracts';
import { environment } from '../../../../environments/environment';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { DEUDA_PROVEEDORES_TABS } from '../deuda-proveedores-tabs';
import { NotaSatDetalleComponent } from '../components/nota-sat-detalle.component';
import { NotasSatMarcasService } from '../notas-sat-marcas.service';
import {
  claseSatSev, claseSatTxt, contpaqiSat, docKeplerSat, esFaltanteSat, fechaSat, folioSat, marcadasSat, marcaSatTxt, moneySat, moneySat2, notaKeplerSat,
} from '../notas-sat.ui';

type Filtro = 'por_marcar' | 'marcadas' | 'todas';

/**
 * `[ECA.10.3]` **Notas del SAT sin Kepler** — pestaña de *Deuda con proveedores* (anexo NS de ECA).
 *
 * Contesta UNA pregunta: *¿qué nota de crédito del SAT no ha descontado Kepler?* Y deja marcar qué se hizo con cada una
 * (capturada en Kepler, reclamada al proveedor o no aplica). Los doce pasos del diseño están en el anexo §5 «C3».
 * Primario = el veredicto y lo que sigue en facturas abiertas; secundario = la lista de lo que falta; terciario = los
 * folios, la marca de ContPAQi y lo que no se puede decir.
 *
 * ⛔ Todo importe es con impuestos (el total del CFDI). ⛔ Lo que no se pudo clasificar (D*) se lista con su porqué,
 * nunca como «todo en orden». La marca se guarda sin recargar: la fila cambia al instante.
 */
@Component({
  selector: 'app-finanzas-notas-sat',
  standalone: true,
  imports: [FormsModule, ButtonModule, InputTextModule, TableModule, TagModule,
    MetricStripComponent, LoadStateComponent, FreshnessPillComponent, PageTabsComponent, SegmentedComponent, SidePeekComponent,
    ContextHelpComponent, SucursalPipe, NotaSatDetalleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page ns-page">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1 class="surf-page-title">Notas del SAT sin Kepler <app-context-help topic="notas-sat-sin-kepler" /></h1>
          <p class="surf-page-sub">Las notas de crédito que el proveedor timbró ante el SAT y que Kepler no descontó de su factura.</p>
        </div>
        <div class="ns-head-actions">
          <app-freshness-pill measures="data" [since]="cargadoEn()" />
          <button pButton type="button" class="p-button-sm p-button-text" [disabled]="loading()" (click)="cargar(true)" aria-label="Volver a leer Kepler y el SAT">
            <span class="p-button-icon pi pi-refresh" aria-hidden="true"></span>
          </button>
        </div>
      </header>
      <app-page-tabs [tabs]="apartadoTabs" />

      <section class="ns-body">
        <app-load-state [loading]="loading()" [error]="error()" [skeletonRows]="8" [isEmpty]="!loading() && !error() && !data()?.universo?.notas"
          errorTitle="No se pudieron leer las notas del SAT" emptyTitle="Sin notas de crédito en el periodo"
          emptyHint="No hay notas de crédito recibidas del SAT en el último año." (retry)="cargar()"></app-load-state>

        @if (data(); as d) {
          @if (!loading() && !error() && d.universo.notas) {
            <p class="ns-veredicto">{{ veredicto() }}</p>
            <app-metric-strip [items]="kpis()" [instant]="true" ariaLabel="Notas del SAT que Kepler no descontó" />

            <div class="ns-filtros">
              <label class="sr-only" for="ns-q">Buscar nota</label>
              <input id="ns-q" pInputText type="search" enterkeyhint="search" autocomplete="off" class="ns-q"
                placeholder="Buscar proveedor, folio o UUID" [ngModel]="q()" (ngModelChange)="q.set($event)" />
              <app-segmented [options]="opciones()" [value]="filtro()" (valueChange)="filtro.set($any($event))" ariaLabel="Qué notas ver" />
            </div>

            <h2 class="ns-h2">Kepler no las tiene <span class="ns-count">{{ visibles().length }} · falta {{ money(sumaFalta(visibles())) }} (con impuestos)</span></h2>
            <p class="ns-help">Primero las que siguen en facturas abiertas (todavía se pueden descontar antes de pagar), luego por lo que falta. Abre una para ver sus facturas y marcar qué se hizo.</p>
            <div class="dt-scope">
              <p-table [value]="visibles()" size="small" class="dt-stack surf-table surf-table--plain surf-table--sticky ns-table" [rowHover]="true"
                selectionMode="single" [selection]="selGrupo()" (selectionChange)="abrir($event)" dataKey="id">
                <ng-template #header>
                  <tr><th>Proveedor</th><th>Nota del SAT</th><th>Su factura en Kepler</th><th>Qué pasó</th><th class="comm-num">Falta (con impuestos)</th><th>Marca</th></tr>
                </ng-template>
                <ng-template #body let-g>
                  <tr [pSelectableRow]="g">
                    <td role="cell" data-label="Proveedor"><div class="ns-strong">{{ g.nombre }}</div><div class="ns-muted ns-mono">{{ g.acreedores.join(', ') }}</div></td>
                    <td role="cell" data-label="Nota del SAT">
                      <div>{{ folio(g.notas[0]) }} · {{ fecha(g.notas[0].fecha) }}@if (g.notas.length > 1) { <span class="ns-muted"> y {{ g.notas.length - 1 }} más</span> }</div>
                      <div class="ns-muted">{{ contpaqi(g) }}</div>
                    </td>
                    <td role="cell" data-label="Su factura en Kepler">
                      @for (k of g.facturas_kepler; track k.cfdi_uuid) {
                        <div>{{ k.sucursal | sucursal }} · {{ docKepler(k.tipo) }} {{ k.folio }}</div>
                        <div class="ns-muted">{{ k.saldo > 0.005 ? 'debe ' + money2(k.saldo) : 'pagada' }}</div>
                      }
                    </td>
                    <td role="cell" data-label="Qué pasó"><p-tag [value]="claseTxt(g.clase)" [severity]="claseSev(g.clase)" /></td>
                    <td role="cell" data-label="Falta (con impuestos)" class="comm-num">
                      <div class="ns-strong">{{ money2(g.falta) }}</div>
                      @if ((g.en_saldo_abierto ?? 0) > 0.005) { <div class="ns-muted">{{ money2(g.en_saldo_abierto) }} en factura abierta</div> }
                    </td>
                    <td role="cell" data-label="Marca">
                      @if (marcadas(g) === g.notas.length) { <p-tag [value]="marcaTxt(g)" severity="secondary" /> }
                      @else if (marcadas(g)) { <span class="ns-muted ns-nowrap">{{ marcadas(g) }} de {{ g.notas.length }} marcadas</span> }
                      @else { <span class="ns-muted ns-nowrap">Por marcar</span> }
                    </td>
                  </tr>
                </ng-template>
                <ng-template #emptymessage>
                  <tr><td colspan="6" class="ns-empty">{{ q() ? 'Ninguna coincide con la búsqueda.' : filtro() === 'por_marcar' ? 'Todas están marcadas.' : 'Ninguna.' }}</td></tr>
                </ng-template>
              </p-table>
            </div>

            @if (probables().length) {
              <h2 class="ns-h2">Probablemente en Kepler <span class="ns-count">{{ probables().length }} · {{ money(sumaNotas(probables())) }}</span></h2>
              <p class="ns-help">Kepler tiene una nota de crédito suelta del mismo importe, aplicada a otra factura o sin aplicar. Confírmala en el estado de cuenta del proveedor.</p>
              <div class="dt-scope">
                <p-table [value]="probables()" size="small" class="dt-stack surf-table surf-table--plain ns-table" [rowHover]="true"
                  selectionMode="single" [selection]="selGrupo()" (selectionChange)="abrir($event)" dataKey="id">
                  <ng-template #header><tr><th>Proveedor</th><th>Nota del SAT</th><th>La de Kepler</th><th class="comm-num">Importe (con impuestos)</th></tr></ng-template>
                  <ng-template #body let-g>
                    <tr [pSelectableRow]="g">
                      <td role="cell" data-label="Proveedor"><div class="ns-strong">{{ g.nombre }}</div><div class="ns-muted ns-mono">{{ g.acreedores.join(', ') }}</div></td>
                      <td role="cell" data-label="Nota del SAT">{{ folio(g.notas[0]) }} · {{ fecha(g.notas[0].fecha) }}@if (g.notas.length > 1) { <span class="ns-muted"> y {{ g.notas.length - 1 }} más</span> }</td>
                      <td role="cell" data-label="La de Kepler">{{ notaKepler(g.nota_kepler) }}</td>
                      <td role="cell" data-label="Importe (con impuestos)" class="comm-num">{{ money2(g.notas_sat) }}</td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
            }

            @if (sinDecir().length) {
              <h2 class="ns-h2">No se puede decir <span class="ns-count">{{ sinDecir().length }} · {{ money(sumaNotas(sinDecir())) }}</span></h2>
              <p class="ns-help">La Suite no pudo seguir estas notas hasta una factura de Kepler. No quiere decir que estén bien: dice por qué no se pudo revisar.</p>
              <div class="dt-scope">
                <p-table [value]="sinDecir()" size="small" class="dt-stack surf-table surf-table--plain ns-table" [rowHover]="true"
                  selectionMode="single" [selection]="selGrupo()" (selectionChange)="abrir($event)" dataKey="id">
                  <ng-template #header><tr><th>Proveedor</th><th>Nota del SAT</th><th>Por qué no se puede decir</th><th class="comm-num">Importe (con impuestos)</th></tr></ng-template>
                  <ng-template #body let-g>
                    <tr [pSelectableRow]="g">
                      <td role="cell" data-label="Proveedor"><div class="ns-strong">{{ g.nombre }}</div><div class="ns-muted ns-mono">{{ g.acreedores.length ? g.acreedores.join(', ') : 'RFC ' + g.rfc }}</div></td>
                      <td role="cell" data-label="Nota del SAT">{{ folio(g.notas[0]) }} · {{ fecha(g.notas[0].fecha) }}@if (g.notas.length > 1) { <span class="ns-muted"> y {{ g.notas.length - 1 }} más</span> }</td>
                      <td role="cell" data-label="Por qué no se puede decir">{{ claseTxt(g.clase) }}</td>
                      <td role="cell" data-label="Importe (con impuestos)" class="comm-num">{{ money2(g.notas_sat) }}</td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
            }

            <p class="ns-help ns-pie">{{ pie() }}</p>
            <details class="ns-nomedido">
              <summary>Lo que esta pantalla no dice (4)</summary>
              <ul>
                <li>Si lo que Kepler dice «pagado completo» salió así del banco, o Tesorería pagó por el neto y Kepler no lo registró: falta cruzarlo con el banco.</li>
                <li>El PDF o el XML de la nota: aquí no hay visor. Se ubica por su UUID y su folio en el portal del SAT o en ContPAQi.</li>
                <li>Las notas timbradas hace más de un año (se revisa desde el {{ fecha(d.desde) }}).</li>
                <li>La lectura de Kepler y del SAT se guarda 3 minutos; las marcas se ven al instante.</li>
              </ul>
            </details>
          }
        }
      </section>
    </div>

    <app-side-peek [open]="!!peek()" (openChange)="!$event && cerrar()" [title]="peek()?.nombre ?? ''"
      [subtitle]="peek() ? claseTxt(peek()!.clase) : null" [sucio]="sucio()">
      @if (peek(); as g) {
        <!-- [ECA.10.5] El detalle y la marca son UN componente, el mismo del estado de cuenta del acreedor. -->
        <app-nota-sat-detalle [grupo]="g" [proveedor]="proveedorDe(g)" [ligaEstadoCuenta]="true" (sucio)="sucio.set($event)" />
      }
    </app-side-peek>
  `,
  styles: [`
    :host { display: block; }
    .ns-page { display: block; }
    .ns-head-actions { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
    .ns-body { padding: var(--sp-3) 1.5rem var(--sp-8); display: block; }
    .ns-veredicto { font-size: var(--fs-lg); font-weight: 600; color: var(--text-main); margin: 0 0 var(--sp-3); max-width: 72rem; }
    app-metric-strip { display: block; margin: 0 0 var(--sp-4); }
    .ns-filtros { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; margin: 0 0 var(--sp-2); }
    .ns-q { width: 100%; max-width: 28rem; }
    .ns-h2 { font-size: var(--fs-md); font-weight: 600; color: var(--text-main); margin: var(--sp-6) 0 var(--sp-1); display: flex; gap: var(--sp-2); align-items: baseline; flex-wrap: wrap; }
    .ns-count { font-size: var(--fs-sm); font-weight: 400; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ns-help { font-size: var(--fs-sm); color: var(--text-muted); margin: 0 0 var(--sp-2); max-width: 72rem; }
    .ns-pie { margin-top: var(--sp-6); }
    .ns-empty { font-size: var(--fs-sm); color: var(--text-muted); padding: var(--sp-3); }
    .ns-strong { font-weight: 600; color: var(--text-main); }
    .ns-muted { font-size: var(--fs-xs); color: var(--text-muted); }
    .ns-mono { font-family: var(--font-mono); }
    .ns-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ns-table { display: block; margin-bottom: var(--sp-2); }
    .ns-nomedido { margin-top: var(--sp-2); font-size: var(--fs-sm); color: var(--text-muted); }
    .ns-nomedido summary { cursor: pointer; font-weight: 600; color: var(--text-main); }
    .ns-nomedido summary:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ns-nomedido ul { margin: var(--sp-2) 0 0; padding-left: var(--sp-5); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .ns-nowrap { white-space: nowrap; }
    @container (max-width: 48rem) { .ns-body { padding: var(--sp-2) 1rem var(--sp-6); } }
  `],
})
export class FinanzasNotasSatComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly base = `${environment.apiUrl}/finance/sat-credit-notes`;
  private peticion?: Subscription;

  readonly apartadoTabs = DEUDA_PROVEEDORES_TABS;
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly data = signal<NotasSatResponse | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly q = signal('');
  readonly filtro = signal<Filtro>('por_marcar');
  /** El grupo abierto en el detalle (por id: así ve las marcas recién puestas). */
  readonly selId = signal<string | null>(null);
  /** Hay un motivo escrito sin guardar en el panel: pregunta antes de cerrarse. */
  readonly sucio = signal(false);
  /** `[ECA.10.5]` La marca guardada llega aunque el panel se haya cerrado a media petición. */
  private readonly marcas = inject(NotasSatMarcasService).cambios.pipe(takeUntilDestroyed()).subscribe((m) => this.ponerMarca(m.uuid, m.revision));

  /**
   * Los totales de una clase; la que no viene cuenta como cero. La vista y la API se despliegan como imágenes distintas:
   * por unos segundos esta vista puede hablar con la API anterior (sin D3), y leer `clases.D3.monto` tumbaba la pantalla.
   */
  clase(d: NotasSatResponse, c: NotaSatClase): NotaSatClaseTotal { return d.clases[c] ?? { grupos: 0, notas: 0, monto: 0, falta: 0 }; }
  esFaltante(c: NotaSatClase): boolean { return esFaltanteSat(c); }
  marcadas(g: NotaSatGrupo): number { return marcadasSat(g); }

  private readonly grupos = computed<NotaSatGrupo[]>(() => this.data()?.grupos ?? []);
  private readonly busca = (g: NotaSatGrupo): boolean => coincideBusqueda(this.q(), g.nombre, g.emisor, g.rfc, ...g.acreedores,
    ...g.notas.flatMap((n) => [n.uuid, n.folio, `${n.serie ?? ''}${n.folio ?? ''}`]), ...g.facturas_cfdi.flatMap((f) => [f.uuid, f.folio]),
    ...g.facturas_kepler.flatMap((k) => [k.folio, warehouseName(k.sucursal)]));

  /** Lo que falta en Kepler (C*), sin filtrar: las cifras de arriba son del universo. */
  private readonly faltantes = computed(() => this.grupos().filter((g) => this.esFaltante(g.clase)));
  readonly visibles = computed(() => {
    const f = this.filtro();
    return this.faltantes()
      .filter((g) => f === 'todas' || (f === 'marcadas' ? this.marcadas(g) === g.notas.length : this.marcadas(g) < g.notas.length))
      .filter(this.busca)
      .sort((a, b) => (b.en_saldo_abierto ?? 0) - (a.en_saldo_abierto ?? 0) || (b.falta ?? 0) - (a.falta ?? 0) || a.id.localeCompare(b.id));
  });
  readonly probables = computed(() => this.grupos().filter((g) => g.clase === 'B').filter(this.busca));
  readonly sinDecir = computed(() => this.grupos().filter((g) => g.clase.startsWith('D')).filter(this.busca)
    .sort((a, b) => b.notas_sat - a.notas_sat || a.id.localeCompare(b.id)));

  readonly opciones = computed<SegOption[]>(() => {
    const fs = this.faltantes();
    const marcadas = fs.filter((g) => this.marcadas(g) === g.notas.length).length;
    return [
      { label: 'Por marcar', value: 'por_marcar', count: fs.length - marcadas },
      { label: 'Marcadas', value: 'marcadas', count: marcadas },
      { label: 'Todas', value: 'todas', count: fs.length },
    ];
  });

  private readonly abierto = computed(() => this.faltantes().reduce((s, g) => s + (g.en_saldo_abierto ?? 0), 0));
  private readonly falta = computed(() => this.sumaFalta(this.faltantes()));
  private readonly notasFaltantes = computed(() => this.faltantes().reduce((s, g) => s + g.notas.length, 0));
  private readonly notasMarcadas = computed(() => this.faltantes().reduce((s, g) => s + this.marcadas(g), 0));
  private readonly proveedores = computed(() => new Set(this.faltantes().map((g) => g.acreedores[0] ?? g.rfc)).size);

  readonly veredicto = computed(() => {
    const n = this.notasFaltantes();
    if (!n) return 'Kepler tiene todas las notas de crédito del SAT que se pudieron revisar en el periodo.';
    const p = this.proveedores();
    return `Kepler no descontó ${n} ${n === 1 ? 'nota de crédito' : 'notas de crédito'} por ${this.money(this.falta())} (con impuestos) de ${p} ${p === 1 ? 'proveedor' : 'proveedores'}; `
      + `${this.money(this.abierto())} siguen en facturas abiertas y se pueden descontar antes de pagar. Marcadas: ${this.notasMarcadas()} de ${n}.`;
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    const d = this.data();
    const fs = this.faltantes();
    const abiertas = fs.filter((g) => (g.en_saldo_abierto ?? 0) > 0.005);
    const dMonto = d ? (['D0', 'D1', 'D2', 'D3', 'D4'] as NotaSatClase[]).reduce((s, c) => s + this.clase(d, c).monto, 0) : 0;
    const dNotas = d ? (['D0', 'D1', 'D2', 'D3', 'D4'] as NotaSatClase[]).reduce((s, c) => s + this.clase(d, c).notas, 0) : 0;
    const pct = d && d.universo.monto ? Math.round((dMonto / d.universo.monto) * 100) : 0;
    return [
      { label: 'En facturas abiertas', value: this.abierto(), format: 'currency-short', tone: abiertas.length ? 'brand' : 'default',
        sub: `${abiertas.length} ${abiertas.length === 1 ? 'grupo' : 'grupos'}: descontar antes de pagar` },
      { label: 'Ya pagadas completas', value: this.falta() - this.abierto(), format: 'currency-short', tone: 'warn',
        sub: 'cobrar al proveedor o aplicar en la siguiente' },
      { label: 'Notas por marcar', value: this.notasFaltantes() - this.notasMarcadas(), format: 'number', tone: 'default',
        sub: `de ${this.notasFaltantes()}` },
      { label: 'No se puede decir', value: dMonto, format: 'currency-short', tone: 'muted', sub: `${dNotas} notas, ${pct} % del dinero del periodo` },
    ];
  });

  readonly pie = computed(() => {
    const d = this.data();
    if (!d) return '';
    const sum = (cs: NotaSatClase[]) => cs.reduce((a, c) => ({ g: a.g + this.clase(d, c).grupos, m: a.m + this.clase(d, c).monto }), { g: 0, m: 0 });
    const si = sum(['A1', 'A2', 'A3']);
    const nada = sum(['N', 'E']);
    return `Del ${this.fecha(d.desde)} a hoy se revisaron ${d.universo.notas} notas de crédito del SAT por ${this.money(d.universo.monto)}. `
      + `Sí están en Kepler: ${si.g} grupos (${this.money(si.m)}). Sin efecto en la deuda: ${nada.g} (${this.money(nada.m)}: anulan facturas que Kepler nunca registró, o Kepler rebajó todavía más).`;
  });

  readonly peek = computed<NotaSatGrupo | null>(() => {
    const id = this.selId();
    return id ? this.grupos().find((g) => g.id === id) ?? null : null;
  });
  readonly selGrupo = computed(() => this.peek());

  ngOnInit(): void { this.cargar(); }

  /** `releer` = el botón «Volver a leer»: el servidor tira su lectura guardada (3 min) y vuelve a leer Kepler y el SAT. */
  cargar(releer = false): void {
    this.peticion?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.peticion = this.http.get<NotasSatResponse>(this.base, releer ? { params: { refresh: '1' } } : {}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.data.set(r); this.cargadoEn.set(new Date(r.al)); this.loading.set(false); },
      error: (e) => { this.error.set(e?.error?.message || 'Intenta de nuevo en un momento.'); this.loading.set(false); },
    });
  }

  abrir(g: NotaSatGrupo | null): void { this.sucio.set(false); this.selId.set(g?.id ?? null); }
  cerrar(): void { this.sucio.set(false); this.selId.set(null); }

  /** `[ECA.10.5]` La marca que guardó el panel (por `NotasSatMarcasService`): la fila cambia al instante, sin volver a pedir. */
  ponerMarca(uuid: string, revision: NotaSatRevision | null): void {
    this.data.update((d) => d && ({
      ...d,
      grupos: d.grupos.map((g) => g.notas.some((n) => n.uuid === uuid)
        ? { ...g, notas: g.notas.map((n) => (n.uuid === uuid ? { ...n, revision } : n)) } : g),
    }));
  }

  proveedorDe(g: NotaSatGrupo) {
    if (!this.esFaltante(g.clase)) return null;
    return this.data()?.proveedores.find((p) => p.codigo === (g.acreedores[0] ?? g.rfc)) ?? null;
  }
  contpaqi = contpaqiSat;
  claseTxt = claseSatTxt;
  claseSev = claseSatSev;
  marcaTxt = marcaSatTxt;
  docKepler = docKeplerSat;
  notaKepler = notaKeplerSat;
  folio = folioSat;
  fecha = fechaSat;
  money = moneySat;
  money2 = moneySat2;
  sumaFalta(gs: NotaSatGrupo[]): number { return gs.reduce((s, g) => s + (g.falta ?? 0), 0); }
  sumaNotas(gs: NotaSatGrupo[]): number { return gs.reduce((s, g) => s + g.notas_sat, 0); }
}
