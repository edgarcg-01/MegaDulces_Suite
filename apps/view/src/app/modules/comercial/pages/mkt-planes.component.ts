import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AutoCompleteModule, AutoCompleteCompleteEvent, AutoCompleteSelectEvent } from 'primeng/autocomplete';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import type { AcuerdoSinRenglonDelAnio, BandejaDePlanes, PlanEnBandeja } from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';

import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { todayMx, diaMxDe } from '../../../core/utils/mx-date';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import type { ErrorHttpLike } from '../../almacen/shared/http-motivo';
import { PromoAgreementsService, type ProveedorOpcion } from '../promo-agreements.service';
import { PlanesProveedorService } from '../planes-proveedor.service';
import {
  ETIQUETA_ESTADO_ACUERDO,
  motivoDelPlan,
  ETIQUETA_ESTADO_PLAN,
  agruparBandeja,
  anioDeParam,
  anioQueAbre,
  conDinero,
  diasDesde,
  fechaCorta,
  pesos,
  porcentaje,
  rangoDelPlan,
  sumarCentavos,
} from '../mkt-planes';

/** Una fila de la bandeja, con las llaves de orden en números (los centavos viajan como texto y no se ordenan bien). */
interface FilaPlan {
  plan: PlanEnBandeja;
  nombre: string;
  clave: string;
  renglones: number;
  capturado: number | null;
  esperando: number | null;
  comprometido: number | null;
  firmado: number | null;
  pctFirmado: number | null;
  cumplido: number | null;
  pctCumplido: number | null;
  firmados: number;
  sinMonto: number;
  noCumplio: number | null;
  estado: string;
}

const aNumero = (c: string | null | undefined): number | null => (c === null || c === undefined || c === '' ? null : Number(c));

/**
 * `[PAM.1.7]` R1.3 · C3 — **Planes de proveedor del año.** Tipo `bandeja`.
 *
 * ── Qué contesta ─────────────────────────────────────────────────────────────────────────────
 * «¿Qué plan de proveedor espera algo, y cuál va más atrasado?». Arriba la tira del año (comprometido, firmado y
 * cumplido, y los acuerdos del plan que no tienen renglón, que se abren a su lista); después los planes en borrador
 * que esperan a la jefatura, el que lleva más tiempo arriba; después los comprometidos, del menor al mayor avance
 * firmado, y al final los cerrados (la tira suma los dos, y la tabla también). Los cancelados van a un clic. Ficha: `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md` §R1.3.
 *
 * ── Lo que NO está, y se dice ────────────────────────────────────────────────────────────────
 * Lo ejecutado en sucursal (R2) y lo cobrado (R4). A qué proveedores se les mandó carta y no han contestado: la Suite
 * no lo sabe. A quien sólo ve Acuerdos le llegan conteos y porcentajes, sin montos (lo decide el servidor).
 */
