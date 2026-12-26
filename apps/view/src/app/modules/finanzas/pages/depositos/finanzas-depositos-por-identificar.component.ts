import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, Injector, OnInit, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { ToastModule } from 'primeng/toast';
import { catchError, distinctUntilChanged, map, of, startWith, switchMap, timer, type Observable, type Subscription } from 'rxjs';
import { COLAS_DE_DEPOSITO, MAX_DIAS_DE_DEPOSITOS } from '@megadulces/contracts';
import type {
  ColaDeDeposito, DepositoNoGuardadoDto, DepositoPorIdentificarDto, DepositosPorIdentificarDto, RespuestaDePersona, ResultadoDeIdentificarDto,
} from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';

import { Permission } from '../../../../core/constants/permissions';
import type { HasUnsavedChanges } from '../../../../core/guards/unsaved-changes.guard';
import { PermissionsService } from '../../../../core/services/permissions.service';
import { FreshnessPillComponent } from '../../../../shared/components/freshness-pill/freshness-pill.component';
import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../../shared/components/metric-strip/metric-strip.component';
import { PageTabsComponent } from '../../../../shared/components/page-tabs/page-tabs.component';
import { money } from '../../../../shared/util';
import { BANCOS_CONCILIACION_TABS } from '../../bancos-conciliacion-tabs';
import { DeQuienEsDepositoComponent } from '../../components/de-quien-es-deposito.component';
import { RangoDeLlegadaComponent, rangoDeLaUrl, type RangoDeLlegada } from '../../components/rango-de-llegada.component';
import { DepositosPorIdentificarApi } from '../../depositos-por-identificar.service';
import { LISTA, LISTA_DE, buscables, cuando, cuentaDe, cuentasAtrasadas, cuentasConHueco, dePeriodo, diaCorto, enUnaLinea, leerImporte, ordenar, periodo, plural, porCuenta, porQue, quienGano, sumar } from './depositos.ui';

type Fila = DepositoPorIdentificarDto & { cuenta_t: string; concepto: string };
interface Reciente { act_id: string; que: string; importe: number }
/** Un depósito que no se guardó. `sobre`: la respuesta que ganó, si a esta persona le toca corregirla. */
interface Caso { deposito: Fila | null; id: string; ya: boolean; texto: string; sobre: string | null }
/** Lo que no se guardó y con qué respuesta se intentó, para corregirlo sin volver a capturar. */
interface Aviso { casos: Caso[]; respuesta: RespuestaDePersona | null }
/** Lo que hay con ese importe en las listas de otros. */
type OtraLista = { estado: 'nada' | 'buscando' | 'error' } | { estado: 'lista'; importe: number; total: number; depositos: Fila[] };
interface Envio {
  depositos: readonly Fila[];
  pedir: (ids: string[]) => Observable<ResultadoDeIdentificarDto>;
  /** `null` = se pasó a otra lista: no hay respuesta que corregir. */
  respuesta: RespuestaDePersona | null;
  /** «identificado», «identificados»: lo que dice el aviso de que se guardó. */
  hecho: [string, string];
  /** Se intenta otra vez un caso del aviso: los demás siguen ahí hasta que alguien los vea. */
  delAviso?: boolean;
}

const filaDe = (d: DepositoPorIdentificarDto): Fila => ({ ...d, cuenta_t: cuentaDe(d), concepto: d.dice ?? d.pista?.texto ?? '' });

/**
 * `[CSU.51]` R1 — **Depósitos por identificar** (`/finanzas/depositos-por-identificar`), bandeja. Contesta *¿de quién son los
 * depósitos que me tocan?*: se marcan, se dice de quién son y sigue el resto. Anexo FB de CSU §17 (D10–D15 firmadas por Edgar
 * y la lámina por Francisco, 2026-12-16).
 *
 * Cada quien ve sólo su lista (D10): la gestora, las sucursales; telemarketing y Crédito, los clientes; Tesorería, las tres.
 * ⛔ Nadie ve aquí el saldo de una cuenta, y nada de esto se escribe en Kepler.
 */
