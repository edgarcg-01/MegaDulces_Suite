import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { importeEstricto, type LoadGuide, type LoadGuideExpense, type PresaleFieldResponse } from '@megadulces/contracts';
import { reducirFoto } from '../../core/util/reducir-foto';
import { esSinSenal } from '../../core/http/sin-senal';
import { PresaleLoadService } from './presale-load.service';

const CONCEPTOS = ['Gasolina', 'Caseta', 'Estacionamiento'] as const;
const money = (n: number): string => '$' + n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * `[MCP.83]` Gastos de ruta de una guía impresa: en qué, cuánto y la foto del comprobante. Se restan del efectivo que la
 * vendedora entrega en caja. Lo registrado se puede quitar mientras la guía no se liquide.
 */
@Component({
  selector: 'app-presale-gastos',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  template: `
    @for (g of guia().expenses ?? []; track g.id) {
      <div class="pg-r">
        <a [href]="g.photo_url" target="_blank" rel="noopener" [attr.aria-label]="'Ver comprobante de ' + g.concept">{{ g.concept }}</a>
        <span class="num">−{{ money(g.amount) }}</span>
        @if (editable()) {
          @if (quitando() === g.id) {
            <button type="button" class="pg-b" [disabled]="guardando()" (click)="quitar(g)">Sí, quitar</button>
            <button type="button" class="pg-b" [disabled]="guardando()" (click)="quitando.set(null)">No</button>
          } @else {
            <button type="button" class="pg-b" [disabled]="guardando()" (click)="quitando.set(g.id)" [attr.aria-label]="'Quitar gasto ' + g.concept">Quitar</button>
          }
        }
      </div>
    }
    @if (err(); as e) { <p class="pg-err" role="alert">{{ e }}</p> }
    @if (editable()) {
      @if (!abierto()) {
        <button type="button" class="pg-mas" (click)="abrir()"><i class="pi pi-plus" aria-hidden="true"></i> Gasto de ruta</button>
      } @else {
        <div class="pg-f" role="group" aria-label="Nuevo gasto de ruta">
          <div class="pg-c" role="group" aria-label="En qué gastaste">
            @for (x of conceptos; track x) {
              <button type="button" [class.on]="elegido() === x" [attr.aria-pressed]="elegido() === x" (click)="elegido.set(x)">{{ x }}</button>
            }
            <button type="button" [class.on]="elegido() === 'otro'" [attr.aria-pressed]="elegido() === 'otro'" (click)="elegido.set('otro')">Otro</button>
          </div>
          @if (elegido() === 'otro') {
            <input type="text" maxlength="120" [ngModel]="otro()" (ngModelChange)="otro.set($event)" placeholder="¿En qué?" aria-label="En qué gastaste" />
          }
          <input type="number" class="num" inputmode="decimal" min="0" step="0.01" [ngModel]="monto()" (ngModelChange)="monto.set($event)" placeholder="¿Cuánto?" aria-label="Cuánto gastaste" />
          <label class="pg-foto" [class.on]="!!foto()">
            <i class="pi" [class.pi-camera]="!foto()" [class.pi-check]="!!foto()" aria-hidden="true"></i> {{ leyendo() ? 'Preparando la foto…' : foto() ? 'Foto lista · cambiar' : 'Foto del comprobante' }}
            <input type="file" accept="image/*" capture="environment" (change)="tomar($event)" />
          </label>
          <button type="button" class="pg-go" [disabled]="!!falta() || guardando()" (click)="guardar()">{{ guardando() ? 'Guardando…' : falta() || 'Guardar gasto' }}</button>
          <button type="button" class="pg-b" [disabled]="guardando()" (click)="abierto.set(false)">Cancelar</button>
        </div>
      }
    }
  `,
  styles: [`
    :host { display:block; margin-top:.5rem; }
    .pg-r { display:flex; align-items:center; gap:.5rem; font-size:var(--fs-sm); border-top:1px dashed var(--border-color); }
    .pg-r a { flex:1; min-width:0; min-height:2.75rem; display:flex; align-items:center; color:var(--text-main); }
    .pg-b { min-height:2.75rem; border:1px solid var(--border-color); border-radius:8px; background:transparent; color:var(--text-main); padding:0 .7rem; font-size:var(--fs-sm); }
    .pg-mas { width:100%; margin-top:.5rem; min-height:2.75rem; border:1px dashed var(--border-color); border-radius:10px; background:transparent; color:var(--text-main); font-size:var(--fs-body); font-weight:600; }
    .pg-f { display:flex; flex-direction:column; gap:.5rem; }
    .pg-c { display:grid; grid-template-columns:repeat(auto-fit, minmax(7.5rem, 1fr)); gap:.4rem; }
    .pg-c button, .pg-foto { min-height:2.75rem; border:1px solid var(--border-color); border-radius:10px; background:var(--card-bg); color:var(--text-main); font-size:var(--fs-body); font-weight:600; }
    .pg-c button.on, .pg-foto.on { border-color:var(--action); box-shadow:0 0 0 1px var(--action); }
    .pg-foto { position:relative; display:flex; align-items:center; justify-content:center; gap:.4rem; cursor:pointer; }
    .pg-foto input { position:absolute; inset:0; opacity:0; cursor:pointer; }
    .pg-f > input { width:100%; height:2.75rem; border:1px solid var(--border-color); border-radius:10px; padding:0 .75rem; background:var(--card-bg); color:var(--text-main); font-size:1rem; }
    .pg-go { min-height:3rem; border:0; border-radius:12px; background:var(--action); color:var(--action-ink); font-weight:700; font-size:var(--fs-body); }
    .pg-go:disabled { opacity:.6; }
    .pg-err { margin:.4rem 0; color:var(--bad-fg); font-size:var(--fs-sm); }
    button:focus-visible, a:focus-visible, .pg-f > input:focus-visible, .pg-foto:focus-within { outline:2px solid var(--focus-ring); outline-offset:2px; }
    .num { font-family:var(--font-mono); font-variant-numeric:tabular-nums; white-space:nowrap; }
  `],
})
export class PresaleGastosComponent {
  private readonly api = inject(PresaleLoadService);
  private readonly destroyRef = inject(DestroyRef);