@Component({
  selector: 'app-mkt-planes',
  standalone: true,
  imports: [
    FormsModule, RouterLink, AutoCompleteModule, ButtonModule, DialogModule, IconFieldModule, InputIconModule, InputTextModule,
    TableModule, TagModule, ToastModule, MetricStripComponent, LoadStateComponent, FreshnessPillComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast />
    <div class="surf-page in">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Planes de proveedor</h1>
          <p class="surf-page-sub">Lo que cada proveedor compromete en su año</p>
        </div>
        <div class="pl-head-actions">
          <app-freshness-pill measures="fetch" [since]="cargadoAt()" [staleAfterSec]="900" />
          @if (gestiona()) {
            <button pButton type="button" (click)="abrirNuevo()">
              <span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span>
              <span class="p-button-label">Nuevo plan</span>
            </button>
          }
        </div>
      </header>

      <nav class="pl-anio" aria-label="Cambiar de año">
        <button pButton type="button" [text]="true" severity="secondary" [attr.aria-label]="'Ir al plan ' + (anio() - 1)" (click)="irAAnio(anio() - 1)">
          <span class="p-button-icon pi pi-chevron-left" aria-hidden="true"></span>
        </button>
        <h2 class="pl-anio-nombre" aria-live="polite">Plan {{ anio() }} <small>{{ rango() }}</small></h2>
        <button pButton type="button" [text]="true" severity="secondary" [attr.aria-label]="'Ir al plan ' + (anio() + 1)" (click)="irAAnio(anio() + 1)">
          <span class="p-button-icon pi pi-chevron-right" aria-hidden="true"></span>
        </button>
        @if (anio() !== anioDeHoy) {
          <button pButton type="button" [outlined]="true" severity="secondary" size="small" (click)="irAAnio(anioDeHoy)">Plan {{ anioDeHoy }}</button>
        }
      </nav>

      <app-load-state [loading]="cargando() && !datos()" [error]="errorCarga()" [isEmpty]="false"
                      errorTitle="No se pudieron cargar los planes" (retry)="cargar()">
        <app-metric-strip [items]="kpis()" [selected]="vista() === 'sinrenglon' ? 'sinrenglon' : undefined"
                          (drill)="alternarSinRenglon()" [ariaLabel]="'Cifras del plan ' + anio()" />

        @if (vista() === 'sinrenglon' && sinRenglon(); as lista) {
          <section class="pl-seccion" aria-labelledby="pl-sr-t">
            <div class="pl-seccion-cab">
              <h3 id="pl-sr-t">Acuerdos del plan sin renglón · {{ lista.length }}</h3>
              <button pButton type="button" [text]="true" severity="secondary" size="small" (click)="alternarSinRenglon()">Volver a los planes</button>
            </div>
            <app-load-state [loading]="false" [error]="null" [isEmpty]="!lista.length" emptyTitle="Todos los acuerdos del plan tienen renglón" emptyIcon="pi-check">
              <div class="dt-scope">
                <p-table [value]="lista" class="dt-stack" styleClass="p-datatable-sm surf-table" [rowHover]="true"
                         [paginator]="lista.length > 25" [rows]="25">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="folio">Folio <p-sort-icon field="folio" /></th>
                      <th scope="col" pSortableColumn="supplier_name">Proveedor <p-sort-icon field="supplier_name" /></th>
                      <th scope="col" pSortableColumn="vigencia_desde">Arranca <p-sort-icon field="vigencia_desde" /></th>
                      <th scope="col">Mecánica</th>
                      <th scope="col" class="pl-num" pSortableColumn="monto">Monto sin IVA <p-sort-icon field="monto" /></th>
                      <th scope="col" pSortableColumn="status">Estado <p-sort-icon field="status" /></th>
                      <th scope="col"><span class="pl-sr">Qué hacer</span></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-a>
                    <tr>
                      <td class="pl-mono" data-label="Folio"><a [routerLink]="['/mkt/acuerdos', a.id]">{{ a.folio || 'sin folio' }}</a></td>
                      <td data-label="Proveedor">{{ a.supplier_name }}@if (!a.supplier_id) { <small class="pl-sub">sin proveedor del catálogo</small> }</td>
                      <td data-label="Arranca">{{ fecha(a.vigencia_desde) }}</td>
                      <td data-label="Mecánica" class="pl-mecanica">{{ a.mecanica || '—' }}</td>
                      <td class="pl-num" data-label="Monto sin IVA">@if (a.amount_cents === null) { <span class="pl-sin-dato">sin monto pactado</span> } @else { {{ pesos(a.amount_cents) }} }</td>
                      <td data-label="Estado">{{ estadoAcuerdo(a.status) }}</td>
                      <td data-label="Qué hacer">
                        @if (a.plan_id) { <a [routerLink]="['/mkt/planes', a.plan_id]">Ver su plan</a> }
                        @else if (a.supplier_id) { <span class="pl-sin-dato">Su proveedor no tiene plan {{ anio() }}</span> }
                        @else { <a [routerLink]="['/mkt/acuerdos', a.id]">Poner el proveedor</a> }
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="pl-total">
                      <td colspan="4">{{ lista.length }} {{ lista.length === 1 ? 'acuerdo' : 'acuerdos' }}</td>
                      <td class="pl-num">{{ pesos(totalSinRenglon()) }}</td>
                      <td colspan="2"></td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
            </app-load-state>
          </section>
        }

        <div class="pl-buscar">
          <p-iconfield>
            <p-inputicon styleClass="pi pi-search" />
            <input pInputText type="search" [ngModel]="busqueda()" (ngModelChange)="buscarTexto($event)" placeholder="Buscar proveedor o clave"
                   aria-label="Buscar proveedor o clave" enterkeyhint="search" autocomplete="off" />
          </p-iconfield>
          @if (busqueda()) { <span class="pl-cuenta" aria-live="polite">{{ visibles().length }} de {{ filas().length }} planes</span> }
        </div>

        <!-- Por comprometer: lo que espera a la jefatura, el más viejo arriba. -->
        <section class="pl-seccion" aria-labelledby="pl-pc-t">
          <div class="pl-seccion-cab">
            <h3 id="pl-pc-t">Por comprometer · {{ porComprometer().length }}</h3>
            @if (autoriza() && porComprometer().length) { <span class="pl-nota">Esperan que los marques comprometidos</span> }
          </div>
          <app-load-state [loading]="false" [error]="null" [isEmpty]="!porComprometer().length" emptyTitle="Nada por comprometer" emptyIcon="pi-check">
            <div class="dt-scope">
              <p-table [value]="porComprometer()" class="dt-stack" styleClass="p-datatable-sm surf-table" [rowHover]="true">
                <ng-template #header>
                  <tr>
                    <th scope="col" pSortableColumn="nombre">Proveedor <p-sort-icon field="nombre" /></th>
                    <th scope="col" class="pl-num" pSortableColumn="renglones">Renglones <p-sort-icon field="renglones" /></th>
                    @if (veDinero()) { <th scope="col" class="pl-num" pSortableColumn="capturado">Capturado sin IVA <p-sort-icon field="capturado" /></th> }
                    <th scope="col" class="pl-num" pSortableColumn="esperando">Sin cambios desde <p-sort-icon field="esperando" /></th>
                  </tr>
                </ng-template>
                <ng-template #body let-f>
                  <tr class="pl-fila" tabindex="0" (click)="abrir(f.plan)" (keydown.enter)="abrir(f.plan)" [attr.aria-label]="'Abrir el plan de ' + f.nombre">
                    <td data-label="Proveedor"><a [routerLink]="['/mkt/planes', f.plan.id]" (click)="$event.stopPropagation()">{{ f.nombre }}</a><code class="pl-code"> {{ f.clave }}</code></td>
                    <td class="pl-num" data-label="Renglones">{{ f.renglones }}</td>
                    @if (veDinero()) { <td class="pl-num" data-label="Capturado sin IVA">{{ f.capturado === null ? '—' : pesos(f.plan.progress.pending_commit_cents) }}</td> }
                    <td class="pl-num" data-label="Sin cambios desde">{{ esperandoTexto(f.esperando) }}</td>
                  </tr>
                </ng-template>
                <ng-template #footer>
                  <tr class="pl-total">
                    <td>{{ porComprometer().length }} {{ porComprometer().length === 1 ? 'plan' : 'planes' }}</td>
                    <td class="pl-num">{{ sumaRenglones(porComprometer()) }}</td>
                    @if (veDinero()) { <td class="pl-num">{{ pesos(sumaDe(porComprometer(), 'pending_commit_cents')) }}</td> }
                    <td></td>
                  </tr>
                </ng-template>
              </p-table>
            </div>
          </app-load-state>
        </section>

        <!-- Comprometidos (del menor al mayor avance firmado) y cerrados: la misma suma que la tira de arriba. -->
        <section class="pl-seccion" aria-labelledby="pl-co-t">
          <div class="pl-seccion-cab">
            <h3 id="pl-co-t">{{ hayCerrados() ? 'Comprometidos y cerrados' : 'Comprometidos' }} · {{ comprometidos().length }}</h3>
            @if (cancelados().length) {
              <button pButton type="button" [text]="true" severity="secondary" size="small"
                      [attr.aria-expanded]="verCancelados()" (click)="verCancelados.set(!verCancelados())">
                {{ verCancelados() ? 'Ocultar cancelados' : 'Ver cancelados (' + cancelados().length + ')' }}
              </button>
            }
          </div>
          <app-load-state [loading]="false" [error]="null" [isEmpty]="!filasComprometidos().length"
                          [emptyTitle]="'Ningún plan ' + anio() + ' comprometido todavía'" emptyIcon="pi-inbox">
            <div class="dt-scope">
              <p-table [value]="filasComprometidos()" class="dt-stack" styleClass="p-datatable-sm surf-table" [rowHover]="true"
                       [paginator]="filasComprometidos().length > 50" [rows]="50">
                <ng-template #header>
                  <tr>
                    <th scope="col" pSortableColumn="nombre">Proveedor <p-sort-icon field="nombre" /></th>
                    @if (veDinero()) {
                      <th scope="col" class="pl-num" pSortableColumn="comprometido">Comprometido sin IVA <p-sort-icon field="comprometido" /></th>
                      <th scope="col" class="pl-num" pSortableColumn="firmado">Firmado sin IVA <p-sort-icon field="firmado" /></th>
                    }
                    <th scope="col" class="pl-num" pSortableColumn="pctFirmado">% firmado <p-sort-icon field="pctFirmado" /></th>
                    @if (veDinero()) { <th scope="col" class="pl-num" pSortableColumn="cumplido">Cumplido sin IVA <p-sort-icon field="cumplido" /></th> }
                    <th scope="col" class="pl-num" pSortableColumn="pctCumplido">% cumplido <p-sort-icon field="pctCumplido" /></th>
                    <th scope="col" class="pl-num" pSortableColumn="firmados">Acuerdos firmados <p-sort-icon field="firmados" /></th>
                    <th scope="col" class="pl-num" pSortableColumn="renglones">Renglones <p-sort-icon field="renglones" /></th>
                  </tr>
                </ng-template>
                <ng-template #body let-f>
                  <tr class="pl-fila" [class.pl-apagado]="f.plan.status === 'cancelado'" tabindex="0" (click)="abrir(f.plan)" (keydown.enter)="abrir(f.plan)"
                      [attr.aria-label]="'Abrir el plan de ' + f.nombre">
                    <td data-label="Proveedor">
                      <a [routerLink]="['/mkt/planes', f.plan.id]" (click)="$event.stopPropagation()">{{ f.nombre }}</a><code class="pl-code"> {{ f.clave }}</code>
                      @if (f.plan.status !== 'comprometido') { <small class="pl-sub">{{ f.estado }}</small> }
                    </td>
                    @if (veDinero()) {
                      <td class="pl-num" data-label="Comprometido sin IVA">{{ pesos(f.plan.progress.committed_cents) }}</td>
                      <td class="pl-num" data-label="Firmado sin IVA">{{ pesos(f.plan.progress.signed_cents) }}</td>
                    }
                    <td class="pl-num" data-label="% firmado">{{ pct(f.pctFirmado) }}</td>
                    @if (veDinero()) {
                      <td class="pl-num" data-label="Cumplido sin IVA">{{ pesos(f.plan.progress.fulfilled_cents) }}@if (f.noCumplio) { <small class="pl-sub">no cumplió {{ pesos(f.plan.progress.not_fulfilled_cents) }}</small> }</td>
                    }
                    <td class="pl-num" data-label="% cumplido">{{ pct(f.pctCumplido) }}</td>
                    <td class="pl-num" data-label="Acuerdos firmados">{{ f.firmados }}@if (f.sinMonto) { <small class="pl-sub">{{ f.sinMonto }} sin monto</small> }</td>
                    <td class="pl-num" data-label="Renglones">{{ f.renglones }}</td>
                  </tr>
                </ng-template>
                <ng-template #footer>
                  <tr class="pl-total">
                    <td>{{ filasComprometidos().length }} {{ filasComprometidos().length === 1 ? 'plan' : 'planes' }}@if (verCancelados() && cancelados().length) { <small class="pl-sub">{{ cancelados().length }} {{ cancelados().length === 1 ? 'cancelado' : 'cancelados' }}, sin monto comprometido</small> }</td>
                    @if (veDinero()) {
                      <td class="pl-num">{{ pesos(sumaDe(filasComprometidos(), 'committed_cents')) }}</td>
                      <td class="pl-num">{{ pesos(sumaDe(filasComprometidos(), 'signed_cents')) }}</td>
                    }
                    <td></td>
                    @if (veDinero()) { <td class="pl-num">{{ pesos(sumaDe(filasComprometidos(), 'fulfilled_cents')) }}</td> }
                    <td></td>
                    <td class="pl-num">{{ sumaFirmados(filasComprometidos()) }}</td>
                    <td class="pl-num">{{ sumaRenglones(filasComprometidos()) }}</td>
                  </tr>
                </ng-template>
              </p-table>
            </div>
          </app-load-state>
        </section>
      </app-load-state>
    </div>

    <p-dialog [(visible)]="nuevoAbierto" [modal]="true" header="Nuevo plan" [style]="{ width: 'min(32rem, 96vw)' }" [draggable]="false">
      <form class="pl-form" (ngSubmit)="abrirPlan()">
        <label for="pl-prov" class="pl-label">Proveedor del catálogo</label>
        <p-autocomplete [fluid]="true" inputId="pl-prov" [(ngModel)]="proveedorModelo" name="proveedor" [suggestions]="sugerencias()"
                        (completeMethod)="buscarProveedor($event)" (onSelect)="elegirProveedor($event)" (ngModelChange)="teclearProveedor()"
                        optionLabel="name" [delay]="250" [minQueryLength]="2" [forceSelection]="true" appendTo="body"
                        placeholder="Escribe el nombre o la clave">
          <ng-template let-p #item>
            <span>{{ p.name }}</span>@if (p.code) { <code class="pl-code"> {{ p.code }}</code> }
          </ng-template>
        </p-autocomplete>
        <small class="pl-ayuda">
          @if (errorNuevo()) { <span class="pl-err">{{ errorNuevo() }}</span> }
          @else { Plan {{ anio() }}, {{ rango() }}. Si ya tiene uno, se abre ése. }
        </small>
        <div class="pl-form-pie">
          <button pButton type="button" [text]="true" severity="secondary" (click)="nuevoAbierto = false">Volver</button>
          <button pButton type="submit" [disabled]="!proveedorElegido() || abriendo()" [loading]="abriendo()">Abrir plan</button>
        </div>
      </form>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .pl-head-actions { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
    .pl-anio { display: flex; align-items: center; gap: var(--sp-1); margin: var(--sp-2) 0 var(--sp-3); flex-wrap: wrap; }
    .pl-anio-nombre { margin: 0 var(--sp-2); font-size: var(--fs-lg); font-weight: 700; color: var(--fg-1); }
    .pl-anio-nombre small { display: block; font-size: var(--fs-xs); font-weight: 500; color: var(--fg-2); }
    app-metric-strip { display: block; margin: 0 0 var(--sp-4); }
    .pl-buscar { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; margin: 0 0 var(--sp-3); }
    .pl-cuenta, .pl-nota { font-size: var(--fs-sm); color: var(--fg-2); }
    .pl-seccion { margin: 0 0 var(--sp-5); }
    .pl-seccion-cab { display: flex; align-items: baseline; gap: var(--sp-3); flex-wrap: wrap; margin: 0 0 var(--sp-2); }
    .pl-seccion-cab h3 { margin: 0; font-size: var(--fs-md); font-weight: 700; color: var(--fg-1); }
    .pl-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pl-mono, .pl-code { font-family: var(--font-mono, monospace); }
    .pl-code { font-size: var(--fs-xs); color: var(--fg-2); }
    .pl-buscar p-iconfield { flex: 0 1 20rem; min-width: 0; }
    .pl-buscar input { width: 100%; }
    /* El título se queda con su renglón: las acciones bajan en vez de partirlo. */
    .surf-page-head-text { flex: 1 1 18rem; }
    .pl-sub { display: block; font-size: var(--fs-xs); color: var(--fg-2); }
    .pl-sin-dato { color: var(--fg-3, var(--text-faint)); }
    .pl-mecanica { max-width: 22rem; }
    .pl-fila { cursor: pointer; }
    .pl-fila:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    .pl-total td { font-weight: 700; color: var(--fg-1); }
    .pl-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .pl-apagado td { color: var(--fg-3, var(--text-faint)); }
    .pl-form { display: flex; flex-direction: column; gap: var(--sp-2); }
    .pl-label { font-size: var(--fs-sm); font-weight: 600; color: var(--fg-1); }
    .pl-ayuda { font-size: var(--fs-xs); color: var(--fg-2); }
    .pl-err { color: var(--bad-soft-fg, var(--bad-fg)); }
    .pl-form-pie { display: flex; justify-content: flex-end; gap: var(--sp-2); margin-top: var(--sp-3); }
  `],
})
export class MktPlanesComponent implements OnInit {
  private readonly svc = inject(PlanesProveedorService);
  private readonly acuerdos = inject(PromoAgreementsService);
  private readonly perms = inject(PermissionsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);

  readonly hoy = todayMx();
  readonly anioDeHoy = anioQueAbre(this.hoy);
  readonly anio = signal(this.anioDeHoy);
  readonly vista = signal<'planes' | 'sinrenglon'>('planes');
  readonly busqueda = signal('');
  readonly datos = signal<BandejaDePlanes | null>(null);
  readonly cargando = signal(false);
  readonly errorCarga = signal<string | null>(null);
  readonly cargadoAt = signal<Date | null>(null);
  readonly verCancelados = signal(false);

  readonly gestiona = computed(() => this.perms.has(Permission.MKT_AGREEMENTS_GESTIONAR));
  readonly autoriza = computed(() => this.perms.has(Permission.MKT_SUPPLIER_PLANS_AUTORIZAR));
  /** El dinero lo decide el servidor (`money`), no la llave que cree tener la pantalla. */
  readonly veDinero = computed(() => !!this.datos()?.money);
  readonly rango = computed(() => rangoDelPlan(this.anio()));

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((q) => {
      const anio = anioDeParam(q.get('anio'), this.anioDeHoy);
      this.vista.set(q.get('ver') === 'sinrenglon' ? 'sinrenglon' : 'planes');
      this.busqueda.set(q.get('q') ?? '');
      if (anio !== this.anio() || !this.datos()) {
        this.anio.set(anio);
        void this.cargar();
      }
    });
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    const pedido = this.anio();
    try {
      const d = await firstValueFrom(this.svc.listar(pedido));
      if (pedido !== this.anio()) return;
      this.datos.set(d);
      this.cargadoAt.set(new Date());
    } catch (e) {
      if (pedido !== this.anio()) return;
      this.datos.set(null);
      this.errorCarga.set(motivoDelPlan(e as ErrorHttpLike, 'cargar los planes'));
    } finally {
      if (pedido === this.anio()) this.cargando.set(false);
    }
  }

  // ── La tira ───────────────────────────────────────────────────────────────
  readonly kpis = computed<MetricStripItem[]>(() => {
    const d = this.datos();
    if (!d) return [];
    const t = d.totals;
    const planes = t.plans_committed + t.plans_closed;
    const planesTxt = `${planes} ${planes === 1 ? 'plan' : 'planes'}`;
    const sinRenglon: MetricStripItem = {
      label: 'Acuerdos sin renglón',
      value: d.agreements_without_line,
      format: 'number',
      sub: 'nacen del plan y no van a un renglón',
      ...(d.agreements_without_line_list ? { drill: 'sinrenglon', drillLabel: 'Ver los acuerdos del plan sin renglón' } : {}),
    };
    if (conDinero(t)) {
      const sinMonto = t.agreements_signed_without_amount;
      return [
        { label: 'Comprometido', value: pesos(t.committed_cents), format: 'text', sub: `sin IVA · ${planesTxt}` },
        { label: 'Firmado', value: pesos(t.signed_cents), format: 'text',
          sub: `sin IVA · ${porcentaje(t.signed_pct)} de lo comprometido${sinMonto ? ` · ${sinMonto} sin monto` : ''}` },
        { label: 'Cumplido por el proveedor', value: pesos(t.fulfilled_cents), format: 'text',
          sub: `sin IVA · ${porcentaje(t.fulfilled_pct)} de lo comprometido${t.agreements_not_fulfilled ? ` · no cumplió ${pesos(t.not_fulfilled_cents)}` : ''}` },
        sinRenglon,
      ];
    }
    return [
      { label: 'Planes comprometidos', value: planes, format: 'number', sub: `${t.plans_draft} en borrador` },
      { label: 'Firmado', value: porcentaje(t.signed_pct), format: 'text', sub: `de lo comprometido · ${t.agreements_signed} acuerdos` },
      { label: 'Cumplido por el proveedor', value: porcentaje(t.fulfilled_pct), format: 'text', sub: `de lo comprometido · ${t.agreements_fulfilled} acuerdos` },
      sinRenglon,
    ];
  });

  alternarSinRenglon(): void {
    this.vista.set(this.vista() === 'sinrenglon' ? 'planes' : 'sinrenglon');
    this.alDireccion();
  }

  readonly sinRenglon = computed<AcuerdoSinRenglonDelAnio[] | null>(() => {
    const l = this.datos()?.agreements_without_line_list;
    return l ? l.map((a) => ({ ...a, monto: a.amount_cents === null ? null : Number(a.amount_cents) } as AcuerdoSinRenglonDelAnio)) : null;
  });
  readonly totalSinRenglon = computed(() => sumarCentavos(this.sinRenglon() ?? [], (a) => a.amount_cents).toString());

  // ── Las filas ─────────────────────────────────────────────────────────────
  readonly filas = computed<FilaPlan[]>(() => (this.datos()?.plans ?? []).map((p) => this.fila(p)));
  readonly visibles = computed(() => filtrarPorBusqueda(this.filas(), this.busqueda(), (f) => [f.nombre, f.clave]));
  private readonly grupos = computed(() => {
    const deFila = new Map(this.visibles().map((f) => [f.plan.id, f]));
    const g = agruparBandeja(this.visibles().map((f) => f.plan));
    const a = (xs: PlanEnBandeja[]): FilaPlan[] => xs.map((p) => deFila.get(p.id)).filter((f): f is FilaPlan => !!f);
    return { porComprometer: a(g.porComprometer), comprometidos: a(g.comprometidos), cancelados: a(g.cancelados) };
  });
  readonly porComprometer = computed(() => this.grupos().porComprometer);
  readonly comprometidos = computed(() => this.grupos().comprometidos);
  readonly cancelados = computed(() => this.grupos().cancelados);
  readonly hayCerrados = computed(() => this.comprometidos().some((f) => f.plan.status === 'cerrado'));
  /** Lo que pinta la tabla y lo que suma su pie: los cancelados sólo si se piden. */
  readonly filasComprometidos = computed(() => (this.verCancelados() ? [...this.comprometidos(), ...this.cancelados()] : this.comprometidos()));

  private fila(p: PlanEnBandeja): FilaPlan {
    const g = p.progress;
    const dinero = conDinero(g) ? g : null;
    return {
      plan: p,
      nombre: p.supplier.name,
      clave: p.supplier.code,
      renglones: g.lines_active,
      capturado: dinero && 'pending_commit_cents' in g ? aNumero(g.pending_commit_cents) : null,
      esperando: p.updated_at ? diasDesde(diaMxDe(p.updated_at), this.hoy) : null,
      comprometido: dinero ? aNumero(dinero.committed_cents) : null,
      firmado: dinero ? aNumero(dinero.signed_cents) : null,
      pctFirmado: g.signed_pct,
      cumplido: dinero ? aNumero(dinero.fulfilled_cents) : null,
      pctCumplido: g.fulfilled_pct,
      firmados: g.agreements_signed,
      sinMonto: g.agreements_signed_without_amount,
      noCumplio: dinero && g.agreements_not_fulfilled ? aNumero(dinero.not_fulfilled_cents) : null,
      estado: ETIQUETA_ESTADO_PLAN[p.status],
    };
  }

  sumaDe(filas: FilaPlan[], campo: 'committed_cents' | 'signed_cents' | 'fulfilled_cents' | 'pending_commit_cents'): string {
    return sumarCentavos(filas, (f) => (f.plan.progress as unknown as Record<string, string | null | undefined>)[campo]).toString();
  }
  sumaRenglones(filas: FilaPlan[]): number { return filas.reduce((s, f) => s + f.renglones, 0); }
  sumaFirmados(filas: FilaPlan[]): number { return filas.reduce((s, f) => s + f.firmados, 0); }

  pesos(c: string | null | undefined): string { return pesos(c); }
  pct(p: number | null): string { return porcentaje(p); }
  fecha(f: string | null): string { return fechaCorta(f); }
  estadoAcuerdo(s: string): string { return ETIQUETA_ESTADO_ACUERDO[s] ?? s; }
  esperandoTexto(d: number | null): string {
    if (d === null) return '—';
    if (d === 0) return 'hoy';
    return d === 1 ? 'hace 1 día' : `hace ${d} días`;
  }

  abrir(p: PlanEnBandeja): void { void this.router.navigate(['/mkt/planes', p.id]); }

  // ── El año, la búsqueda y la dirección ────────────────────────────────────
  irAAnio(anio: number): void {
    this.anio.set(anio);
    this.datos.set(null);
    this.vista.set('planes');
    this.alDireccion();
    void this.cargar();
  }

  buscarTexto(v: string): void {
    this.busqueda.set(v ?? '');
    this.alDireccion();
  }

  private alDireccion(): void {
    const qp: Record<string, string> = {};
    if (this.anio() !== this.anioDeHoy) qp['anio'] = String(this.anio());
    if (this.vista() === 'sinrenglon') qp['ver'] = 'sinrenglon';
    if (this.busqueda()) qp['q'] = this.busqueda();
    this.location.replaceState(this.router.createUrlTree([], { relativeTo: this.route, queryParams: qp }).toString());
  }

  // ── Nuevo plan ────────────────────────────────────────────────────────────
  nuevoAbierto = false;
  proveedorModelo: ProveedorOpcion | string | null = null;
  readonly sugerencias = signal<ProveedorOpcion[]>([]);
  readonly proveedorElegido = signal<ProveedorOpcion | null>(null);
  readonly errorNuevo = signal<string | null>(null);
  readonly abriendo = signal(false);

  abrirNuevo(): void {
    this.proveedorModelo = null;
    this.proveedorElegido.set(null);
    this.errorNuevo.set(null);
    this.nuevoAbierto = true;
  }

  buscarProveedor(ev: AutoCompleteCompleteEvent): void {
    this.acuerdos.buscarProveedores(ev.query).subscribe({
      next: (r) => { this.sugerencias.set(r); this.errorNuevo.set(null); },
      error: (e) => { this.sugerencias.set([]); this.errorNuevo.set(motivoDelPlan(e as ErrorHttpLike, 'buscar en el catálogo')); },
    });
  }

  elegirProveedor(ev: AutoCompleteSelectEvent): void { this.proveedorElegido.set(ev.value as ProveedorOpcion); }
  teclearProveedor(): void {
    if (typeof this.proveedorModelo === 'string' || !this.proveedorModelo) this.proveedorElegido.set(null);
  }

  async abrirPlan(): Promise<void> {
    const p = this.proveedorElegido();
    if (!p || this.abriendo()) return;
    this.abriendo.set(true);
    try {
      const r = await firstValueFrom(this.svc.abrir(p.id, this.anio()));
      this.nuevoAbierto = false;
      if (!r.created) this.toast.add({ severity: 'info', summary: `${p.name} ya tenía su plan ${this.anio()}`, detail: 'Se abrió ése.' });
      void this.router.navigate(['/mkt/planes', r.id]);
    } catch (e) {
      this.errorNuevo.set(motivoDelPlan(e as ErrorHttpLike, 'abrir el plan'));
    } finally {
      this.abriendo.set(false);
    }
  }
}