@Component({
  selector: 'app-finanzas-depositos-por-identificar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, ButtonModule, InputTextModule, TableModule, ToastModule, FreshnessPillComponent, LoadStateComponent, MetricStripComponent, PageTabsComponent,
    DeQuienEsDepositoComponent, RangoDeLlegadaComponent],
  providers: [MessageService],
  template: `
    <p-toast />
    <div class="surf-page in">
      <header class="surf-page-head">
        <div class="surf-page-head-text"><h1>Depósitos por identificar</h1></div>
        <div class="dp-cab">
          <a class="dp-link" routerLink="/finanzas/depositos-identificados" [queryParams]="losQueSeVen()">Ver identificados</a>
          <app-freshness-pill measures="fetch" [since]="leidoEn()" />
          <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary dp-tap" [loading]="cargando()" (click)="cargar()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar</span></button>
        </div>
      </header>

      <app-page-tabs [tabs]="pestanas" />

      <div class="dp-resp">@if (respuesta(); as r) { <h2>{{ r.titulo }}</h2><p>{{ r.detalle }}</p> }</div>

      @if (listas().length > 1) {
        <app-metric-strip [items]="listas()" [instant]="true" ariaLabel="Por identificar en cada lista" [selected]="cola()" (drill)="verLista($any($event))" />
      }

      <div class="dp-marco"><div class="dp-dos">
        <section class="dp-bloque dt-scope" aria-label="Depósitos">
          @if (cuentas().length) {
            <fieldset class="dp-cuentas"><legend class="sr-only">Cuenta</legend>
              <label class="dp-chip"><input type="radio" name="dp-cuenta" [checked]="!cuenta()" (change)="verCuenta('')" /><span>Todas <span class="dp-n">{{ filas().length.toLocaleString('es-MX') }}</span></span></label>
              @for (c of cuentas(); track c.cuenta) {
                <label class="dp-chip"><input type="radio" name="dp-cuenta" [checked]="cuenta() === c.cuenta" (change)="verCuenta(c.cuenta)" /><span>{{ c.cuenta }} <span class="dp-n">{{ c.n.toLocaleString('es-MX') }}</span></span></label>
              }
            </fieldset>
          }
          <div class="dp-filtros">
            @if (filas().length || q() || cola() === 'telemarketing') { <div class="dp-campo dp-buscar"><label for="dp-q">Buscar</label>
              <input pInputText id="dp-q" type="search" autocomplete="off" enterkeyhint="search" [ngModel]="q()" (ngModelChange)="q.set($event)" (keydown.escape)="q.set('')" [placeholder]="conConcepto() ? 'Importe, concepto o referencia' : 'Importe o referencia'" /></div> }
            <app-rango-de-llegada [rango]="rangoVisto()" (cambio)="verDias($event)" />
            @if (comparte()) { <span class="dp-nota">En esta cuenta también depositan clientes</span> }
          </div>

          @if (avisoOtraLista(); as a) { <p class="dp-nota dp-otra-n" role="status">{{ a }}</p> }
          @if (enOtraLista().length) {
            <div class="dp-otra" role="status">
              @for (o of enOtraLista(); track o.id) {
                <div class="dp-otra-r"><span><span class="dp-sub">Hoy en la lista {{ LISTA[o.cola].de }}</span><span>{{ o.cuenta_t }}, {{ diaCorto(o.fecha).toLowerCase() }}</span><strong class="num">{{ money(o.importe) }}</strong></span>
                  <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary dp-tap" (click)="esDeMiCliente(o)" [attr.aria-label]="(estaMarcado(o.id) ? 'Quitar el de ' : 'Es de mi cliente, ') + money(o.importe)"><span class="p-button-label">{{ estaMarcado(o.id) ? 'Quitar' : 'Es de mi cliente' }}</span></button></div>
              }
            </div>
          }

          <app-load-state [loading]="!datos() && !err()" [error]="err()" [isEmpty]="false" [skeletonRows]="10" (retry)="cargar()">
            @if (visibles().length) {
              <p-table [value]="visibles()" size="small" class="surf-table surf-table--sticky dt-stack dt-aire dp-tabla" dataKey="id" [rowTrackBy]="porId" selectionMode="multiple" [metaKeySelection]="false" [selectionPageOnly]="true" [rowHover]="true"
                       [selection]="marcados()" (selectionChange)="marcar($event)" [paginator]="visibles().length > 50" [rows]="50" [pageLinks]="3" [showCurrentPageReport]="true" currentPageReportTemplate="{first}–{last} de {totalRecords}">
                <ng-template #header><tr>
                  <th scope="col" class="dp-chk"><label class="dp-todos"><p-table-header-checkbox ariaLabel="Marcar los que se ven" /></label></th>
                  <th scope="col" pSortableColumn="fecha">Llegó <p-sort-icon field="fecha" /></th>
                  @if (conCuenta()) { <th scope="col" pSortableColumn="cuenta_t">Cuenta <p-sort-icon field="cuenta_t" /></th> }
                  <th scope="col" pSortableColumn="referencia">Referencia <p-sort-icon field="referencia" /></th>
                  <th scope="col" pSortableColumn="como_entro">Cómo entró <p-sort-icon field="como_entro" /></th>
                  @if (conConcepto()) { <th scope="col" pSortableColumn="concepto">Concepto <p-sort-icon field="concepto" /></th> }
                  <th scope="col" class="ta-r comm-num dp-th-imp" pSortableColumn="importe">Importe con impuestos <p-sort-icon field="importe" /></th>
                </tr></ng-template>
                <ng-template #body let-d>
                  <tr class="dp-fila" [pSelectableRow]="d" [attr.data-id]="d.id">
                    <td role="cell" class="dp-chk"><p-table-checkbox [value]="d" [ariaLabel]="'Marcar ' + money(d.importe) + ' del ' + diaCorto(d.fecha)" /></td>
                    <td role="cell" class="dp-nw" data-label="Llegó">{{ diaCorto(d.fecha) }}</td>
                    @if (conCuenta()) { <td role="cell" class="dp-nw" data-label="Cuenta">{{ d.cuenta_t }}</td> }
                    <td role="cell" class="num" data-label="Referencia">{{ d.referencia ?? '—' }}</td>
                    <td role="cell" data-label="Cómo entró"><div>{{ d.como_entro }}@if (!conConcepto() && d.pasado) { <span class="dp-sub">{{ pasadoPor(d) }}</span> }</div></td>
                    @if (conConcepto()) { <td role="cell" data-label="Concepto"><div class="dp-concepto">{{ d.concepto || (d.pasado ? '' : '—') }}@if (d.pasado) { <span class="dp-sub">{{ pasadoPor(d) }}</span> }</div></td> }
                    <td role="cell" class="ta-r num" data-label="Importe con impuestos">{{ money(d.importe) }}</td>
                  </tr>
                </ng-template>
                <ng-template #footer><tr class="dp-pie">
                  <td role="cell"></td>
                  <td role="cell" [attr.colspan]="3 + (conCuenta() ? 1 : 0) + (conConcepto() ? 1 : 0)">{{ cuantos() }}</td>
                  <td role="cell" class="ta-r num">{{ money(sumaVisible()) }}</td>
                </tr></ng-template>
              </p-table>
              <div class="dt-totales" role="group" aria-label="Total de lo que se ve"><dl><div><dt>{{ cuantos() }}</dt><dd><strong>{{ money(sumaVisible()) }}</strong></dd></div></dl></div>
            } @else if (filas().length) {
              <p class="dp-vacio">Ninguno de tu lista con esa búsqueda. <button type="button" class="dp-link" (click)="q.set(''); verCuenta('')">Ver todos</button></p>
            }
          </app-load-state>

          @if (marcados().length) {
            <div class="dp-barra"><span>{{ plural(marcados().length, 'marcado', 'marcados') }}, <strong class="num">{{ money(sumaMarcada()) }}</strong></span>
              <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary dp-tap" (click)="irAlPanel()"><span class="p-button-label">{{ marcados().length === 1 ? 'De quién es' : 'De quién son' }}</span></button></div>
          }
        </section>

        @if (filas().length || marcados().length || recientes().length || aviso()) {
          <aside class="dp-lado" #lado aria-label="De quién es">
            @if (aviso(); as a) {
              <section class="dp-tarjeta" role="alert">
                <h3>{{ tituloDe(a) }}</h3>
                @for (c of a.casos; track c.id) {
                  <div class="dp-caso"><p>{{ c.texto }}</p>
                    @if (c.sobre && a.respuesta) { <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary dp-tap" [disabled]="guardando()" (click)="corregir(c.id, c.sobre, a.respuesta)"><span class="p-button-label">Corregir</span></button> }</div>
                }
                <button pButton type="button" class="dp-tap dp-seguir" (click)="continuar()"><span class="p-button-label">Seguir</span></button>
              </section>
            }
            @if (filas().length || marcados().length) {
              <section class="dp-tarjeta" [hidden]="!!aviso()"><app-de-quien-es-deposito [depositos]="marcados()" [lista]="cola()" [colas]="misListas()" [sucursales]="datos()?.sucursales ?? []" [guardando]="guardando()" (identificar)="identificar($event)" (pasar)="pasarlos($event)" /></section>
            }
            @if (recientes().length) {
              <section class="dp-tarjeta"><h3>Lo último que hiciste</h3>
                @for (r of recientes(); track r.act_id) {
                  <div class="dp-rec"><span><span>{{ r.que }}</span><span class="num">{{ money(r.importe) }}</span></span>
                    <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary dp-tap" [loading]="deshaciendo() === r.act_id" [disabled]="!!deshaciendo()" (click)="deshacer(r)" [attr.aria-label]="'Deshacer ' + r.que + ', ' + money(r.importe)"><span class="p-button-label">Deshacer</span></button></div>
                }
              </section>
            }
          </aside>
        }
      </div></div>
    </div>
  `,
  styleUrls: ['./depositos.css'],
  styles: [`
    .dp-marco { container:dpmarco / inline-size; }
    .dp-dos { display:grid; gap:var(--sp-5); align-items:start; }
    .dp-tarjeta { min-width:0; padding:var(--sp-5); border:1px solid var(--border-color); border-radius:var(--r-lg); background:var(--card-bg); }
    .dp-tarjeta h3 { margin:0 0 var(--sp-3); font-size:var(--fs-body); font-weight:var(--fw-bold); color:var(--text-main); }
    .dp-lado { display:flex; flex-direction:column; gap:var(--sp-5); min-width:0; scroll-margin-top:var(--sp-4); }
    .dp-cuentas { display:flex; flex-wrap:wrap; gap:var(--sp-2); min-width:0; margin:0 0 var(--sp-4); padding:0 var(--sp-4); border:0; }
    .dp-chip { position:relative; display:flex; align-items:center; min-height:max(2.125rem, var(--tap-min)); padding:var(--sp-1) var(--sp-3); border:1px solid var(--border-color); border-radius:var(--r-md);
      color:var(--text-main); font-size:var(--fs-sm); white-space:nowrap; cursor:pointer; }
    .dp-chip input { position:absolute; inset:0; width:100%; height:100%; margin:0; opacity:0; cursor:pointer; }
    .dp-chip:hover { background:var(--overlay-hover); }
    .dp-chip:has(input:checked) { background:var(--text-main); border-color:var(--text-main); color:var(--card-bg); font-weight:var(--fw-medium); }
    .dp-chip:has(input:focus-visible) { outline:2px solid var(--focus-ring); outline-offset:2px; }
    .dp-n { font-variant-numeric:tabular-nums; opacity:.8; }
    .dp-nota { padding-bottom:var(--sp-2); color:var(--text-muted); font-size:var(--fs-sm); }
    .dp-otra-n { margin:0; padding:0 var(--sp-4) var(--sp-3); }
    .dp-otra { margin:0 var(--sp-4) var(--sp-3); padding:var(--sp-3); border:1px solid var(--border-color); border-radius:var(--r-md); color:var(--text-main); font-size:var(--fs-sm); }
    .dp-otra-r, .dp-rec { display:flex; justify-content:space-between; align-items:center; gap:var(--sp-3); }
    .dp-otra-r > span, .dp-rec > span { display:flex; flex-direction:column; min-width:0; }
    .dp-otra-r > button, .dp-rec > button { flex:none; }
    .dp-otra-r + .dp-otra-r { margin-top:var(--sp-2); padding-top:var(--sp-2); border-top:1px solid var(--border-color); }
    .dp-rec { padding:var(--sp-2) 0; color:var(--text-main); font-size:var(--fs-sm); }
    .dp-rec + .dp-rec { border-top:1px solid var(--border-color); }
    .dp-caso { display:flex; flex-direction:column; align-items:flex-start; gap:var(--sp-2); margin-bottom:var(--sp-3); }
    .dp-caso p { margin:0; color:var(--text-main); font-size:var(--fs-sm); line-height:1.45; }
    .dp-seguir { width:100%; justify-content:center; }
    .dp-chk { width:2.75rem; text-align:center; }
    .dp-concepto { overflow-wrap:anywhere; }
    .dp-barra { position:sticky; bottom:0; z-index:2; display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:var(--sp-2); padding:var(--sp-2) var(--sp-4) calc(var(--sp-2) + env(safe-area-inset-bottom));
      border-top:1px solid var(--border-color); background:var(--card-bg); color:var(--text-main); font-size:var(--fs-sm); }
    /* Con espacio, el panel va al lado y se queda a la vista; sin él, abajo, y la barra lleva hasta él. */
    @container dpmarco (min-width: 56rem) {
      .dp-dos { grid-template-columns:minmax(0, 1fr) 21rem; }
      .dp-lado { position:sticky; top:var(--sp-3); max-height:calc(100dvh - 6rem); overflow-y:auto; overscroll-behavior:contain; }
      .dp-barra { display:none; }
    }
    @container densetable (max-width: 34rem) {
      :host .dp-tabla .dp-fila { position:relative; padding-left:3.5rem; }
      :host .dp-tabla .dp-fila > td.dp-chk { position:absolute; inset:0 auto auto 0; width:3.5rem; min-height:var(--tap-min); padding-block:0; align-items:center; justify-content:center; }
    }
    /* Con el dedo se marca tocando el renglón entero; «marcar los que se ven» no tiene renglón, y su etiqueta le da el tamaño. */
    .dp-todos { display:inline-flex; align-items:center; justify-content:center; min-width:var(--tap-min); min-height:var(--tap-min); cursor:pointer; }
    @media (forced-colors: active) { .dp-chip:has(input:checked) { outline:2px solid Highlight; outline-offset:-2px; } }
  `],
})
export class FinanzasDepositosPorIdentificarComponent implements OnInit, HasUnsavedChanges {
  readonly pestanas = BANCOS_CONCILIACION_TABS;
  private readonly api = inject(DepositosPorIdentificarApi);
  private readonly perms = inject(PermissionsService);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly inyector = inject(Injector);
  private readonly location = inject(Location, { optional: true });
  private readonly url = inject(ActivatedRoute, { optional: true })?.snapshot.queryParamMap;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly lado = viewChild<ElementRef<HTMLElement>>('lado');
  readonly panel = viewChild(DeQuienEsDepositoComponent);
  private lectura: Subscription | null = null;

