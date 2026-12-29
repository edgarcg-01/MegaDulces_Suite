import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { decimalesDeUnidad } from '@megadulces/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { uuidV4 } from '../../../core/utils/uuid';
import { ComercialService, type BuscadorProducto } from '../comercial.service';
import { nombreDeUnidad } from '../pages/conteo-niveles';
import { avisoSinEquivalencia, leerCantidad, preguntaDelOtro, textoDeError, unidadNativa, unidadesDelElegido } from '../pages/recuento-13.logic';
import { CantidadContadaComponent } from './cantidad-contada.component';
import { unidadParaEnviar } from './cantidad-contada.logic';
import { TreceMasTreceApi } from './trece-mas-trece.api';

/** Las letras que pide el servidor para el motivo (`MOTIVO_MINIMO_DEL_FALTANTE` en `faltante-en-nivel.ts`). */
const MOTIVO_MINIMO = 5;

/**
 * `[ICR.8E.9]` **Agregar lo que se saltaron en un nivel ya cerrado.** El supervisor lo tiene enfrente: escribe la etiqueta
 * del nivel, busca el producto, dice cuántas hay y por qué. Entra a su nombre; si no cuadra, lo recuenta otra persona.
 */
@Component({
  selector: 'app-inventory-agregar-faltante',
  standalone: true,
  imports: [FormsModule, ButtonModule, InputTextModule, CantidadContadaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="af-gris">Para un producto que se saltaron. Queda a tu nombre, con su motivo; si no cuadra, lo recuenta otra persona.</p>
    @if (elegido(); as p) {
      <form class="af-form" (ngSubmit)="revisar()">
        <p><b>{{ p.nombre }}</b>@if (p.sku) { · {{ p.sku }} }</p>
        <label for="af-nivel">Etiqueta del nivel</label>
        <input pInputText id="af-nivel" name="nivel" maxlength="12" autocomplete="off" autocapitalize="characters" placeholder="Por ejemplo, TA035" [ngModel]="nivel()" (ngModelChange)="cambiar(nivel, $event)" />
        <app-cantidad-contada [etiqueta]="preguntaDelOtro(unidad() ?? nativa())" [unidades]="unidades()" [maximoDeBotones]="6" [nombreCompleto]="true" [admiteDecimales]="conDecimales()"
                              [cantidad]="cantidad()" (cantidadChange)="cambiar(cantidad, $event)" [unidad]="unidad()" (unidadChange)="cambiar(unidad, $event)" [invalido]="!!errorCantidad()">
          @if (sinEquivalencia(); as a) { <p class="af-gris" role="note">{{ a }}</p> }
        </app-cantidad-contada>
        <label for="af-motivo">¿Por qué faltaba?</label>
        <input pInputText id="af-motivo" name="motivo" maxlength="300" autocomplete="off" [ngModel]="motivo()" (ngModelChange)="cambiar(motivo, $event)" />
        @if (confirmar(); as c) {
          <p class="af-conf" role="status">Vas a agregar <b>{{ c.cuanto }}</b> en <b>{{ c.nivel }}</b>.</p>
          <span class="af-acc">
            <p-button label="Sí, agregar" size="small" severity="secondary" [outlined]="true" [loading]="guardando()" [disabled]="guardando()" (onClick)="guardar()" />
            <p-button label="Corregir" size="small" [text]="true" [disabled]="guardando()" (onClick)="confirmar.set(null)" />
          </span>
        } @else {
          <span class="af-acc">
            <p-button type="submit" label="Agregar" size="small" severity="secondary" [outlined]="true" [disabled]="!listo()" />
            <p-button label="Cancelar" size="small" [text]="true" (onClick)="otro()" />
          </span>
        }
      </form>
    } @else {
      <form class="af-form" (ngSubmit)="buscar()">
        <label for="af-q">Producto</label>
        <input pInputText id="af-q" name="q" autocomplete="off" enterkeyhint="search" placeholder="Nombre, clave o código" [ngModel]="q()" (ngModelChange)="q.set($event)" />
        <span class="af-acc"><p-button type="submit" label="Buscar" size="small" severity="secondary" [outlined]="true" [loading]="buscando()" [disabled]="buscando()" /></span>
      </form>
      @if (candidatos().length) {
        <ul class="af-lista" aria-label="Productos encontrados">
          @for (p of candidatos(); track p.product_id) {
            <li>
              <span><b>{{ p.nombre }}</b> · {{ p.sku || 'sin clave' }}</span>
              <p-button label="Elegir" size="small" severity="secondary" [outlined]="true" (onClick)="elegir(p)" [ariaLabel]="'Elegir ' + p.nombre" />
            </li>
          }
        </ul>
      } @else if (vacia()) { <p class="af-gris" role="status">No se encontró ese producto.</p> }
    }
    @if (error(); as e) { <p class="af-error" role="alert">{{ e }}</p> }
    @if (hecho(); as h) { <p class="af-gris" role="status">{{ h }}</p> }
  `,
  styles: [`
    :host { display: block; }
    p { margin: 0 0 var(--sp-2); }
    .af-gris { color: var(--text-muted); font-size: var(--fs-sm); }
    .af-error { color: var(--bad-fg); font-size: var(--fs-sm); }
    .af-lista { list-style: none; margin: 0 0 var(--sp-3); padding: 0; }
    .af-lista li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
    .af-form { display: flex; flex-direction: column; gap: var(--sp-2); max-width: 28rem; margin-bottom: var(--sp-3); }
    .af-acc { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .af-conf { margin: 0; }
  `],
})
export class InventoryAgregarFaltanteComponent {
  private readonly api = inject(TreceMasTreceApi);
  private readonly svc = inject(ComercialService);
  private readonly destroyRef = inject(DestroyRef);

  readonly countId = input.required<string>();
  /** Se agregó uno: el panel vuelve a leer su estado. */
  readonly cambio = output<void>();

  readonly preguntaDelOtro = preguntaDelOtro;
  readonly q = signal('');
  readonly buscando = signal(false);
  readonly vacia = signal(false);
  readonly candidatos = signal<BuscadorProducto[]>([]);
  readonly elegido = signal<BuscadorProducto | null>(null);
  readonly nivel = signal('');
  readonly cantidad = signal('');
  readonly unidad = signal<string | null>(null);
  readonly motivo = signal('');
  readonly guardando = signal(false);
  readonly error = signal<string | null>(null);
  readonly hecho = signal<string | null>(null);
  /** Lo que se va a mandar. El `envio` nace aquí: reintentar tras una falla de red no lo duplica. */
  readonly confirmar = signal<{ cuanto: string; nivel: string; dto: { nivel: string; product_id: string; cantidad: number; unidad?: string; motivo: string; envio: string } } | null>(null);

  readonly unidades = computed(() => unidadesDelElegido(this.elegido()));
  readonly nativa = computed(() => unidadNativa(this.elegido()));
  readonly conDecimales = computed(() => decimalesDeUnidad(this.unidad() ?? this.nativa()) > 0);
  readonly errorCantidad = computed(() => leerCantidad(this.cantidad(), this.conDecimales()).error);
  readonly sinEquivalencia = computed(() => avisoSinEquivalencia(this.unidades(), this.unidad(), this.nativa()));
  readonly listo = computed(() => !!this.nivel().trim() && (leerCantidad(this.cantidad(), this.conDecimales()).valor ?? 0) > 0 && this.motivo().trim().length >= MOTIVO_MINIMO);

  buscar(): void {
    const q = this.q().trim();
    if (!q || this.buscando()) return;
    this.buscando.set(true);
    this.vacia.set(false);
    this.error.set(null);
    this.hecho.set(null);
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
    this.cantidad.set('');
    this.unidad.set(null);
    this.error.set(null);
    this.confirmar.set(null);
    this.elegido.set(p);
  }

  /** Cambiar cualquier dato quita la confirmación: se confirma lo que se ve. */
  cambiar<T>(campo: { set(v: T): void }, v: T): void {
    campo.set(v);
    this.confirmar.set(null);
    this.error.set(null);
  }

  revisar(): void {
    const p = this.elegido();
    const { valor } = leerCantidad(this.cantidad(), this.conDecimales());
    if (!p || !this.listo() || valor === null) return;
    const unidad = unidadParaEnviar(this.unidad(), this.unidades());
    const nivel = this.nivel().trim().toUpperCase();
    this.confirmar.set({
      cuanto: `${valor.toLocaleString('es-MX')} ${nombreDeUnidad(unidad ?? this.nativa(), valor)}`.trim(),
      nivel,
      dto: { nivel, product_id: p.product_id, cantidad: valor, ...(unidad ? { unidad } : {}), motivo: this.motivo().trim(), envio: uuidV4() },
    });
  }

  guardar(): void {
    const c = this.confirmar();
    if (!c || this.guardando()) return;
    this.guardando.set(true);
    this.error.set(null);
    this.api.agregarFaltante(this.countId(), c.dto).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.guardando.set(false);
        this.hecho.set(`Se agregaron ${c.cuanto} de ${this.elegido()?.nombre ?? 'ese producto'} en ${c.nivel}.`);
        // El nivel y el motivo se quedan: si se saltaron uno, suelen haberse saltado varios ahí mismo.
        this.otro();
        this.cambio.emit();
      },
      error: (e) => {
        this.guardando.set(false);
        this.error.set(textoDeError(e));
      },
    });
  }

  otro(): void {
    this.elegido.set(null);
    this.confirmar.set(null);
    this.candidatos.set([]);
    this.q.set('');
  }
}
