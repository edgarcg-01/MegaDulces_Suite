import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Subscription } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import type { FacturaDelProveedor, FacturasDelProveedor } from '@megadulces/contracts/http/supplier-delivery-notice';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { AvisosEntregaService, motivoAviso } from '../avisos-entrega.service';

/** El folio como lo imprime el proveedor (serie + folio); sin los dos, el inicio del UUID. */
export const folioDeFactura = (f: Pick<FacturaDelProveedor, 'serie' | 'folio' | 'uuid'>): string =>
  `${f.serie ?? ''}${f.serie && f.folio ? '-' : ''}${f.folio ?? ''}` || `UUID ${f.uuid.slice(0, 8)}`;

/**
 * `[PQ.151]` En el detalle de una OC abierta: las facturas recibidas de su proveedor (15 días), para emparejarlas con
 * sus OC. Se entra desde la OC porque la factura no dice a qué sucursal va (anexo P §4b punto 3).
 *
 * Primario: las que faltan por emparejar, la más nueva primero, con su botón. Secundario: las ya emparejadas, con su
 * aviso. Terciario: las que Kepler ya aplicó, en una línea (no hay nada que hacer con ellas).
 */
@Component({
  selector: 'app-oc-facturas-proveedor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterLink, ButtonModule, LoadStateComponent, SucursalPipe],
  template: `
    <section class="fp" aria-labelledby="fp-t">
      <h3 id="fp-t" class="fp-h">Facturas del proveedor <span class="fp-muted">({{ dias() }} días · totales con IVA)</span></h3>
      @if (!proveedor()) {
        <p class="fp-msg fp-muted">La orden no trae la clave del proveedor: no se pueden buscar sus facturas.</p>
      } @else {
        <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="vacia()" [skeletonRows]="2"
                        emptyIcon="pi-file" emptyTitle="Ninguna factura de este proveedor en {{ dias() }} días"
                        [emptyHint]="pistaVacia()" errorTitle="No se pudieron traer sus facturas" (retry)="cargar()">
          @if (porEmparejar().length) {
            <ul class="fp-list" aria-label="Facturas por emparejar">
              @for (f of porEmparejar(); track f.uuid) {
                <li class="fp-row">
                  <span class="fp-id"><span class="comm-code">{{ folio(f) }}</span>
                    <span class="fp-muted">{{ f.invoice_date | date:'dd/MM/yy' }}</span>
                    <!-- Entró por un RFC que la Suite aprendió de la liga «folio + total» (33 de 295 facturas de 15 días). -->
                    @if (f.issuer_rfc_in_kepler === false) { <span class="fp-otro-rfc">emitida con el RFC {{ f.issuer_rfc }}, que no es el de Kepler</span> }</span>
                  <b class="comm-num fp-total">{{ dinero(f.total_with_tax) }}</b>
                  <a pButton class="p-button-sm p-button-outlined fp-go" [routerLink]="['/compras/avisos-entrega/emparejar']"
                     [queryParams]="{ uuid: f.uuid, sucursal: sucursal(), proveedor: proveedor(), oc: ocFolio() }"
                     [attr.aria-label]="'Emparejar la factura ' + folio(f) + ' con las órdenes de este proveedor'">
                    <span class="p-button-label">Emparejar</span>
                  </a>
                </li>
              }
            </ul>
          } @else {
            <p class="fp-msg fp-muted">Nada por emparejar.</p>
          }
          @if (emparejadas().length) {
            <h4 class="fp-sub">Ya emparejadas <span class="fp-muted">({{ emparejadas().length }})</span></h4>
            <ul class="fp-list" aria-label="Facturas ya emparejadas">
              @for (f of emparejadas(); track f.uuid) {
                <li class="fp-row">
                  <span class="fp-id"><span class="comm-code">{{ folio(f) }}</span>
                    <span class="fp-muted">en {{ f.notice!.sucursal | sucursal }} · {{ f.notice!.created_by }} · {{ f.notice!.created_at | date:'dd/MM/yy' }}</span></span>
                  <b class="comm-num fp-total">{{ dinero(f.total_with_tax) }}</b>
                  <a class="fp-link" [routerLink]="['/compras/avisos-entrega', f.notice!.id]"
                     [attr.aria-label]="'Ver el aviso de la factura ' + folio(f)">Ver el aviso</a>
                </li>
              }
            </ul>
          }
          @if (aplicadas().length) {
            <p class="fp-msg fp-muted">{{ aplicadas().length }} ya {{ aplicadas().length === 1 ? 'está aplicada' : 'están aplicadas' }} en Kepler: no hay nada que emparejar
              ({{ foliosAplicadas() }}).</p>
          }
          @for (n of notas(); track n) { <p class="fp-msg fp-muted">{{ n }}</p> }
        </app-load-state>
      }
    </section>
  `,
  styles: [`
    :host { display: block; }
    .fp-h { margin: 1rem 0 .4rem; font-size: var(--fs-body); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .fp-sub { margin: .75rem 0 .25rem; font-size: var(--fs-sm); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .fp-muted { color: var(--text-muted); font-weight: 400; }
    .fp-msg { margin: .25rem 0; font-size: var(--fs-sm); }
    .fp-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
    /* Folio · total · acción en una rejilla: en el celular la ficha del folio se estiraba y empujaba el botón a otro renglón. */
    .fp-row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: .5rem .75rem; padding: .4rem 0; border-bottom: 1px solid var(--border-color); }
    .fp-row:last-child { border-bottom: 0; }
    .fp-id { display: flex; flex-direction: column; align-items: flex-start; gap: .1rem; min-width: 0; font-size: var(--fs-sm); }
    .fp-total { font-variant-numeric: tabular-nums; }
    .fp-otro-rfc { color: var(--warn-soft-fg, var(--text-main)); overflow-wrap: anywhere; }
    .fp-link { font-size: var(--fs-sm); color: var(--action); }
    .fp-link:focus-visible, .fp-go:focus-visible { outline: 2px solid var(--focus-ring, var(--action)); outline-offset: 2px; }
    @media (pointer: coarse) { .fp-go, .fp-link { min-height: 44px; display: inline-flex; align-items: center; } }
  `],
})
export class OcFacturasProveedorComponent {
  private readonly api = inject(AvisosEntregaService);
  private readonly destroyRef = inject(DestroyRef);