  readonly money = money;
  readonly plural = plural;
  readonly diaCorto = diaCorto;
  readonly LISTA = LISTA;
  /** Al recargar, el renglón es el mismo: no pierde el foco. */
  readonly porId = (_: number, f: Fila): string => f.id;

  readonly datos = signal<DepositosPorIdentificarDto | null>(null);
  readonly err = signal<string | null>(null);
  readonly cargando = signal(false);
  readonly leidoEn = signal<Date | null>(null);

  // ── Qué se ve ───────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly deTodas = this.perms.has$(Permission.FINANCE_BANK_IDENTIFICAR_RESTO);
  private readonly conteos = signal<DepositosPorIdentificarDto['colas'] | null>(null);
  /** Las listas de esta persona: por su permiso, y después las que confirma el servidor. */
  readonly misListas = computed<ColaDeDeposito[]>(() => this.conteos()?.map((c) => c.cola) ?? COLAS_DE_DEPOSITO.filter((c) => this.deTodas()
    || (c === 'tiendas' && this.perms.has(Permission.FINANCE_BANK_IDENTIFICAR_TIENDAS)) || (c === 'telemarketing' && this.perms.has(Permission.FINANCE_BANK_IDENTIFICAR_CLIENTES))));
  readonly cola = signal<ColaDeDeposito>('tiendas');
  /** Los días que pidió la persona; sin pedir, los que puso el servidor. */
  readonly rango = signal<RangoDeLlegada | null>(null);
  private readonly rangoDelServidor = signal<RangoDeLlegada | null>(null);
  readonly rangoVisto = computed(() => this.rango() ?? this.rangoDelServidor());
  readonly mismosDias = computed((): Record<string, string> => { const r = this.rango(); return r ? { from: r.desde, to: r.hasta } : ({} as Record<string, string>); });
  /** «Ver identificados» abre los días que se están viendo, aunque nadie los haya elegido: la otra lista sólo trae la última semana. */
  readonly losQueSeVen = computed((): Record<string, string> => { const r = this.rangoVisto(); return r ? { from: r.desde, to: r.hasta } : ({} as Record<string, string>); });
  readonly cuenta = signal('');
  readonly q = signal('');

