import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, model, signal, untracked } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { timeout, type Subscription } from 'rxjs';
import { cantidadEnPalabras, type ClaseDeDocumento, type DocumentoDeLaCompra } from '@megadulces/contracts';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { motivoHttp, type ErrorHttpLike } from '../../shared/http-motivo';
import { TOPE } from '../anden-offline';
import { ESTILOS_DE_RECIBIR } from '../estilos-de-recibir';
import { fechaCorta, productosEnPalabras, proveedorCorto } from '../ordenes-del-control';

/** `oc`: la compra a la que pertenece. */
export interface DocumentoPorVer { oc: string; clase: ClaseDeDocumento; folio: string }

const NOMBRE: Record<ClaseDeDocumento, string> = { compra: 'Orden de compra', vale: 'Vale', entrada: 'Orden de entrada' };

/** `[PQ.112.23]` Un documento de Kepler de la compra, sin salir de la orden (DR46): qué trae y cuánto. Sin precios. */
@Component({
  selector: 'app-anden-documento',
  standalone: true,
  imports: [ButtonModule, DialogModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog [visible]="!!doc()" (visibleChange)="!$event && doc.set(null)" [modal]="true" [draggable]="false" [dismissableMask]="true" [header]="titulo()" [style]="{ width: '34rem' }">
      @if (datos(); as d) {
        <p class="rc-nota dc-sub">{{ proveedorCorto(d.proveedor_nombre) }} · {{ fechaCorta(d.fecha) }} · {{ productosEnPalabras(d.renglones.length) }}</p>
        @if (d.renglones.length) {
          <ul class="rc-lista">
            @for (r of d.renglones; track $index) {
              <li class="rc-fila"><span class="rc-fila-t">{{ r.nombre || r.sku }}</span><span class="rc-fila-n">{{ r.cantidad ? cantidadEnPalabras(r.cantidad, r.unidad_base) : r.como_dice }}</span><span class="rc-fila-s">SKU {{ r.sku }}</span></li>
            }
          </ul>
        } @else { <p class="rc-nota">En Kepler no dice qué trae.</p> }
      } @else if (error(); as e) {
        <div class="rc-error" role="alert"><p>No se pudo abrir el documento</p><p>{{ e }}</p><button pButton type="button" class="rc-bt" severity="secondary" [outlined]="true" (click)="cargar()">Reintentar</button></div>
      } @else { <p class="rc-nota" role="status">Buscando el documento…</p> }
    </p-dialog>
  `,
  styles: [ESTILOS_DE_RECIBIR, `.dc-sub { margin-bottom: var(--sp-2); }`],
})
export class AndenDocumentoComponent {
  private readonly api = inject(RecepcionOcService);

  readonly sucursal = input.required<string>();
  readonly doc = model<DocumentoPorVer | null>(null);

  readonly titulo = computed(() => { const d = this.doc(); return d ? `${NOMBRE[d.clase]} ${d.folio}` : ''; });
  readonly datos = signal<DocumentoDeLaCompra | null>(null);
  readonly error = signal<string | null>(null);
  readonly cantidadEnPalabras = cantidadEnPalabras;
  readonly fechaCorta = fechaCorta;
  readonly proveedorCorto = proveedorCorto;
  readonly productosEnPalabras = productosEnPalabras;
  private enCurso: Subscription | null = null;

  constructor() {
    effect(() => { this.doc(); untracked(() => this.cargar()); });
    inject(DestroyRef).onDestroy(() => this.enCurso?.unsubscribe());
  }

  cargar(): void {
    this.enCurso?.unsubscribe();
    this.datos.set(null);
    this.error.set(null);
    const d = this.doc();
    if (!d) return;
    this.enCurso = this.api.documento(d.oc, this.sucursal(), d.clase, d.folio).pipe(timeout(TOPE.lectura)).subscribe({
      next: (r) => this.datos.set(r),
      error: (e: unknown) => this.error.set(motivoHttp(e as ErrorHttpLike, 'abrir el documento')),
    });
  }
}
