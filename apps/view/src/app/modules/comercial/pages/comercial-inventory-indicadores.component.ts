import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ButtonModule } from 'primeng/button';
import type {
  AjusteResumen,
  CascadaDelLibroAlConteo,
  DiferenciaDeProducto,
  IndicadorICR,
  IndicadoresDelInventario,
  RastroDelRenglon,
} from '@megadulces/contracts';
import { environment } from '../../../../environments/environment';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';

/**
 * `[ICR.Z.A3]` **Reporte del inventario** — los indicadores y el reporte final de UN folio
 * (`GET commercial/inventory/counts/:id/indicators`), con el rastro de cada diferencia
 * (`GET …/items/:itemId/trail`). Ruta: `…/:id` (la enlaza el PM). Superficie Operations, imprimible
 * en una hoja (la lista por producto no se imprime: va en el reporte como «diferencias más grandes»).
 *
 * Las cinco preguntas (skill `diseno` §0b), por escrito:
 *  1. **Qué ve y en qué orden:** el resultado en una frase (neto y bruto a costo sin IVA, % del
 *     inventario) → cinco cifras → de dónde salió la diferencia, por causa → cada producto con su
 *     «qué se hace» → cómo fue el conteo → documentos para Kepler → lo NO MEDIDO → controles → firmas.
 *     Primario = la diferencia neta; secundario = la cascada y la lista; terciario = el conteo y los controles.
 *  2. **Qué no ve:** los universos completos de cada cifra (van en el `title`, a un paso), el detalle
 *     de capturas (sólo al abrir un producto).
 *  3. **Accesibilidad:** la lista se filtra Todos / Faltantes / Sobrantes con su conteo, ordenada por
 *     valor; cada renglón se abre con clic o con su botón (teclado). ⚠️ Sin buscador todavía (deuda: `applySmartSearch`).
 *  4. **Ligas:** el folio abre su sesión; el rastro nombra cada documento de Kepler por su folio.
 *  5. **¿Le toca?:** supervisor y dirección del folio (`COMMERCIAL_INVENTORY_SUPERVISAR`); quien
 *     cuenta ese folio no lo ve (`NoContadorDelFolioGuard`).
 *
 * ⛔ Lo que no se pudo medir se dice «No medido» con su motivo, nunca 0. Todo monto es a costo, sin IVA.
 */
type Filtro = 'todos' | 'faltantes' | 'sobrantes';
type Rastro = { estado: 'cargando' } | { estado: 'error'; error: string } | { estado: 'ok'; r: RastroDelRenglon };

const MXN = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const MXN2 = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const NUM = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 3 });