  /** Los conteos son de otros días: mientras llegan los nuevos no se enseña un número viejo. */
  private readonly contando = signal(false);
  readonly listas = computed<MetricStripItem[]>(() => (this.conteos() ?? []).map((c) => ({
    label: LISTA[c.cola].nombre, value: !this.contando() ? c.faltan : this.err() ? '—' : '…', sub: 'por identificar', drill: c.cola,
    drillLabel: this.contando() ? `Ver ${LISTA[c.cola].nombre}` : `${LISTA[c.cola].nombre}: ${c.faltan} por identificar`,
  })));
  readonly filas = computed<Fila[]>(() => ordenar(this.datos()?.depositos ?? [], this.cola()).map(filaDe));
  /** La gestora trabaja cuenta por cuenta; en las otras listas lo que orienta es lo que escribió quien depositó. */
  readonly conConcepto = computed(() => this.cola() !== 'tiendas');
  readonly cuentas = computed(() => { const c = this.conConcepto() ? [] : porCuenta(this.filas()); return c.length > 1 ? c : []; });
  readonly conCuenta = computed(() => this.conConcepto() || !this.cuenta());
  private readonly deLaCuenta = computed(() => (this.cuenta() ? this.filas().filter((f) => f.cuenta_t === this.cuenta()) : this.filas()));
  readonly comparte = computed(() => !this.conConcepto() && !!this.cuenta() && this.deLaCuenta().some((f) => f.puede_ser_de_otro));
  readonly visibles = computed(() => filtrarPorBusqueda(this.deLaCuenta(), this.q(), buscables));
  readonly sumaVisible = computed(() => sumar(this.visibles()));
  readonly cuantos = computed(() => `${this.visibles().length.toLocaleString('es-MX')} de ${this.filas().length.toLocaleString('es-MX')}`);