  readonly sucursal = input.required<string>();
  readonly proveedor = input<string | null | undefined>(null);
  /** El folio de la OC desde la que se abre: la página de emparejar regresa a ella. */
  readonly ocFolio = input<string | null>(null);

  readonly data = signal<FacturasDelProveedor | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  private sub?: Subscription;

  readonly dias = computed(() => this.data()?.window_days ?? 15);
  readonly facturas = computed(() => this.data()?.invoices ?? []);
  readonly emparejadas = computed(() => this.facturas().filter((f) => !!f.notice));
  readonly aplicadas = computed(() => this.facturas().filter((f) => !f.notice && !!f.applied));
  readonly porEmparejar = computed(() => this.facturas().filter((f) => !f.notice && !f.applied));
  readonly notas = computed(() => [
    ...(this.data()?.notes ?? []),
    ...(this.data()?.truncated ? ['La lista llegó a su tope: hay más facturas de este proveedor que no se muestran.'] : []),
  ]);
  readonly vacia = computed(() => !!this.data() && !this.facturas().length);
  /** Vacía con su porqué: si el servidor dijo por qué no hay lista, eso; si no, el atraso de la descarga del SAT. */
  readonly pistaVacia = computed(() => this.data()?.notes?.length
    ? this.data()!.notes.join(' ')
    : 'La Suite baja las facturas del SAT con cerca de un día de atraso: si el proveedor acaba de facturar, todavía no llega.');
  readonly foliosAplicadas = computed(() => {
    const fs = this.aplicadas().map((f) => this.folio(f));
    return fs.length > 5 ? `${fs.slice(0, 5).join(', ')} y ${fs.length - 5} más` : fs.join(', ');
  });

  constructor() {
    effect(() => {
      const s = this.sucursal(); const p = this.proveedor();
      untracked(() => (p ? this.cargar(s, p) : this.data.set(null)));
    });
  }

  cargar(s = this.sucursal(), p = this.proveedor()): void {
    if (!p) return;
    this.sub?.unsubscribe();
    this.cargando.set(true);
    this.error.set(null);
    this.sub = this.api.facturas(s, p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.data.set(d); this.cargando.set(false); },
      error: (e) => { this.data.set(null); this.error.set(motivoAviso(e, 'traer las facturas del proveedor')); this.cargando.set(false); },
    });
  }

  folio(f: FacturaDelProveedor): string { return folioDeFactura(f); }

  dinero(v: number | null | undefined): string {
    return v == null ? 'sin total' : Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  }
}