  readonly guia = input.required<LoadGuide>();
  readonly sucursal = input<string | null>(null);
  /** La lista nueva que contestó el servidor. */
  readonly guardado = output<PresaleFieldResponse>();

  readonly money = money;
  readonly conceptos = CONCEPTOS;
  readonly abierto = signal(false);
  readonly elegido = signal<string | null>(null);
  readonly otro = signal('');
  readonly monto = signal<number | string | null>(null);
  readonly foto = signal<File | null>(null);
  readonly leyendo = signal(false);
  readonly guardando = signal(false);
  readonly quitando = signal<string | null>(null);
  readonly err = signal<string | null>(null);
  /** El mismo id en cada reintento: si la señal se cortó pero sí se guardó, no se duplica. */
  private id = '';

  readonly editable = computed(() => this.guia().status === 'impresa');
  private readonly concepto = computed(() => (this.elegido() === 'otro' ? this.otro().trim() : this.elegido() ?? ''));
  readonly falta = computed<string | null>(() => {
    if (!this.elegido()) return 'Elige en qué gastaste';
    if (this.concepto().length < 3) return 'Escribe en qué gastaste';
    if (!importeEstricto(this.monto())) return 'Escribe cuánto gastaste';
    return this.foto() ? null : 'Falta la foto';
  });

  abrir(): void {
    this.id = crypto.randomUUID();
    this.elegido.set(null);
    this.otro.set('');
    this.monto.set(null);
    this.foto.set(null);
    this.err.set(null);
    this.abierto.set(true);
  }

  async tomar(e: Event): Promise<void> {
    const el = e.target as HTMLInputElement;
    const f = el.files?.[0];
    el.value = '';
    if (!f) return;
    this.leyendo.set(true);
    this.err.set(null);
    try {
      this.foto.set(await reducirFoto(f));
    } catch {
      this.err.set('No se pudo leer la foto. Toma otra.');
    } finally {
      this.leyendo.set(false);
    }
  }

  guardar(): void {
    const foto = this.foto();
    const amount = importeEstricto(this.monto());
    if (this.falta() || !foto || !amount || this.guardando()) return;
    this.enviar(this.api.gasto({ id: this.id, guide_id: this.guia().id, amount, concept: this.concepto() }, foto, this.sucursal()), 'No se guardó el gasto. Vuelve a intentarlo.');
  }

  quitar(g: LoadGuideExpense): void {
    if (this.guardando()) return;
    this.enviar(this.api.anularGasto(g.id, this.sucursal()), 'No se pudo quitar el gasto.');
  }

  private enviar(pide: ReturnType<PresaleLoadService['anularGasto']>, defecto: string): void {
    this.guardando.set(true);
    this.err.set(null);
    pide.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.guardando.set(false);
        this.abierto.set(false);
        this.quitando.set(null);
        this.guardado.emit(d);
      },
      error: (e: HttpErrorResponse) => {
        this.guardando.set(false);
        const m = (e?.error as { message?: string } | null)?.message;
        this.err.set(esSinSenal(e) ? 'Sin señal: no se guardó. Tus datos siguen aquí, vuelve a intentarlo.' : typeof m === 'string' ? m : defecto);
      },
    });
  }
}
