import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { ToastModule } from 'primeng/toast';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { DialogModule } from 'primeng/dialog';
import { TagModule } from 'primeng/tag';
import { MessageService } from 'primeng/api';
import { ComprasService, SupplierParam, SupplierOrder, SupplierOrderParamsDto, ReplenishmentSettings } from '../compras.service';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { CheckboxModule } from 'primeng/checkbox';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { PARAMETROS_COMPRA_TABS } from '../parametros-compra-tabs';

/**
 * RA-PRO.3/10 — Parámetros de pedido por proveedor. Kepler NO codifica lead time real; se
 * captura aquí. RA-PRO.10 suma el CICLO manual (cadencia override + colchón) y el MÍNIMO DE
 * COMPRA (en $ o cajas). El motor: horizonte = cadencia+colchón; el mínimo se evalúa por
 * proveedor (total) y sube el pedido al mínimo (repartiendo en los que más rotan). El botón
 * "Ver pedido" muestra el consolidado ya evaluado. Superficie Operations (denso, tokens).
 */
@Component({
  selector: 'app-compras-proveedores',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, ButtonModule, TableModule, ToastModule, InputTextModule, InputNumberModule, IconFieldModule, InputIconModule, DialogModule, TagModule, CheckboxModule, SucursalPipe, PageTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService],
  template: `
    <div class="surf-page in cp-page">
      <p-toast></p-toast>
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <!-- [NAV.5] «Parámetros de compra» es ahora el nombre del apartado (esta pantalla y sus dos hermanas); ésta es la de cada proveedor. -->
          <h1>Parámetros por proveedor</h1>
          <p class="surf-page-sub">El motor <strong>analiza y fija solo</strong> el fill rate, la cobertura y el colchón por proveedor (del histórico de recepciones, cadencia de compra y variabilidad de demanda). Los campos muestran el valor <em>auto</em> como placeholder; captura solo si quieres <strong>forzar</strong> un override manual.</p>
        </div>
      </header>

      <app-page-tabs [tabs]="tabs" />

      <!-- RA-PRO.27 — parámetros globales del fill rate (aplican a todo el pedido) -->
      @if (settings(); as s) {
        <div class="cp-settings" role="group" aria-label="Parámetros globales del fill rate">
          <span class="cp-settings-title"><i class="pi pi-sliders-h"></i> Fill rate global</span>
          <label title="Meses de historia de recepciones para calcular el fill rate">Ventana
            <input pInputText type="number" min="30" max="730" [(ngModel)]="s.fill_window_days" (change)="saveSettings()" class="cp-num" /> d</label>
          <label title="Recepciones mínimas de un proveedor para confiar en su fill rate; con menos, se asume 100%">Mín. recepciones
            <input pInputText type="number" min="1" max="50" [(ngModel)]="s.fill_min_lines" (change)="saveSettings()" class="cp-num" /></label>
          <!-- [PQ.169] D49: «Tope inflado» se retiró — el fill rate ya no infla el pedido, y un control sin efecto mentiría. -->
          <label title="Días de cobertura cuando el pedido no trae uno explícito">Cobertura default
            <input pInputText type="number" min="1" max="120" [(ngModel)]="s.default_coverage_days" (change)="saveSettings()" class="cp-num" /> d</label>
        </div>
      }

      <div class="cp-filters">
        <p-iconfield class="cp-search">
          <p-inputicon class="pi pi-search" />
          <input pInputText type="text" [(ngModel)]="search" (keyup.enter)="load()" placeholder="Buscar proveedor…" aria-label="Buscar proveedor" />
        </p-iconfield>
        <span class="cp-count">{{ rows().length | number }} proveedores</span>
      </div>

      <p-table [value]="rows()" [loading]="loading()" [scrollable]="true" scrollHeight="flex"
               [paginator]="true" [rows]="50" [rowsPerPageOptions]="[50, 100, 200]"
               styleClass="p-datatable-sm cp-table">
        <ng-template #header>
          <tr>
            <th>Proveedor</th>
            <th class="cp-r">Prod.</th>
            <th class="cp-r" title="Días de entrega (pedido→recepción). Alimenta la cobertura automática (cadencia de compra + lead).">Lead (d)</th>
            <th class="cp-r" title="Mínimo de compra en cajas">Mín cajas</th>
            <th class="cp-r" title="Mínimo de compra en $">Mín $</th>
            <th class="cp-r cp-sep" title="Fill rate manual (%): gana sobre el histórico. Vacío = automático por recepciones. Es un dato para negociar: ya no infla el pedido.">Fill %</th>
            <th class="cp-r" title="RA-PRO.27 — colchón adicional % sobre el sugerido de este proveedor">Colchón %</th>
            <th class="cp-r" title="RA-PRO.27 — días de cobertura propios (reemplazan el global del filtro)">Cobertura (d)</th>
            <th class="cp-r cp-sep" title="WMS-REC.8 — faltantes reclamados en la ventana (los que no se descartaron bajan el fill rate)">Reclamos</th>
            @if (lineas(); as l) { <th class="cp-c" title="En el Pedido, el comprador elige a qué proveedor le compra los productos de esta línea. Lo cambia quien autoriza compras.">Elegir a quién comprar</th> }
            <th class="cp-r" style="width:6rem"><span class="sr-only">Acciones</span></th>
            <th style="width:2rem"><span class="sr-only">Guardado</span></th>
          </tr>
        </ng-template>
        <ng-template #body let-r>
          <tr>
            <td>{{ r.name }}</td>
            <td class="cp-r cp-muted">{{ r.product_count | number }}</td>
            <td class="cp-r"><input pInputText type="number" min="0" max="365" [(ngModel)]="r.lead_time_days" (change)="saveLead(r)" class="cp-num" [class.cp-unset]="r.lead_time_days == null" placeholder="7*" /></td>
            <td class="cp-r"><input pInputText type="number" min="0" [(ngModel)]="r.min_order_boxes" (change)="saveParam(r, { min_order_boxes: numOrNull(r.min_order_boxes) })" class="cp-num" [class.cp-unset]="r.min_order_boxes == null" placeholder="—" /></td>
            <td class="cp-r"><p-inputnumber [(ngModel)]="r.min_order_amount" (onBlur)="saveParam(r, { min_order_amount: numOrNull(r.min_order_amount) })" mode="currency" currency="MXN" locale="es-MX" [maxFractionDigits]="0" [min]="0" [showButtons]="false" inputStyleClass="cp-num" placeholder="—" /></td>
            <td class="cp-r cp-sep">
              <input pInputText type="number" min="1" max="100" [(ngModel)]="r.fill_pct" (change)="saveParam(r, { fill_rate_override: r.fill_pct == null || r.fill_pct === undefined ? null : numOrNull(r.fill_pct)! / 100 })" class="cp-num" [class.cp-unset]="r.fill_pct == null"
                     [placeholder]="r.fill_rate_auto != null ? ((r.fill_rate_auto * 100 | number:'1.0-0') + '% auto') : 'auto'"
                     [title]="fillTip(r)" />
              <!-- WMS-REC.8 — de dónde salió el número: OCs nuestras, el andén, o las dos. -->
              @if (r.fill_evidence && r.fill_evidence !== 'none') {
                <span class="cp-ev" [title]="fillTip(r)">{{ evLabel(r.fill_evidence) }}</span>
              }
            </td>
            <td class="cp-r"><input pInputText type="number" min="0" max="100" [(ngModel)]="r.safety_pct" (change)="saveParam(r, { safety_pct: numOrNull(r.safety_pct) })" class="cp-num" [class.cp-unset]="r.safety_pct == null" [placeholder]="r.auto_safety_pct ? (r.auto_safety_pct + '% auto') : '0'" /></td>
            <td class="cp-r"><input pInputText type="number" min="1" max="120" [(ngModel)]="r.coverage_days_override" (change)="saveParam(r, { coverage_days_override: numOrNull(r.coverage_days_override) })" class="cp-num" [class.cp-unset]="r.coverage_days_override == null" [placeholder]="r.auto_coverage_days ? (r.auto_coverage_days + ' auto') : 'global'" /></td>
            <td class="cp-r cp-sep">
              @if (r.claims_open) {
                <a class="cp-claims" [routerLink]="['/compras/reclamos']" [queryParams]="{ status: 'abiertos', supplier_id: r.id }"
                   [title]="'Ver los ' + r.claims_open + ' reclamo(s) abiertos de este proveedor'">
                  {{ r.claims_open | number }}
                  @if (r.claims_amount_open) { <span class="cp-claims-amt">{{ money(r.claims_amount_open) }}</span> }
                </a>
              } @else { <span class="cp-none">—</span> }
            </td>
            @if (lineas(); as l) {
              <td class="cp-c">
                <p-checkbox [binary]="true" [ngModel]="l.has(r.id)" (ngModelChange)="cambiarLinea(r, $event)" [disabled]="!puedeEncender || lineaGuardando()"
                            [ariaLabel]="'Elegir a quién comprarle ' + r.name"></p-checkbox>
              </td>
            }
            <td class="cp-r"><button pButton type="button" class="p-button-sm p-button-text" (click)="openOrder(r)"><span class="p-button-icon p-button-icon-left pi pi-list" aria-hidden="true"></span><span class="p-button-label">Ver pedido</span></button></td>
            <td class="cp-r">@if (savedId() === r.id) { <i class="pi pi-check cp-ok"></i> }</td>
          </tr>
        </ng-template>
        <ng-template #emptymessage>
          <tr><td colspan="12" class="cp-empty">Sin proveedores.</td></tr>
        </ng-template>
      </p-table>
      <p class="cp-foot">Estos parámetros son EXACTAMENTE los que usa <strong>/compras/pedido</strong> (mismo motor). Los placeholders <em>"… auto"</em> son lo que el <strong>análisis</strong> calculó: <strong>Fill %</strong> del histórico de recepciones (sólo se muestra: el pedido ya no se infla por él) · <strong>Colchón %</strong> de la variabilidad (estable 0 / medio 10 / volátil 20) · <strong>Cobertura</strong> de la cadencia real de compra + lead time. Escribe un valor solo para <strong>forzar</strong> un override (gana sobre el auto). <strong>Lead</strong> y <strong>Mín</strong> afinan la cobertura automática y el mínimo de compra. Los globales de arriba controlan la ventana y la muestra mínima del fill rate.</p>

      <p-dialog [(visible)]="orderVisible" [modal]="true" [style]="{ width: '54rem' }" [dismissableMask]="true" [header]="order()?.supplier?.name || 'Pedido consolidado'">
        @if (orderLoading()) { <div class="cp-dlg-msg">Calculando…</div> }
        @else if (order()) {
          @if (order(); as o) {
          <div class="cp-dlg-head">
            <div class="cp-dlg-tot">
              <span class="cp-dlg-lbl">Sugerido</span>
              <span class="cp-dlg-val">{{ o.totals.suggested_cajas | number:'1.0-1' }} cja · {{ money(o.totals.suggested_amount) }}</span>
            </div>
            <i class="pi pi-arrow-right cp-dlg-arrow"></i>
            <div class="cp-dlg-tot">
              <span class="cp-dlg-lbl">Pedido {{ o.padded ? '(subido al mínimo)' : '' }}</span>
              <span class="cp-dlg-val cp-strong">{{ o.totals.cajas | number:'1.0-1' }} cja · {{ money(o.totals.amount) }}</span>
            </div>
            @if (o.padded) { <p-tag value="Subido al mínimo" severity="warn" styleClass="cp-dlg-tag"></p-tag> }
            @if (o.supplier.min_order_amount) { <span class="cp-dlg-min">mín {{ money(o.supplier.min_order_amount) }}</span> }
            @else if (o.supplier.min_order_boxes) { <span class="cp-dlg-min">mín {{ o.supplier.min_order_boxes }} cja</span> }
          </div>
          <table class="cp-dlg-table">
            <thead><tr><th>Almacén</th><th>SKU</th><th>Producto</th><th class="cp-r" title="En cajas.">Exist. (cj)</th><th class="cp-r" title="En cajas.">Sugerido (cj)</th><th class="cp-r" title="En cajas.">Pedir (cj)</th><th class="cp-r" title="Lo que se pide, en cajas, después de cubrir el mínimo del proveedor.">Cajas</th><th class="cp-r" title="Cajas × costo de caja: sin IVA.">$ sin IVA</th></tr></thead>
            <tbody>
              @for (l of o.lines; track l.product_id + l.warehouse_id) {
                <tr>
                  <td class="cp-muted">{{ l.warehouse_code | sucursal }}</td>
                  <td class="cp-mono">{{ l.sku }}</td>
                  <td>{{ l.nombre }}</td>
                  <td class="cp-r cp-muted">{{ l.on_hand | number:'1.0-0' }}</td>
                  <td class="cp-r cp-muted">{{ l.suggested | number:'1.0-0' }}</td>
                  <td class="cp-r cp-strong" [class.cp-padded]="l.final > l.suggested">{{ l.final | number:'1.0-0' }}</td>
                  <td class="cp-r">{{ l.cajas | number:'1.0-1' }}</td>
                  <td class="cp-r">{{ money(l.line_cost) }}</td>
                </tr>
              }
              @empty { <tr><td colspan="8" class="cp-empty">Sin nada por pedir a este proveedor ahora.</td></tr> }
            </tbody>
          </table>
          }
        }
      </p-dialog>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .cp-settings { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; margin-bottom: .75rem; padding: .6rem .9rem;
      border: 1px solid var(--border-color); border-radius: var(--r-md, 12px); background: var(--card-bg); }
    .cp-settings-title { font-size: .78rem; font-weight: 600; color: var(--text-main); display: inline-flex; align-items: center; gap: .35rem; }
    .cp-settings label { font-size: .76rem; color: var(--text-muted); display: inline-flex; align-items: center; gap: .35rem; }
    :host ::ng-deep .cp-settings .cp-num { width: 4.5rem; min-width: 4.5rem; }
    th.cp-sep, td.cp-sep { border-left: 2px solid var(--border-color); }
    .cp-filters { display: flex; gap: .5rem; align-items: center; margin-bottom: .75rem; }
    :host ::ng-deep .cp-search input { min-width: 16rem; }
    .cp-count { margin-left: auto; font-size: .8rem; color: var(--text-muted); }
    .cp-table { font-size: .84rem; }
    .cp-r { text-align: right; font-variant-numeric: tabular-nums; }
    .cp-c { text-align: center; }
    .cp-muted { color: var(--text-muted); }
    /* Auto-ajuste al valor: el input crece con su contenido (acotado), así no se corta
       el dato (ej. Mín $ grande). field-sizing es soportado por el Chromium de la app.
       ng-deep porque cp-num también viste el input interno de <p-inputnumber> (Mín $). */
    :host ::ng-deep .cp-num { field-sizing: content; min-width: 4rem; max-width: 12rem; width: auto; text-align: right; }
    .cp-unset { color: var(--text-muted); }
    .cp-ok { color: var(--ok-fg); }
    .cp-empty { color: var(--text-muted); padding: 1rem; text-align: center; }
    .cp-foot { font-size: .72rem; color: var(--text-muted); margin-top: .5rem; }
    .cp-mono { font-family: var(--font-mono, ui-monospace, monospace); font-size: .78rem; }
    .cp-strong { font-weight: 700; }
    .cp-padded { color: var(--action); }
    .cp-dlg-msg { color: var(--text-muted); padding: 1rem; }
    .cp-dlg-head { display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; margin-bottom: .75rem; padding-bottom: .6rem; border-bottom: 1px solid var(--border-color); }
    .cp-dlg-tot { display: flex; flex-direction: column; }
    .cp-dlg-lbl { font-size: .7rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: .03em; }
    .cp-dlg-val { font-size: .95rem; font-variant-numeric: tabular-nums; }
    .cp-dlg-arrow { color: var(--text-muted); }
    .cp-dlg-min { font-size: .78rem; color: var(--text-muted); margin-left: auto; }
    .cp-dlg-table { width: 100%; border-collapse: collapse; font-size: .8rem; }
    .cp-dlg-table th { text-align: left; color: var(--text-muted); font-weight: 600; font-size: .7rem; text-transform: uppercase; padding: .25rem .5rem; border-bottom: 1px solid var(--border-color); }
    .cp-dlg-table td { padding: .25rem .5rem; border-bottom: 1px solid var(--border-color); }
    /* WMS-REC.8 — procedencia del fill rate + reclamos abiertos */
    .cp-ev { display: block; font-size: .64rem; letter-spacing: .04em; text-transform: uppercase; color: var(--text-muted); margin-top: .1rem; }
    .cp-claims { display: inline-flex; flex-direction: column; align-items: flex-end; gap: .05rem; color: var(--bad-fg); font-weight: 700; font-variant-numeric: tabular-nums; text-decoration: none; }
    .cp-claims:hover, .cp-claims:focus-visible { text-decoration: underline; }
    .cp-claims-amt { font-size: .68rem; font-weight: 500; color: var(--text-muted); }
    .cp-none { color: var(--text-muted); }
  `],
})
export class ComprasProveedoresComponent implements OnInit {
  /** `[NAV.5]` La barra del apartado «Parámetros de compra»: la pinta esta página y sus dos hermanas. */
  readonly tabs = PARAMETROS_COMPRA_TABS;
  private readonly api = inject(ComprasService);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);

  rows = signal<SupplierParam[]>([]);
  loading = signal(false);
  savedId = signal<string | null>(null);
  search = '';
  settings = signal<ReplenishmentSettings | null>(null); // RA-PRO.27 — parámetros globales

  orderVisible = false;
  order = signal<SupplierOrder | null>(null);
  orderLoading = signal(false);

  /** `[PQ.203]` D60: las líneas en las que se elige proveedor. `null` = sin leer o no disponible: la columna no sale. */
  readonly lineas = signal<ReadonlySet<string> | null>(null);
  readonly lineaGuardando = signal(false);
  readonly puedeEncender = inject(PermissionsService).has(Permission.COMPRAS_REQUISICIONES_AUTORIZAR);

  ngOnInit(): void { this.load(); this.loadSettings(); this.cargarLineas(); }

  private cargarLineas(): void {
    this.api.openSupplierLines().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.lineas.set(r.available ? new Set(r.lines.map((l) => l.supplier_id)) : null),
      error: () => this.lineas.set(null),
    });
  }
  cambiarLinea(r: SupplierParam, encender: boolean): void {
    const antes = this.lineas();
    this.lineaGuardando.set(true);
    this.lineas.update((l) => { const n = new Set(l ?? []); if (encender) n.add(r.id); else n.delete(r.id); return n; });
    this.api.setOpenSupplierLine(r.id, encender).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => { this.lineas.set(new Set(x.lines.map((l) => l.supplier_id))); this.lineaGuardando.set(false); this.flash(r.id); },
      error: (e) => {
        this.lineaGuardando.set(false);
        this.lineas.set(antes);   // la casilla regresa a lo guardado
        this.toast.add({ severity: 'error', summary: 'No se guardó el cambio', detail: motivoHttp(e, 'guardar el cambio') });
      },
    });
  }

  private carga?: Subscription;
  /** Una búsqueda nueva cancela la anterior: si no, la lista completa llegaba después y tapaba lo buscado. */
  load(): void {
    this.carga?.unsubscribe();
    this.loading.set(true);
    this.carga = this.api.listSuppliers(this.search || undefined).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      // fill_pct = fill_rate_override en % para editar cómodo (se reconvierte a fracción al guardar).
      next: (r) => { this.rows.set(r.map((s) => ({ ...s, fill_pct: s.fill_rate_override == null ? null : Math.round(s.fill_rate_override * 100) }))); this.loading.set(false); },
      error: () => { this.loading.set(false); this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudieron cargar los proveedores.' }); },
    });
  }

  loadSettings(): void {
    this.api.getReplenishmentSettings().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (s) => this.settings.set(s), error: () => {},
    });
  }

  saveSettings(): void {
    const s = this.settings();
    if (!s) return;
    this.api.updateReplenishmentSettings(s).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.settings.set(r); this.toast.add({ severity: 'success', summary: 'Guardado', detail: 'Parámetros globales actualizados.' }); },
      error: () => this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudieron guardar los parámetros.' }),
    });
  }

  numOrNull(v: unknown): number | null { return v == null || (v as string) === '' || Number.isNaN(Number(v)) ? null : Number(v); }
  private flash(id: string) { this.savedId.set(id); setTimeout(() => this.savedId.set(null), 1500); }

  saveLead(r: SupplierParam): void {
    this.api.setSupplierLeadTime(r.id, this.numOrNull(r.lead_time_days)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => this.flash(r.id),
      error: () => this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo guardar el lead time.' }),
    });
  }

  saveParam(r: SupplierParam, patch: SupplierOrderParamsDto): void {
    this.api.setSupplierOrderParams(r.id, patch).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => this.flash(r.id),
      error: () => this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo guardar el parámetro.' }),
    });
  }

  openOrder(r: SupplierParam): void {
    this.orderVisible = true;
    this.order.set(null);
    this.orderLoading.set(true);
    this.api.supplierOrder(r.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (o) => { this.order.set(o); this.orderLoading.set(false); },
      error: () => { this.orderLoading.set(false); this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo calcular el pedido.' }); },
    });
  }

  money(v: number | string | null | undefined) { return (Number(v ?? 0) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }); }

  // WMS-REC.8 — procedencia del fill rate. `recv` = vales de entrada del andén con su
  // reclamo; `po` = nuestras órdenes de compra. La compra mayoritaria nace en Kepler, así
  // que sin el andén este número decía 100% por falta de datos, no por buen surtido.
  evLabel(ev: string): string {
    return ({ po: 'OC', recv: 'andén', 'po+recv': 'OC+andén' } as Record<string, string>)[ev] || '';
  }
  fillTip(r: SupplierParam): string {
    if (!r.fill_receptions) return 'sin historia — asume 100%';
    const src = ({ po: 'órdenes de compra', recv: 'vales de entrada del andén', 'po+recv': 'órdenes de compra + vales del andén' } as Record<string, string>)[r.fill_evidence || 'none'] || 'historia';
    const cl = r.claims_open ? ` · ${r.claims_open} reclamo(s) abierto(s)` : '';
    return `${r.fill_receptions} renglón(es) en la ventana, de ${src}${cl}`;
  }
}
