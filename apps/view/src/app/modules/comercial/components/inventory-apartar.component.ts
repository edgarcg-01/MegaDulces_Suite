import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { ComercialService, type BuscadorProducto } from '../comercial.service';
import { textoDeError } from '../pages/recuento-13.logic';
import { TreceMasTreceApi, type Apartado13 } from './trece-mas-trece.api';

/** Las letras que pide el servidor para el motivo (`MOTIVO_MINIMO` en `por-revisar.ts`). */
const MOTIVO_MINIMO = 5;

/**
 * `[ICR.8E.23]` **Apartar un producto dudoso.** El supervisor sabe que algo está mal contado y ya no hay tiempo de
 * recontarlo: lo aparta con su motivo, el cierre no lo ajusta y pasa a Prevención. Se puede regresar hasta el cierre.
 */
@Component({
  selector: 'app-inventory-apartar',
  standalone: true,
  imports: [FormsModule, ButtonModule, InputTextModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="ap-gris">El cierre no lo ajusta: pasa a Prevención. Lo puedes regresar mientras el folio no se cierre.</p>
    @if (apartados().length) {
      <ul class="ap-lista" aria-label="Productos apartados">
        @for (a of apartados(); track a.product_id) {
          <li>
            <span><b>{{ a.producto || 'Producto sin nombre' }}</b>@if (a.sku) { · {{ a.sku }} }<br /><span class="ap-gris">{{ a.motivo }}@if (a.por) { · {{ a.por }} }</span></span>
            <p-button label="Regresar" size="small" severity="secondary" [outlined]="true" [loading]="guardando() === a.product_id" [disabled]="!!guardando()"
                      (onClick)="guardar(a.product_id, null)" [ariaLabel]="'Regresar ' + (a.producto || 'el producto')" />
          </li>
        }
      </ul>
    }
    @if (elegido(); as p) {
      <form class="ap-form" (ngSubmit)="guardar(p.product_id, motivo().trim())">
        <p class="ap-elegido"><b>{{ p.nombre }}</b>@if (p.sku) { · {{ p.sku }} }</p>
        <label for="ap-motivo">¿Por qué lo apartas?</label>
        <input pInputText id="ap-motivo" name="motivo" maxlength="300" autocomplete="off" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" />
        <span class="ap-acc">
          <p-button type="submit" label="Apartar" size="small" severity="secondary" [outlined]="true" [loading]="!!guardando()" [disabled]="!!guardando() || motivo().trim().length < minimo" />
          <p-button label="Cancelar" size="small" [text]="true" [disabled]="!!guardando()" (onClick)="elegido.set(null)" />
        </span>
      </form>
    } @else {
      <form class="ap-form" (ngSubmit)="buscar()">
        <label for="ap-q">Producto</label>
        <input pInputText id="ap-q" name="q" autocomplete="off" enterkeyhint="search" placeholder="Nombre, clave o código" [ngModel]="q()" (ngModelChange)="q.set($event)" />
        <span class="ap-acc"><p-button type="submit" label="Buscar" size="small" severity="secondary" [outlined]="true" [loading]="buscando()" [disabled]="buscando()" /></span>
      </form>
      @if (candidatos().length) {
        <ul class="ap-lista" aria-label="Productos encontrados">
          @for (p of candidatos(); track p.product_id) {
            <li>
              <span><b>{{ p.nombre }}</b> · {{ p.sku || 'sin clave' }}</span>
              <p-button label="Elegir" size="small" severity="secondary" [outlined]="true" (onClick)="elegir(p)" [ariaLabel]="'Elegir ' + p.nombre" />
            </li>
          }
        </ul>
      } @else if (vacia()) { <p class="ap-gris" role="status">Ese producto no está en el folio.</p> }
    }
    @if (error(); as e) { <p class="ap-error" role="alert">{{ e }}</p> }
  `,
  styles: [`
    :host { display: block; }
    p { margin: 0 0 var(--sp-2); }
    .ap-gris { color: var(--text-muted); font-size: var(--fs-sm); }
    .ap-error { color: var(--bad-fg); font-size: var(--fs-sm); }
    .ap-lista { list-style: none; margin: 0 0 var(--sp-3); padding: 0; }
    .ap-lista li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
    .ap-form { display: flex; flex-direction: column; gap: var(--sp-1); max-width: 28rem; margin-bottom: var(--sp-3); }
    .ap-acc { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
  `],
})
export class InventoryApartarComponent {
  private readonly api = inject(TreceMasTreceApi);
  private readonly svc = inject(ComercialService);
  private readonly destroyRef = inject(DestroyRef);

  readonly countId = input.required<string>();
  readonly apartados = input.required<readonly Apartado13[]>();
  /** La lista cambió: el panel vuelve a leer su estado. */
  readonly cambio = output<void>();

  readonly minimo = MOTIVO_MINIMO;
  readonly q = signal('');
  readonly motivo = signal('');
  readonly buscando = signal(false);
  readonly vacia = signal(false);
  readonly candidatos = signal<BuscadorProducto[]>([]);
  readonly elegido = signal<BuscadorProducto | null>(null);
  readonly guardando = signal<string | null>(null);
  readonly error = signal<string | null>(null);

  buscar(): void {
    const q = this.q().trim();
    if (!q || this.buscando()) return;
    this.buscando.set(true);
    this.vacia.set(false);
    this.error.set(null);
    this.svc.buscarProductosDelFolio(this.countId(), q, null, 8).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.buscando.set(false);
        this.candidatos.set(r.productos ?? []);
        this.vacia.set(!(r.productos ?? []).length);
      },
      error: (e) => {
        this.buscando.set(false);
        this.error.set(textoDeError(e));
      },
    });
  }

  elegir(p: BuscadorProducto): void {
    this.motivo.set('');
    this.error.set(null);
    this.elegido.set(p);
  }

  /** `motivo` null = regresarlo. */
  guardar(productId: string, motivo: string | null): void {
    if (this.guardando() || (motivo !== null && motivo.length < MOTIVO_MINIMO)) return;
    this.guardando.set(productId);
    this.error.set(null);
    this.api.apartar(this.countId(), productId, motivo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.guardando.set(null);
        if (motivo !== null) {
          this.elegido.set(null);
          this.candidatos.set([]);
          this.q.set('');
        }
        this.cambio.emit();
      },
      error: (e) => {
        this.guardando.set(null);
        this.error.set(textoDeError(e));
      },
    });
  }
}