@Component({
  selector: 'app-comercial-inventory-indicadores',
  standalone: true,
  imports: [RouterModule, TableModule, TagModule, ButtonModule, DatePipe, DecimalPipe, LoadStateComponent, FreshnessPillComponent, SegmentedComponent, MetricStripComponent, SucursalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page ri">
      <app-load-state [loading]="cargando()" [error]="error()" (retry)="cargar()" [skeletonRows]="8"
        errorTitle="No se pudo leer el reporte del inventario">
        @if (datos(); as d) {
          <header class="surf-page-head ri-head">
            <div class="surf-page-head-text">
              <h1>
                {{ d.reporte?.encabezado?.almacen || (d.folio?.sucursal | sucursal) || 'Inventario' }}
                · {{ d.folio?.tipo === 'full' ? 'inventario total' : 'conteo cíclico' }}
                @if (d.reporte?.encabezado?.corte_en; as c) { del {{ c | date: "d 'de' MMMM 'de' y" }} }
              </h1>
              <p class="ri-meta">
                <a [routerLink]="['/almacen/inventory/sessions', d.folio?.id]">{{ d.folio?.folio }}</a>
                · {{ lineaDeCorte() }}
                · {{ lineaDeCierre() }}
                · {{ lineaDeAcuse() }}
              </p>
            </div>
            <div class="ri-acciones no-print">
              @if (d.lectura.ok) { <app-freshness-pill measures="fetch" [since]="d.lectura.leido_en" label="Leído" /> }
              <p-button type="button" icon="pi pi-print" label="Imprimir" styleClass="p-button-text p-button-sm" (click)="imprimir()" />
              <p-button type="button" icon="pi pi-refresh" label="Actualizar" styleClass="p-button-text p-button-sm" (click)="cargar()" />
            </div>
          </header>

          <p class="ri-frase">{{ frase() }}</p>

          <app-metric-strip [items]="cifras()" ariaLabel="Resultado del inventario" />

          <!-- Del libro al conteo, por causa -->
          <section class="ri-sec">
            <h2>Del libro al conteo</h2>
            @if (cascada(); as c) {
              @if (!c.medido) { <p class="ri-nm"><b>No medido del todo:</b> {{ c.motivo }}. Lo de abajo es sólo lo que sí se pudo valuar.</p> }
              @if (c.valor; as v) {
                <div class="ri-wf" role="list">
                  @for (p of pasosCascada(v); track p.clave) {
                    <div class="ri-wfr" role="listitem">
                      <span class="ri-wfl">{{ p.rotulo }}</span>
                      <span class="ri-wfb"><span [class]="'ri-wfbar ri-' + p.tono" [style.left.%]="p.desde" [style.width.%]="p.ancho"></span></span>
                      <span class="ri-wfv comm-num" [class.ri-neg]="p.tono === 'neg'" [class.ri-pos]="p.tono === 'pos'">{{ p.texto }}</span>
                    </div>
                  }
                </div>
                <p class="ri-nota">A costo, sin IVA. La escala empieza cerca del menor de los dos para que se vean las diferencias.</p>
              }
            } @else { <p class="ri-nm"><b>No medido:</b> {{ motivo(d.reporte?.cascada) }}</p> }
          </section>

          <div class="ri-cols">
            <section class="ri-sec">
              <h2>Diferencias más grandes</h2>
              @if (d.reporte?.mayores_diferencias; as m) {
                @if (m.medido && m.valor.length) {
                  <table class="ri-mini">
                    <thead><tr><th scope="col">Producto</th><th scope="col">Causa</th><th scope="col" class="comm-num">Costo sin IVA</th></tr></thead>
                    <tbody>
                      @for (x of m.valor; track $index) {
                        <tr><td>{{ x.nombre || x.sku }}</td><td>{{ x.causa || 'Sin causa' }}</td>
                          <td class="comm-num" [class.ri-neg]="x.valor_sin_iva < 0" [class.ri-pos]="x.valor_sin_iva > 0">{{ dinero(x.valor_sin_iva, true) }}</td></tr>
                      }
                    </tbody>
                  </table>
                } @else if (m.medido) { <p class="ri-nota">Sin diferencias valuadas.</p> }
                @else { <p class="ri-nm"><b>No medido:</b> {{ m.motivo }}</p> }
              }
            </section>

            <section class="ri-sec">
              <h2>El conteo</h2>
              <table class="ri-mini"><tbody>
                @for (f of filasDelConteo(); track f.k) {
                  <tr [title]="f.universo"><td>{{ f.k }}</td><td class="comm-num" [class.ri-nmv]="f.nm">{{ f.v }}</td></tr>
                }
              </tbody></table>
            </section>

            <section class="ri-sec">
              <h2>Documentos para Kepler</h2>
              <!-- Fuente única: GET counts/:id/ajuste-kepler (agente E). Aquí no se recalcula nada. -->
              @if (ajuste(); as k) {
                <table class="ri-mini"><tbody>
                  <tr><td>N-A-30 · entradas</td><td class="comm-num">{{ renglonesDe(k, 'N-A-30') | number }} renglones</td></tr>
                  <tr><td>N-D-30 · salidas</td><td class="comm-num">{{ renglonesDe(k, 'N-D-30') | number }} renglones</td></tr>
                  <tr><td>Neto del ajuste, sin IVA</td><td class="comm-num">{{ dinero(k.neto_sin_iva, true) }}</td></tr>
                  <tr><td>Fecha de los documentos</td><td class="comm-num">{{ k.fecha_documento }}{{ k.fecha_corte_fuente === 'created_at' ? ' (apertura)' : '' }}</td></tr>
                  <tr><td>Acuse (folio Kepler)</td><td class="comm-num">{{ lineaDeAcuse() }}</td></tr>
                  @if (k.se_resuelve_capturando.length) {
                    <tr><td>Se resuelven capturando el documento</td><td class="comm-num">{{ k.se_resuelve_capturando.length | number }} renglones</td></tr>
                  }
                </tbody></table>
                @if (!k.lotes.length) { <p class="ri-nota">Todavía no hay lotes generados.</p> }
              } @else { <p class="ri-nm"><b>No medido:</b> {{ errorAjuste() || 'no se leyó el ajuste a Kepler' }}</p> }
              <h3>No medido</h3>
              @if (noMedido().length) {
                <ul class="ri-nmlist">@for (n of noMedido(); track $index) { <li>{{ n }}</li> }</ul>
              } @else { <p class="ri-nota">Todo lo de este reporte se pudo medir.</p> }
            </section>
          </div>

          <!-- Faltantes y sobrantes por producto -->
          <section class="ri-sec no-print">
            <h2>Faltantes y sobrantes por producto</h2>
            <p class="ri-nota">Toca uno para ver de dónde viene. La misma lista sirve antes de cerrar, para investigar, y después, como constancia de qué se hizo.</p>
            @if (d.reporte?.diferencias_por_producto; as dp) {
              @if (!dp.medido) { <p class="ri-nm"><b>No medido del todo:</b> {{ dp.motivo }}</p> }
              <app-segmented [options]="opcionesFiltro()" [value]="filtro()" (valueChange)="filtrar($event)" ariaLabel="Filtrar diferencias" />
              <p-table [value]="renglonesFiltrados()" dataKey="item_id" [expandedRowKeys]="abiertos()"
                styleClass="surf-table surf-table--plain surf-table--sticky p-datatable-sm" [paginator]="renglonesFiltrados().length > 50" [rows]="50"
                [tableStyle]="{ 'min-width': '44rem' }">
                <ng-template #header>
                  <tr><th scope="col" class="ri-tg"><span class="sr-only">De dónde viene</span></th><th scope="col">Producto</th><th scope="col" class="comm-num">Libro al corte, en su unidad</th><th scope="col" class="comm-num">Contado, en su unidad</th>
                    <th scope="col" class="comm-num">Diferencia, en su unidad</th><th scope="col" class="comm-num">Costo sin IVA</th><th scope="col">Qué se hace</th></tr>
                </ng-template>
                <ng-template #body let-p let-expanded="expanded">
                  <tr class="ri-prod" (click)="abrir(p)">
                    <td class="ri-tg"><button type="button" class="ri-tgb" [attr.aria-expanded]="expanded" [attr.aria-label]="(expanded ? 'Cerrar' : 'Ver') + ' de dónde viene ' + (p.nombre || p.sku)"
                      (click)="$event.stopPropagation(); abrir(p)"><i [class]="expanded ? 'pi pi-chevron-down' : 'pi pi-chevron-right'" aria-hidden="true"></i></button></td>
                    <td><b>{{ p.nombre || p.sku }}</b><br><span class="ri-sub">SKU {{ p.sku }} · {{ p.causa || 'Sin causa' }}</span></td>
                    <td class="comm-num">{{ cant(p.libro, p.unidad) }}</td>
                    <td class="comm-num">{{ p.contado == null ? 'sin contar' : cant(p.contado, p.unidad) }}</td>
                    <td class="comm-num" [class.ri-neg]="p.diferencia < 0" [class.ri-pos]="p.diferencia > 0">{{ p.diferencia > 0 ? '+' : '' }}{{ cant(p.diferencia, p.unidad) }}</td>
                    <td class="comm-num" [class.ri-neg]="(p.valor_sin_iva ?? 0) < 0" [class.ri-pos]="(p.valor_sin_iva ?? 0) > 0">{{ p.valor_sin_iva == null ? 'sin costo' : dinero(p.valor_sin_iva, true) }}</td>
                    <td><p-tag [severity]="tonoQueSeHace(p)" [value]="resumenQueSeHace(p)" /></td>
                  </tr>
                </ng-template>
                <ng-template #expandedrow let-p>
                  <tr><td colspan="7">
                    @switch (rastroDe(p.item_id).estado) {
                      @case ('cargando') { <p class="ri-nota" aria-busy="true">Leyendo el rastro…</p> }
                      @case ('error') { <p class="ri-nm" role="alert">No se pudo leer el rastro: {{ errorDeRastro(p.item_id) }}</p> }
                      @default {
                        <div class="ri-trail">
                          <div>
                            <b>De dónde viene</b>
                            <ul class="ri-steps">
                              @for (s of pasosDelRastro(p.item_id); track $index) { <li [class.ri-key]="s.clave" [class.ri-nmv]="s.nm">{{ s.texto }}</li> }
                            </ul>
                          </div>
                          <div class="ri-todo">
                            <b>Causa: {{ p.causa || 'sin causa asignada' }}</b>
                            {{ p.que_se_hace.texto }}
                          </div>
                        </div>
                      }
                    }
                  </td></tr>
                </ng-template>
                <ng-template #emptymessage><tr><td colspan="7" class="ri-nota">Sin diferencias en este filtro.</td></tr></ng-template>
              </p-table>
            }
          </section>

          <section class="ri-sec">
            <h2>Controles</h2>
            <table class="ri-mini ri-ctl">
              <thead><tr><th scope="col">Control</th><th scope="col">Resultado</th></tr></thead>
              <tbody>@for (c of controles(); track c.k) { <tr [title]="c.universo"><td>{{ c.k }}</td><td [class.ri-nmv]="c.nm">{{ c.v }}</td></tr> }</tbody>
            </table>
          </section>

          <div class="ri-firmas">
            <div class="ri-firma">Capitán</div>
            <div class="ri-firma">Encargado de la tienda (testigo)</div>
            <div class="ri-firma">Contraloría (aprueba el ajuste)</div>
          </div>
        }
      </app-load-state>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .ri { display: flex; flex-direction: column; gap: var(--sp-4); container-type: inline-size; }
    .ri-head { align-items: flex-start; }
    .ri-meta { color: var(--fg-2); font-size: var(--fs-sm); margin: var(--sp-1) 0 0; }
    .ri-acciones { display: flex; gap: var(--sp-2); align-items: center; flex-wrap: wrap; }
    .ri-frase { font-size: var(--fs-lg); color: var(--fg-1); margin: 0; max-width: 60rem; }
    .ri-sec h2 { font-size: var(--fs-h3); margin: 0 0 var(--sp-2); }
    .ri-sec h3 { font-size: var(--fs-sm); margin: var(--sp-4) 0 var(--sp-1); }
    .ri-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); gap: var(--sp-6); }
    .ri-nota { color: var(--fg-2); font-size: var(--fs-xs); margin: var(--sp-1) 0; }
    .ri-nm { color: var(--fg-1); font-size: var(--fs-sm); border-left: 3px solid var(--warn-fg, var(--border-color)); padding: var(--sp-1) var(--sp-3); margin: var(--sp-2) 0; }
    .ri-nmv { color: var(--fg-2); font-style: italic; }
    .ri-nmlist { margin: 0; padding-left: var(--sp-5); font-size: var(--fs-sm); color: var(--fg-2); }
    .ri-neg { color: var(--bad-fg); font-weight: 600; }
    .ri-pos { color: var(--ok-fg); font-weight: 600; }
    .ri-sub { color: var(--fg-2); font-size: var(--fs-xs); }
    .ri-mini { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .ri-mini th { text-align: left; color: var(--fg-2); font-weight: 600; font-size: var(--fs-xs); padding: var(--sp-1) var(--sp-2); border-bottom: 1px solid var(--border-color); }
    .ri-mini td { padding: var(--sp-1) var(--sp-2); border-bottom: 1px solid var(--border-color); vertical-align: top; }
    .comm-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ri-wf { display: flex; flex-direction: column; gap: var(--sp-1); }
    .ri-wfr { display: grid; grid-template-columns: minmax(10rem, 16rem) minmax(0, 1fr) 8rem; gap: var(--sp-3); align-items: center; font-size: var(--fs-sm); }
    .ri-wfb { position: relative; height: 0.9rem; background: var(--overlay-hover); border-radius: var(--r-sm); }
    .ri-wfbar { position: absolute; top: 0; bottom: 0; border-radius: var(--r-sm); min-width: 2px; }
    .ri-base { background: var(--fg-2); }
    .ri-neg.ri-wfbar { background: var(--bad-fg); }
    .ri-pos.ri-wfbar { background: var(--ok-fg); }
    .ri-prod { cursor: pointer; }
    .ri-tg { width: 2.5rem; }
    .ri-tgb { background: none; border: 0; color: var(--fg-2); cursor: pointer; padding: var(--sp-1); border-radius: var(--r-sm); min-width: 2rem; min-height: 2rem; }
    .ri-tgb:focus-visible { outline: 2px solid var(--action); outline-offset: 1px; }
    @media (pointer: coarse) { .ri-tgb { min-width: 44px; min-height: 44px; } }
    .ri-trail { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: var(--sp-5); padding: var(--sp-2) var(--sp-1) var(--sp-3); }
    .ri-steps { list-style: none; margin: var(--sp-2) 0 0; padding: 0; border-left: 2px solid var(--border-color); }
    .ri-steps li { position: relative; padding: 0 0 var(--sp-2) var(--sp-4); font-size: var(--fs-sm); }
    .ri-steps li::before { content: ''; position: absolute; left: -6px; top: 6px; width: 10px; height: 10px; border-radius: 50%; background: var(--fg-2); }
    .ri-steps li.ri-key::before { background: var(--action); }
    .ri-todo { background: var(--overlay-hover); border-radius: var(--r-md); padding: var(--sp-3); font-size: var(--fs-sm); }
    .ri-todo b { display: block; margin-bottom: var(--sp-1); }
    .ri-firmas { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-6); margin-top: var(--sp-8); }
    .ri-firma { border-top: 1px solid var(--fg-1); padding-top: var(--sp-1); font-size: var(--fs-sm); color: var(--fg-2); min-height: 3rem; }
    @container (max-width: 40rem) {
      .ri-trail, .ri-firmas { grid-template-columns: minmax(0, 1fr); }
      .ri-wfr { grid-template-columns: minmax(0, 1fr) 7rem; }
      .ri-wfb { grid-column: 1 / -1; }
    }
    @media print {
      .no-print { display: none !important; }
      .ri { gap: var(--sp-2); }
      .ri-cols { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
  `],
})
export class ComercialInventoryIndicadoresComponent {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly base = `${environment.apiUrl}/commercial/inventory/counts`;

  readonly countId = signal<string>('');
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly datos = signal<IndicadoresDelInventario | null>(null);
  /** El ajuste a Kepler: `GET counts/:id/ajuste-kepler` (agente E), la única fuente de lotes y acuse. */
  readonly ajuste = signal<AjusteResumen | null>(null);
  readonly errorAjuste = signal<string | null>(null);
  readonly filtro = signal<Filtro>('todos');
  readonly abiertos = signal<Record<string, boolean>>({});
  readonly rastros = signal<Record<string, Rastro>>({});

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((pm) => {
      this.countId.set(pm.get('id') ?? '');
      this.cargar();
    });
  }

  cargar(): void {
    const id = this.countId();
    if (!id) {
      this.error.set('Falta el folio en la dirección.');
      return;
    }
    this.cargando.set(true);
    this.error.set(null);
    const horas = this.route.snapshot.queryParamMap.get('horas');
    this.http
      .get<IndicadoresDelInventario>(`${this.base}/${id}/indicators`, { params: horas ? { horas } : {} })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (d) => {
          this.cargarAjuste(id);
          this.datos.set(d);
          this.rastros.set({});
          this.abiertos.set({});
          if (!d.lectura.ok) this.error.set(d.lectura.error);
          this.cargando.set(false);
        },
        error: (e: { error?: { message?: string }; message?: string }) => {
          this.error.set(e?.error?.message ?? e?.message ?? 'Error al leer el reporte');
          this.cargando.set(false);
        },
      });
  }

  private cargarAjuste(id: string): void {
    this.errorAjuste.set(null);
    this.http
      .get<AjusteResumen>(`${this.base}/${id}/ajuste-kepler`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (k) => this.ajuste.set(k),
        error: (e: { error?: { message?: string }; message?: string }) => {
          this.ajuste.set(null);
          this.errorAjuste.set(e?.error?.message ?? e?.message ?? 'error');
        },
      });
  }

  imprimir(): void {
    window.print();
  }

  // ── Formato ───────────────────────────────────────────────────────────────────────────────
  dinero(n: number | null | undefined, conSigno = false): string {
    if (n == null) return 'No medido';
    const v = Number(n);
    const t = (Math.abs(v) >= 100 ? MXN : MXN2).format(Math.abs(v));
    return `${v < 0 ? '−' : conSigno && v > 0 ? '+' : ''}${t}`;
  }
  cant(n: number, u: string | null): string {
    return `${n < 0 ? '−' : ''}${NUM.format(Math.abs(Number(n)))}${u ? ` ${u.toLowerCase()}` : ''}`;
  }
  motivo<T>(x: IndicadorICR<T> | null | undefined): string {
    return !x ? 'no se leyó' : x.medido ? '' : x.motivo;
  }
  private hora(iso: string | null | undefined): string {
    if (!iso) return '';
    return new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  // ── Encabezado y frase ────────────────────────────────────────────────────────────────────
  readonly lineaDeCorte = computed(() => {
    const e = this.datos()?.reporte?.encabezado;
    if (!e || !e.corte_en) return 'corte: no medido';
    return e.corte_origen === 'corte' ? `corte ${this.hora(e.corte_en)}` : `corte ${this.hora(e.corte_en)} (hora de apertura: el folio no tiene hora de corte)`;
  });
  readonly lineaDeCierre = computed(() => {
    const c = this.datos()?.reporte?.encabezado?.cerrado_en;
    return c ? `cerrado ${this.hora(c)}` : 'sigue abierto';
  });
  readonly lineaDeAcuse = computed(() => {
    const k = this.ajuste();
    if (!k) return 'acuse Kepler: no medido';
    const vivos = k.lotes.filter((l) => l.estado !== 'contraajustado' && l.estado !== 'sin_generar');
    if (!vivos.length) return 'acuse Kepler: sin lotes generados';
    if (k.terminado) return `acuse Kepler: ${vivos.map((l) => l.kepler_folio).filter(Boolean).join(', ') || 'acusado'}`;
    const acusados = vivos.filter((l) => l.estado === 'acusado').length;
    return `acuse Kepler pendiente (${acusados} de ${vivos.length} lotes)`;
  });
  /** Renglones de un documento en los lotes VIVOS (los contraajustados no suman). */
  renglonesDe(k: AjusteResumen, doc: string): number {
    return k.lotes.filter((l) => l.documento === doc && l.estado !== 'contraajustado').reduce((s, l) => s + l.renglones, 0);
  }

  readonly frase = computed(() => {
    const d = this.datos();
    if (!d) return '';
    const dif = d.diferencia;
    const cuadre = d.folio?.tipo === 'full';
    const pre = d.folio?.status === 'reconciled' ? 'La existencia quedó en lo contado.' : cuadre ? 'Si se cerrara ahora,' : 'Hasta ahora,';
    if (!dif.medido && !dif.parcial) return `${pre} la diferencia no se pudo medir: ${dif.motivo}.`;
    const v = dif.medido ? dif.valor : dif.parcial;
    if (!v) return '';
    const neta = v.neta_sin_iva;
    const que = neta < 0 ? `faltaron ${this.dinero(-neta)}` : neta > 0 ? `sobraron ${this.dinero(neta)}` : 'faltantes y sobrantes se compensan';
    const pct = v.bruta_pct_del_inventario != null && v.inventario_teorico_sin_iva > 0
      ? ` (${(Math.abs(neta) / v.inventario_teorico_sin_iva * 100).toFixed(1)} % del inventario)` : '';
    const parcial = dif.medido ? '' : ` No incluye todo: ${dif.motivo}.`;
    return `${pre} ${que} a costo sin IVA${pct}; la diferencia bruta, sumando faltantes y sobrantes sin compensar, es de ${this.dinero(v.bruta_sin_iva)}.${parcial}`;
  });

  readonly cifras = computed<MetricStripItem[]>(() => {
    const d = this.datos();
    if (!d) return [];
    const nm = (label: string, motivo: string): MetricStripItem => ({ label, value: 'No medido', format: 'text', state: 'no_medido', stateNote: motivo });
    const dif = d.diferencia;
    const v = dif.medido ? dif.valor : dif.parcial;
    const items: MetricStripItem[] = [];
    if (v) {
      items.push({ label: 'Diferencia neta, costo sin IVA', value: v.neta_sin_iva, format: 'currency', tone: v.neta_sin_iva < 0 ? 'bad' : v.neta_sin_iva > 0 ? 'ok' : 'default', state: dif.medido ? 'medido' : 'parcial', stateNote: dif.medido ? undefined : dif.motivo });
      items.push({ label: 'Diferencia bruta, costo sin IVA', value: v.bruta_sin_iva, format: 'currency', state: dif.medido ? 'medido' : 'parcial', stateNote: dif.medido ? undefined : dif.motivo, sub: v.bruta_pct_del_inventario != null ? `${v.bruta_pct_del_inventario} % del inventario` : undefined });
    } else {
      items.push(nm('Diferencia neta, costo sin IVA', this.motivo(dif)), nm('Diferencia bruta, costo sin IVA', this.motivo(dif)));
    }
    const ex = d.exactitud;
    const lb = d.linea_base;
    items.push(ex.medido
      ? { label: 'Exactitud sin diferencia', value: `${ex.valor.exacta_pct} %`, format: 'text', sub: lb.medido ? `línea base ${lb.valor.pct} % (${lb.valor.fecha})` : 'línea base: no medida', stateNote: ex.universo }
      : nm('Exactitud sin diferencia', ex.motivo));
    const co = d.cobertura;
    items.push(co.medido
      ? { label: 'Ubicaciones cerradas (todas sus vueltas)', value: `${co.valor.cerradas} de ${co.valor.total}`, format: 'text', tone: co.valor.cerradas === co.valor.total ? 'ok' : 'warn' }
      : nm('Ubicaciones cerradas', co.motivo));
    const ng = d.reporte?.negativos_a_lo_contado;
    items.push(ng?.medido ? { label: 'Productos negativos en Kepler llevados a lo contado', value: ng.valor.renglones, format: 'number', sub: 'productos' } : nm('Negativos de Kepler', this.motivo(ng)));
    return items;
  });

  // ── Cascada ───────────────────────────────────────────────────────────────────────────────
  readonly cascada = computed((): { medido: boolean; motivo: string; valor: CascadaDelLibroAlConteo | null } | null => {
    const c = this.datos()?.reporte?.cascada;
    if (!c) return null;
    if (c.medido) return { medido: true, motivo: '', valor: c.valor };
    return c.parcial ? { medido: false, motivo: c.motivo, valor: c.parcial } : null;
  });

  pasosCascada(v: CascadaDelLibroAlConteo): { clave: string; rotulo: string; desde: number; ancho: number; tono: 'base' | 'neg' | 'pos'; texto: string }[] {
    const pasos = v.pasos;
    let corrida = v.libro_sin_iva;
    const puntos = [v.libro_sin_iva, v.contado_sin_iva];
    for (const p of pasos) { corrida += p.valor_sin_iva; puntos.push(corrida); }
    const max = Math.max(...puntos);
    const minimo = Math.min(...puntos);
    const piso = Math.max(0, minimo - (max - minimo) * 0.5);
    const span = max - piso || 1;
    const x = (n: number): number => ((n - piso) / span) * 100;
    const out: { clave: string; rotulo: string; desde: number; ancho: number; tono: 'base' | 'neg' | 'pos'; texto: string }[] = [
      { clave: 'libro', rotulo: 'Libro de Kepler al corte', desde: 0, ancho: x(v.libro_sin_iva), tono: 'base', texto: this.dinero(v.libro_sin_iva) },
    ];
    corrida = v.libro_sin_iva;
    pasos.forEach((p, i) => {
      const a = corrida;
      corrida += p.valor_sin_iva;
      out.push({
        clave: `p${i}`,
        rotulo: `${p.tipo === 'faltante' ? 'Faltante' : 'Sobrante'} · ${p.causa ?? 'sin causa asignada'} (${p.renglones})`,
        desde: x(Math.min(a, corrida)),
        ancho: Math.abs(x(corrida) - x(a)),
        tono: p.valor_sin_iva < 0 ? 'neg' : 'pos',
        texto: this.dinero(p.valor_sin_iva, true),
      });
    });
    out.push({ clave: 'contado', rotulo: 'Contado', desde: 0, ancho: x(v.contado_sin_iva), tono: 'base', texto: this.dinero(v.contado_sin_iva) });
    return out;
  }

  // ── El conteo, no medido y controles ──────────────────────────────────────────────────────
  readonly filasDelConteo = computed(() => {
    const d = this.datos();
    if (!d) return [];
    const r = d.reporte;
    const f = <T>(k: string, x: IndicadorICR<T> | undefined, v: (y: T) => string) =>
      ({ k, v: !x ? 'No medido' : x.medido ? v(x.valor) : 'No medido', nm: !x || !x.medido, universo: !x ? '' : x.medido ? x.universo : `${x.motivo}. ${x.universo}` });
    return [
      f('Personas', r?.conteo, (c) => String(c.personas)),
      f('Horas de conteo', r?.conteo, (c) => (c.horas == null ? 'No medido' : String(c.horas))),
      f('Capturas por hora, mediana', d.ritmo, (x) => `${x.mediana}`),
      f('Minutos por ubicación, mediana', d.tiempo_por_ubicacion, (x) => `${x.mediana_min}`),
      f('Productos que cambiaron entre vueltas', d.cambio_entre_vueltas, (x) => `${x.pct} %`),
      f('Pasan a cero (sin contar o en cero)', d.pasan_a_cero, (x) => `${x.renglones}`),
      f('Pasaron a cero tras recuento', r?.pasados_a_cero_tras_recuento, (x) => `${x.renglones}`),
      f('Intervenciones del supervisor', d.intervenciones, (x) => `${x.liberaciones + x.cantidades_fijadas_a_mano}`),
      {
        k: `Cuadrilla recomendada, vuelta en ${d.cuadrilla.medido ? d.cuadrilla.valor.horas : d.cuadrilla.parcial?.horas ?? '—'} h`,
        v: d.cuadrilla.medido ? `${d.cuadrilla.valor.personas}` : d.cuadrilla.parcial ? `al menos ${d.cuadrilla.parcial.personas}` : 'No medido',
        nm: !d.cuadrilla.medido,
        universo: d.cuadrilla.medido ? d.cuadrilla.universo : `${d.cuadrilla.motivo}. ${d.cuadrilla.universo}`,
      },
    ];
  });

  readonly noMedido = computed(() => {
    const d = this.datos();
    if (!d) return [];
    const out: string[] = [];
    const dif = d.diferencia;
    if (dif.medido === false && dif.parcial && dif.parcial.renglones_sin_costo > 0)
      out.push(`${dif.parcial.renglones_sin_costo} productos con diferencia sin costo en Kepler: su cantidad sí se ajusta, pero no entran a los pesos.`);
    const todos: [string, IndicadorICR<unknown> | undefined][] = [
      ['Diferencia', d.diferencia], ['Exactitud', d.exactitud], ['Línea base', d.linea_base], ['Cobertura', d.cobertura],
      ['Pasan a cero', d.pasan_a_cero], ['Cambio entre vueltas', d.cambio_entre_vueltas], ['Ritmo', d.ritmo],
      ['Tiempo por ubicación', d.tiempo_por_ubicacion], ['Cuadrilla', d.cuadrilla], ['Recuento', d.reporte?.pasados_a_cero_tras_recuento],
    ];
    for (const [k, x] of todos) if (x && !x.medido) out.push(`${k}: ${x.motivo}.`);
    return out;
  });

  readonly controles = computed(() => {
    const c = this.datos()?.reporte?.controles;
    if (!c) return [];
    const f = <T>(k: string, x: IndicadorICR<T>, v: (y: T) => string) =>
      ({ k, v: x.medido ? v(x.valor) : `No medido: ${x.motivo}`, nm: !x.medido, universo: x.universo });
    return [
      f('Acta de cobertura firmada', c.actas_firmadas, (x) => `${x.firmas} firma(s), la última ${this.hora(x.ultima_en)}`),
      f('Muestra por zona', c.muestras, (x) => `${x.revisadas} revisiones en ${x.zonas} zona(s), ${x.fallas} con falla`),
      f('Separación de funciones', c.segregacion, (x) => (x.reconcilio_quien_conto ? 'Quien reconcilió también contó en el folio' : 'Quien reconcilió no contó ni capturó')),
      f('Diferencias con causa', c.con_causa, (x) => `${x.pct} % (${x.con_causa} de ${x.con_diferencia})`),
    ];
  });

  // ── Lista por producto y rastro ───────────────────────────────────────────────────────────
  private readonly renglones = computed<readonly DiferenciaDeProducto[]>(() => {
    const dp = this.datos()?.reporte?.diferencias_por_producto;
    if (!dp) return [];
    return dp.medido ? dp.valor.renglones : dp.parcial?.renglones ?? [];
  });
  readonly renglonesFiltrados = computed(() => {
    const f = this.filtro();
    const rs = this.renglones();
    return f === 'todos' ? [...rs] : rs.filter((r) => (f === 'faltantes' ? r.diferencia < 0 : r.diferencia > 0));
  });
  readonly opcionesFiltro = computed<SegOption[]>(() => {
    const rs = this.renglones();
    return [
      { label: 'Todos', value: 'todos', count: rs.length },
      { label: 'Faltantes (−)', value: 'faltantes', count: rs.filter((r) => r.diferencia < 0).length },
      { label: 'Sobrantes (+)', value: 'sobrantes', count: rs.filter((r) => r.diferencia > 0).length },
    ];
  });
  filtrar(v: string): void {
    this.filtro.set(v === 'faltantes' || v === 'sobrantes' ? v : 'todos');
  }

  resumenQueSeHace(p: DiferenciaDeProducto): string {
    return p.que_se_hace.texto.split('.')[0];
  }
  tonoQueSeHace(p: DiferenciaDeProducto): 'danger' | 'warn' | 'info' | 'secondary' {
    if (p.que_se_hace.codigo === 'sin_causa' || p.que_se_hace.codigo === 'asignar_causa') return 'warn';
    if (p.que_se_hace.investigar) return 'danger';
    if (p.que_se_hace.documento == null) return 'info';
    return 'secondary';
  }

  abrir(p: DiferenciaDeProducto): void {
    const id = p.item_id;
    const abierto = !!this.abiertos()[id];
    this.abiertos.update((a) => {
      const n = { ...a };
      if (abierto) delete n[id];
      else n[id] = true;
      return n;
    });
    if (abierto || this.rastros()[id]?.estado === 'ok') return;
    this.rastros.update((r) => ({ ...r, [id]: { estado: 'cargando' } }));
    this.http
      .get<RastroDelRenglon>(`${this.base}/${this.countId()}/items/${id}/trail`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => this.rastros.update((x) => ({ ...x, [id]: r.lectura.ok ? { estado: 'ok', r } : { estado: 'error', error: r.lectura.error } })),
        error: (e: { error?: { message?: string }; message?: string }) =>
          this.rastros.update((x) => ({ ...x, [id]: { estado: 'error', error: e?.error?.message ?? e?.message ?? 'error' } })),
      });
  }

  rastroDe(id: string): Rastro {
    return this.rastros()[id] ?? { estado: 'cargando' };
  }
  errorDeRastro(id: string): string {
    const r = this.rastros()[id];
    return r?.estado === 'error' ? r.error : '';
  }

  pasosDelRastro(id: string): { texto: string; clave: boolean; nm: boolean }[] {
    const x = this.rastros()[id];
    if (!x || x.estado !== 'ok') return [];
    const r = x.r;
    const u = r.item?.unidad ?? null;
    const out: { texto: string; clave: boolean; nm: boolean }[] = [];
    if (r.item) out.push({ texto: `Libro de Kepler al corte: ${this.cant(r.item.libro_al_corte, u)}${r.item.libro_al_corte < 0 ? ' (negativo)' : ''}`, clave: false, nm: false });
    if (r.vueltas.medido) {
      if (!r.vueltas.valor.length) out.push({ texto: 'Vueltas: nadie lo capturó', clave: false, nm: false });
      for (const c of r.vueltas.valor)
        out.push({
          texto: `Vuelta ${c.vuelta}${c.clase === 'undo' ? ' · deshizo una captura' : c.clase === 'add' ? ' · sumó' : ''}${c.viva || c.clase === 'undo' ? '' : ' (ya no cuenta)'}: ${c.cantidad == null ? '—' : this.cant(c.cantidad, u)}${c.unidad && c.factor == null ? ` (en ${c.unidad} sin equivalencia)` : ''} · ${c.persona ?? 'sin nombre'} en ${c.ubicacion ?? 'sin ubicación'} · ${this.hora(c.en)}`,
          clave: false,
          nm: !c.viva && c.clase !== 'undo',
        });
    } else out.push({ texto: `Vueltas: no medido (${r.vueltas.motivo})`, clave: false, nm: true });
    if (r.recuentos.medido) {
      for (const c of r.recuentos.valor)
        out.push({ texto: `Recuento (${c.lista.replace(/_/g, ' ')}): ${c.resultado === 'no_esta' ? 'no está' : 'encontrado'} · ${c.persona ?? ''} en ${c.ubicacion ?? 'toda la tienda'}`, clave: false, nm: false });
    } else out.push({ texto: `Recuento: no medido (${r.recuentos.motivo})`, clave: false, nm: true });
    if (r.fijado_a_mano.medido && r.fijado_a_mano.valor)
      out.push({ texto: `Fijado a mano: ${this.cant(r.fijado_a_mano.valor.cantidad, u)} · ${r.fijado_a_mano.valor.persona ?? ''}${r.fijado_a_mano.valor.notas ? ` · «${r.fijado_a_mano.valor.notas}»` : ''}`, clave: false, nm: false });
    if (r.documentos_kepler.medido) {
      if (!r.documentos_kepler.valor.length) out.push({ texto: 'Kepler: sin documentos de este producto alrededor del corte, sin tránsito', clave: false, nm: false });
      for (const doc of r.documentos_kepler.valor)
        out.push({
          texto: `Kepler ${doc.lado === 'transito' ? 'en tránsito' : doc.lado === 'antes' ? 'antes del corte' : doc.lado === 'despues' ? 'después del corte' : 'sin hora'}: ${doc.doc_label} (${doc.doc_class ?? doc.direccion}) ${NUM.format(doc.cantidad)}${doc.unidad ? ` ${doc.unidad.toLowerCase()}` : ''} · ${doc.capturado_en ?? doc.fecha}`,
          clave: doc.lado === 'transito' || doc.lado === 'despues',
          nm: false,
        });
    } else out.push({ texto: `Kepler alrededor del corte: no medido (${r.documentos_kepler.motivo})`, clave: false, nm: true });
    const v = r.venta_desde_ultimo_conteo;
    if (v.medido)
      out.push({
        texto: v.valor.vendio == null ? 'Venta desde el último conteo: no se sabe' : v.valor.vendio ? `Venta desde el último conteo (${v.valor.ultimo_acta}): sí, la última el ${v.valor.ultima_venta}` : `Venta desde el último conteo (${v.valor.ultimo_acta}): no`,
        clave: true,
        nm: v.valor.vendio == null,
      });
    else out.push({ texto: `Venta desde el último conteo: no medido (${v.motivo})`, clave: false, nm: true });
    return out;
  }
}