  /** La respuesta de arriba: cuántos le tocan, por cuánto y de qué días. */
  readonly respuesta = computed<{ titulo: string; detalle: string } | null>(() => {
    const d = this.datos();
    if (!d) return null;
    if (!d.descarga_hasta) return { titulo: 'No hay estado de cuenta de esos días', detalle: `Falta la descarga del banco ${dePeriodo(d.desde, d.hasta)}.` };
    const dias = periodo(d.desde, d.descarga_hasta < d.hasta ? d.descarga_hasta : d.hasta);
    const n = d.depositos.length, ya = d.solos + d.por_persona, miles = ya.toLocaleString('es-MX');
    // [CSU.51] R1.1 Un día en medio sin subir pesa como una cuenta atrasada: de esos días no se sabe si falta alguno.
    const faltan = [cuentasConHueco(d.huecos), cuentasAtrasadas(d.atrasadas)].filter(Boolean).join(' ');
    const atrasadas = faltan ? ` ${faltan}` : '';
    if (!n) {
      const cuantos = ya === 1 ? `El que llegó ${dias} ya está identificado.` : `Los ${miles} que llegaron ${dias} ya están identificados.`;
      // Con una cuenta atrasada no se sabe si falta alguno: sólo que de lo subido, ninguno.
      return { titulo: atrasadas ? 'No te falta ninguno de los que ya están aquí' : 'No te falta ninguno', detalle: `${ya ? cuantos : `No llegó ninguno ${dias}.`}${atrasadas}` };
    }
    const cuanto = `${plural(n, 'depósito', 'depósitos')}${this.deTodas() && d.cola !== 'tesoreria' ? ` ${LISTA[d.cola].de}` : ''} por ${money(sumar(d.depositos))}`;
    const suya = !this.deTodas() || d.cola === 'tesoreria';
    const otros = ya === 1 ? ' Otro ya está identificado.' : ya ? ` Otros ${miles} ya están identificados.` : '';
    return { titulo: `${suya ? (n === 1 ? 'Te toca' : 'Te tocan') : n === 1 ? 'Falta' : 'Faltan'} ${cuanto}`, detalle: `De los que llegaron ${dias}.${otros}${atrasadas}` };
  });

  verLista(c: ColaDeDeposito): void { if (c !== this.cola()) { this.cola.set(c); this.deNuevo(); } }
  verDias(r: RangoDeLlegada): void { this.rango.set(r); this.contando.set(true); this.deNuevo(); }
  verCuenta(c: string): void { this.cuenta.set(c); this.marcados.set([]); }
  private deNuevo(): void {
    this.datos.set(null);
    this.marcados.set([]);
    this.aviso.set(null);
    this.cuenta.set('');
    this.cargar();
  }

  cargar(): void {
    this.lectura?.unsubscribe();
    this.cargando.set(true);
    if (!this.datos()) this.err.set(null);
    const r = this.rango();
    this.lectura = this.api.porIdentificar({ cola: this.cola(), desde: r?.desde, hasta: r?.hasta }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.datos.set(d);
        this.conteos.set(d.colas);
        this.contando.set(false);
        this.rangoDelServidor.set({ desde: d.desde, hasta: d.hasta });
        this.err.set(null);
        this.leidoEn.set(new Date());
        this.cargando.set(false);
        // Lo que otra persona ya identificó deja de estar marcado. Lo traído de otra lista se queda.
        const hay = new Set(d.depositos.map((x) => x.id));
        this.marcados.update((ms) => (ms.every((m) => m.cola !== d.cola || hay.has(m.id)) ? ms : ms.filter((m) => m.cola !== d.cola || hay.has(m.id))));
        this.soltarCuenta();
      },
      error: (e) => {
        this.cargando.set(false);
        // Si ya había lista, se queda: la edad del dato dice que no es de ahora.
        if (this.datos()) this.toast.add({ severity: 'warn', summary: 'No se actualizó la lista', detail: porQue(e, 'ver los depósitos') });
        else this.err.set(porQue(e, 'ver los depósitos'));
      },
    });
  }

  /** La cuenta elegida ya no tiene ninguno: se ven todas. */
  private soltarCuenta(): void { if (this.cuenta() && !this.filas().some((f) => f.cuenta_t === this.cuenta())) this.cuenta.set(''); }

  pasadoPor(d: Fila): string { const p = d.pasado; return p ? `${p.por} lo pasó${p.nota ? `: ${p.nota}` : `, ${cuando(p.en)}`}` : ''; }

  // ── El pago de un cliente que cayó en otra lista ────────────────────────────────────────────────────────────────
  private readonly otraLista = signal<OtraLista>({ estado: 'nada' });
  /** Los que tienen ese importe, y los que ya marcó aunque cambie la búsqueda: lo marcado siempre se puede ver y quitar. */
  readonly enOtraLista = computed<Fila[]>(() => {
    const o = this.otraLista(), hallados = o.estado === 'lista' ? o.depositos : [], estan = new Set(hallados.map((x) => x.id));
    return [...hallados, ...this.marcados().filter((m) => m.cola !== this.cola() && !estan.has(m.id))];
  });
  readonly avisoOtraLista = computed(() => {
    const o = this.otraLista();
    if (o.estado === 'error') return 'No se pudo buscar en las otras listas. Vuelve a escribir el importe.';
    if (o.estado !== 'lista') return '';
    if (!o.total) return this.visibles().length ? '' : `En las otras listas no hay ninguno de ${money(o.importe)} en los últimos ${MAX_DIAS_DE_DEPOSITOS} días.`;
    return o.total > o.depositos.length ? `En las otras listas hay ${o.total.toLocaleString('es-MX')} de ${money(o.importe)}. Se ven ${o.depositos.length}.` : '';
  });
  private readonly importeBuscado = computed(() => (this.cola() === 'telemarketing' ? leerImporte(this.q()) : null));
  esDeMiCliente(o: Fila): void { this.marcados.update((ms) => (ms.some((m) => m.id === o.id) ? ms.filter((m) => m.id !== o.id) : [...ms, o])); }

  // ── Marcar y contestar ──────────────────────────────────────────────────────────────────────────────────────────
  readonly marcados = signal<Fila[]>([]);
  readonly sumaMarcada = computed(() => sumar(this.marcados()));
  readonly guardando = signal(false);
  readonly aviso = signal<Aviso | null>(null);
  marcar(x: unknown): void { this.marcados.set((x as Fila[] | null) ?? []); }
  estaMarcado(id: string): boolean { return this.marcados().some((m) => m.id === id); }
  irAlPanel(): void {
    const lado = this.lado()?.nativeElement;
    lado?.scrollIntoView({ block: 'start' });
    lado?.querySelector<HTMLElement>('[role="radio"][tabindex="0"], input')?.focus({ preventScroll: true });
  }

  identificar(respuesta: RespuestaDePersona): void {
    this.enviar({ depositos: this.marcados(), respuesta, hecho: ['identificado', 'identificados'], pedir: (ids) => this.api.identificar({ ids, respuesta }) });
  }
  pasarlos({ a, nota }: { a: ColaDeDeposito; nota: string | null }): void {
    this.enviar({ depositos: this.marcados(), respuesta: null, hecho: ['pasado a otra lista', 'pasados a otra lista'], pedir: (ids) => this.api.pasar({ ids, a, nota }) });
  }
  /** «Corregir» desde el aviso: la misma respuesta, ahora sobre la que se vio. */
  corregir(id: string, corrige: string, respuesta: RespuestaDePersona): void {
    const d = this.aviso()?.casos.find((c) => c.id === id)?.deposito;
    if (d) this.enviar({ depositos: [d], respuesta, hecho: ['corregido', 'corregidos'], delAviso: true, pedir: (ids) => this.api.identificar({ ids, respuesta, corrige }) });
  }

  private enviar({ depositos, pedir, respuesta, hecho, delAviso }: Envio): void {
    if (this.guardando() || !depositos.length) return;
    this.guardando.set(true);
    pedir(depositos.map((d) => d.id)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.guardando.set(false);
        // Lo que el servidor no aceptó por incompleto se queda marcado, para intentarlo otra vez.
        const fuera = new Set([...r.guardados, ...r.no_guardados.filter((n) => n.motivo !== 'invalido').map((n) => n.id)]);
        const sigue = this.filaQueSigue(fuera);
        this.datos.update((d) => d && { ...d, depositos: d.depositos.filter((x) => !fuera.has(x.id)) });
        this.soltarCuenta();
        this.otraLista.update((o) => (o.estado !== 'lista' ? o : { ...o, total: o.total - o.depositos.filter((x) => fuera.has(x.id)).length, depositos: o.depositos.filter((x) => !fuera.has(x.id)) }));
        this.marcados.update((ms) => ms.filter((m) => !fuera.has(m.id)));
        const pedidos = new Set(depositos.map((d) => d.id)), quedan = delAviso ? (this.aviso()?.casos ?? []).filter((c) => !pedidos.has(c.id)) : [];
        const casos = [...quedan, ...this.casosDe(r.no_guardados, depositos, quedan.length > 0)];
        this.aviso.set(casos.length ? { casos, respuesta } : null);
        const n = r.guardados.length;
        if (n) this.toast.add({ severity: 'success', summary: `${plural(n, 'depósito', 'depósitos')} ${hecho[n === 1 ? 0 : 1]}`, detail: money(sumar(depositos.filter((d) => r.guardados.includes(d.id)))) });
        if (!casos.length) this.enfocar(sigue);
        this.cargar();
      },
      error: (e) => {
        this.guardando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se guardó', detail: porQue(e, 'identificar depósitos') });
      },
    });
  }

  private casosDe(ns: readonly DepositoNoGuardadoDto[], ds: readonly Fila[], hayMas: boolean): Caso[] {
    const ahora = Date.now(), de = new Map(ds.map((d) => [d.id, d])), cual = hayMas || ns.length > 1, mias = this.misListas();
    return ns.map((n) => {
      const d = de.get(n.id) ?? null, a = n.actual;
      // «Corregir» sólo si le toca lo que hoy dice: la respuesta de otra área la corrige esa área o Tesorería.
      const puede = !!a && (mias.includes('tesoreria') || mias.includes(LISTA_DE[a.destino.tipo]));
      return { id: n.id, deposito: d, ya: n.motivo === 'ya_identificado', texto: `${cual && d ? `${d.cuenta_t}, ${money(d.importe)}. ` : ''}${a ? quienGano(a, ahora) : n.detalle}`, sobre: puede ? a.act_id : null };
    });
  }
  tituloDe({ casos }: Aviso): string {
    const uno = casos.length === 1, ya = casos.every((c) => c.ya) ? (uno ? ': ya estaba identificado' : ': ya estaban identificados') : '';
    return `${uno ? 'No se guardó' : `No se guardaron ${casos.length.toLocaleString('es-MX')}`}${ya}`;
  }
  /** Cierra el aviso y deja el foco en el siguiente depósito. */
  continuar(): void { this.aviso.set(null); this.enfocar(this.filaQueSigue(new Set())); }

  private renglones(): HTMLElement[] { return [...this.host.nativeElement.querySelectorAll<HTMLElement>('tr[data-id]')]; }
  /** La primera fila que queda después de las que se van; si no hay, la última de arriba. */
  private filaQueSigue(fuera: ReadonlySet<string>): string | null {
    const ids = this.renglones().map((r) => r.dataset['id'] ?? '');
    const quedan = ids.filter((x) => !fuera.has(x));
    return ids.slice(Math.max(0, ids.findIndex((x) => fuera.has(x)))).find((x) => !fuera.has(x)) ?? quedan[quedan.length - 1] ?? null;
  }
  private enfocar(id: string | null): void {
    if (id) afterNextRender(() => this.renglones().find((r) => r.dataset['id'] === id)?.querySelector<HTMLElement>('input')?.focus(), { injector: this.inyector });
  }

  // ── Lo último ───────────────────────────────────────────────────────────────────────────────────────────────────
  readonly deshaciendo = signal<string | null>(null);
  readonly recientes = computed<Reciente[]>(() => (this.datos()?.ultimos ?? []).map((u) => ({
    act_id: u.act_id, importe: u.importe, que: `${u.pasado_a ? LISTA[u.pasado_a].pasado : enUnaLinea(u.destino, u.cliente_nombre)}${u.ids.length > 1 ? ` (${u.ids.length})` : ''}`,
  })));

  deshacer(r: Reciente): void {
    if (this.deshaciendo()) return;
    this.deshaciendo.set(r.act_id);
    this.api.deshacer({ act_id: r.act_id }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ deshechos }) => {
        this.deshaciendo.set(null);
        // Sale de aquí en cuanto contesta el servidor: un segundo clic antes de recargar culparía a otra persona.
        this.datos.update((d) => d && { ...d, ultimos: d.ultimos.filter((u) => u.act_id !== r.act_id) });
        // No siempre vuelve a esta lista: Kepler o la terminal pueden saber de quién es.
        this.toast.add(deshechos.length
          ? { severity: 'success', summary: 'Se deshizo', detail: `${r.que}, ${money(r.importe)}` }
          : { severity: 'warn', summary: 'No se deshizo', detail: 'Otra persona lo cambió antes.' });
        this.cargar();
      },
      error: (e) => {
        this.deshaciendo.set(null);
        this.toast.add({ severity: 'error', summary: 'No se deshizo', detail: porQue(e, 'deshacer') });
      },
    });
  }

  // ── Salir con algo a medias ─────────────────────────────────────────────────────────────────────────────────────
  hasUnsavedChanges(): boolean { return !!this.panel()?.aMedias(); }
  @HostListener('window:beforeunload', ['$event'])
  alCerrarLaPestana(e: BeforeUnloadEvent): void { if (this.hasUnsavedChanges()) e.preventDefault(); }

  // ── La dirección: un enlace compartido abre lo mismo (T.5) ──────────────────────────────────────────────────────
  private urlLista = false;
  readonly sincronizaUrl = effect(() => {
    const p = new URLSearchParams({ queue: this.cola(), ...this.mismosDias(), ...(this.cuenta() ? { account: this.cuenta() } : {}), ...(this.q() ? { q: this.q() } : {}) });
    if (this.urlLista && this.location) this.location.replaceState(this.location.path().split('?')[0], p.toString());
  });

  constructor() {
    toObservable(this.importeBuscado).pipe(
      distinctUntilChanged(),
      switchMap((x) => (x === null ? of<OtraLista>({ estado: 'nada' }) : timer(400).pipe(
        switchMap(() => this.api.porImporte(x)),
        map((r): OtraLista => ({ estado: 'lista', importe: r.importe, total: r.total, depositos: r.depositos.map(filaDe) })),
        catchError(() => of<OtraLista>({ estado: 'error' })),
        startWith<OtraLista>({ estado: 'buscando' }),
      ))),
      takeUntilDestroyed(),
    ).subscribe((o) => this.otraLista.set(o));
  }

  ngOnInit(): void {
    const pedida = this.url?.get('queue') as ColaDeDeposito | null | undefined, mias = this.misListas();
    this.cola.set(pedida && mias.includes(pedida) ? pedida : this.deTodas() ? 'tesoreria' : mias.includes('tiendas') && !mias.includes('telemarketing') ? 'tiendas' : 'telemarketing');
    this.rango.set(rangoDeLaUrl(this.url?.get('from'), this.url?.get('to')));
    this.cuenta.set(this.url?.get('account') ?? '');
    this.q.set(this.url?.get('q') ?? '');
    this.urlLista = true;
    this.cargar();
  }
}
