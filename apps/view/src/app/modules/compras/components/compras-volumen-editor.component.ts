import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import type { ProductPriceTierScaleDto } from '@megadulces/contracts';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { normalizarDecimal, unidadTexto } from '../cambios-precio';
import { NIVELES_MAXIMOS, cantidad, hastaDe, valorDelCampo, type EscalaTecleada, type NivelTecleado } from '../precio-por-volumen';

/**
 * `[CPK.1.7.5]` Los niveles de precio por volumen de una unidad, dentro de «Proponer cambio». La escala de hoy viene
 * puesta; se teclea «Desde» y el markup o el precio, y el otro lo llena el servidor. «Hasta» sale del siguiente nivel.
 */
@Component({
  selector: 'app-compras-volumen-editor',
  standalone: true,
  imports: [FormsModule, ButtonModule, InputTextModule, SegmentedComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (escala(); as e) {
      <div class="cpv-unidad">
        <span class="cpv-sub">Unidad</span>
        @if (opciones().length > 1) {
          <app-segmented [options]="opciones()" [value]="e.unidad" (valueChange)="unidad.set($event)" ariaLabel="Unidad de los niveles" />
        } @else { <strong>{{ nombre() }}</strong> }
      </div>
      <ol class="cpv-niveles">
        @for (x of e.niveles; track x.clave; let i = $index) {
          <li class="cpv-nivel" role="group" [attr.aria-label]="'Nivel ' + (i + 1)">
            <div class="cpv-campo">
              <label [for]="'cpv-d' + x.clave">Desde ({{ nombre() }})</label>
              <input pInputText [id]="'cpv-d' + x.clave" inputmode="numeric" autocomplete="off" [ngModel]="x.desde"
                     (ngModelChange)="cambiar(x, { desde: $event })" (blur)="tocar('d' + x.clave)"
                     [attr.aria-invalid]="maloDesde(x)" [attr.aria-describedby]="maloDesde(x) ? 'cpv-de' + x.clave : null" />
              @if (maloDesde(x)) { <small class="cpv-error" [id]="'cpv-de' + x.clave">Escribe una cantidad entera de 2 o más</small> }
            </div>
            <div class="cpv-campo">
              <span class="cpv-rotulo">Hasta ({{ nombre() }})</span>
              <span class="cpv-fijo" [id]="'cpv-h' + x.clave">{{ hasta(x) }}</span>
            </div>
            <div class="cpv-campo">
              <label [for]="'cpv-m' + x.clave">Markup (%)</label>
              <input pInputText [id]="'cpv-m' + x.clave" inputmode="decimal" autocomplete="off" [ngModel]="valor(x, 'markup')"
                     (ngModelChange)="cambiar(x, { campo: 'markup', valor: $event })" (blur)="tocar('v' + x.clave)"
                     [attr.aria-invalid]="maloValor(x, 'markup')" [attr.aria-describedby]="maloValor(x, 'markup') ? 'cpv-ve' + x.clave : null" />
              @if (maloValor(x, 'markup')) { <small class="cpv-error" [id]="'cpv-ve' + x.clave">Escribe solo el número, como 12.5</small> }
            </div>
            <div class="cpv-campo">
              <label [for]="'cpv-p' + x.clave">Precio {{ impuestos() }}</label>
              <input pInputText [id]="'cpv-p' + x.clave" inputmode="decimal" autocomplete="off" [ngModel]="valor(x, 'precio')"
                     (ngModelChange)="cambiar(x, { campo: 'precio', valor: $event })" (blur)="tocar('v' + x.clave)"
                     [attr.aria-invalid]="maloValor(x, 'precio')" [attr.aria-describedby]="maloValor(x, 'precio') ? 'cpv-ve' + x.clave : null" />
              @if (maloValor(x, 'precio')) { <small class="cpv-error" [id]="'cpv-ve' + x.clave">Escribe solo el número, como 125.50</small> }
            </div>
            <div class="cpv-pie">
              <span class="cpv-sub cpv-num">Hoy: {{ hoy(x) }}</span>
              @if (sePuedeQuitar()) {
                <button pButton type="button" class="p-button-text p-button-sm" (click)="quitar(x)" [attr.aria-label]="'Quitar nivel ' + (i + 1)"><span class="p-button-label">Quitar</span></button>
              }
            </div>
          </li>
        } @empty {
          <li class="cpv-sub">Sin precio por volumen en {{ nombre() }}.</li>
        }
      </ol>
      <div class="cpv-acciones">
        @if (e.niveles.length < maximo) {
          <button pButton type="button" class="p-button-outlined p-button-sm" (click)="agregar()">
            <i class="pi pi-plus" aria-hidden="true"></i><span class="p-button-label">Agregar nivel</span>
          </button>
        } @else { <span class="cpv-sub">Caben hasta {{ maximo }} niveles.</span> }
        @if (e.tocada) {
          <button pButton type="button" class="p-button-text p-button-sm" (click)="deshacer.emit(e.unidad)"><span class="p-button-label">Dejar como hoy</span></button>
        }
      </div>
    }
  `,
  styles: [`
    :host { display: block; margin-top: var(--sp-3); }
    .cpv-unidad { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); margin-bottom: var(--sp-2); }
    .cpv-sub { color: var(--text-muted); font-size: var(--fs-sm); }
    .cpv-num { font-variant-numeric: tabular-nums; }
    .cpv-niveles { list-style: none; margin: 0; padding: 0; container-type: inline-size; }
    .cpv-nivel { display: grid; grid-template-columns: repeat(4, minmax(0, 9rem)) minmax(12rem, 1fr); gap: var(--sp-2) var(--sp-3); padding: var(--sp-3) 0; border-bottom: 1px solid var(--border-color); }
    .cpv-campo { display: grid; gap: var(--sp-1); align-content: start; min-width: 0; }
    .cpv-campo input { width: 100%; }
    .cpv-campo label, .cpv-rotulo { font-size: var(--fs-sm); color: var(--text-muted); }
    .cpv-fijo { padding: var(--sp-2) 0; font-variant-numeric: tabular-nums; }
    .cpv-pie { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); align-self: end; }
    @container (max-width: 48rem) { .cpv-nivel { grid-template-columns: 1fr 1fr; } .cpv-pie { grid-column: 1 / -1; } }
    .cpv-error { display: block; color: var(--bad-fg); font-size: var(--fs-sm); }
    .cpv-acciones { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-2); }
  `],
})
export class ComprasVolumenEditorComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** `model` y no `input`: dos teclas seguidas, sin redibujar entre ellas, parten de lo último tecleado. */
  readonly escalas = model.required<EscalaTecleada[]>();
  /** Lo que calculó el servidor para lo que se ve. `null` = todavía no llega. */
  readonly calculadas = input<ProductPriceTierScaleDto[] | null>(null);
  readonly impuestos = input.required<string>();
  readonly deshacer = output<string>();

  readonly maximo = NIVELES_MAXIMOS;
  readonly unidad = signal('');
  private readonly tocados = signal<ReadonlySet<string>>(new Set());

  readonly escala = computed(() => this.escalas().find((e) => e.unidad === this.unidad()) ?? this.escalas()[0] ?? null);
  readonly nombre = computed(() => unidadTexto(this.escala()?.unidad));
  readonly opciones = computed<SegOption[]>(() => this.escalas().map((e) => ({ label: unidadTexto(e.unidad), value: e.unidad, count: e.niveles.length })));
  /** Quitar todos los niveles de una unidad que hoy los tiene no se propone desde aquí: siempre queda uno. */
  readonly sePuedeQuitar = computed(() => (this.escala()?.niveles.length ?? 0) > 1 || !this.escala()?.niveles.some((x) => x.hoy));

  hasta(x: NivelTecleado): string {
    if (cantidad(x.desde) == null) return '—';
    const h = hastaDe(this.escala()?.niveles ?? [], x);
    return h == null ? 'en adelante' : String(h);
  }
  valor(x: NivelTecleado, campo: 'markup' | 'precio'): string {
    return valorDelCampo(this.escala()?.unidad ?? '', x, campo, this.calculadas());
  }
  hoy(x: NivelTecleado): string {
    return x.hoy ? `${x.hoy.rango} · ${x.hoy.markup} % · $${x.hoy.precio}` : 'sin nivel';
  }

  tocar(campo: string): void {
    this.tocados.update((t) => new Set([...t, campo]));
  }
  maloDesde(x: NivelTecleado): boolean {
    return this.tocados().has('d' + x.clave) && x.desde.trim() !== '' && (cantidad(x.desde) ?? 0) < 2;
  }
  maloValor(x: NivelTecleado, campo: 'markup' | 'precio'): boolean {
    return x.campo === campo && this.tocados().has('v' + x.clave) && x.valor.trim() !== '' && normalizarDecimal(x.valor) == null;
  }

  cambiar(x: NivelTecleado, con: Partial<NivelTecleado>): void {
    this.poner((ns) => ns.map((v) => (v.clave === x.clave ? { ...v, ...con } : v)));
  }
  quitar(x: NivelTecleado): void {
    this.poner((ns) => ns.filter((v) => v.clave !== x.clave));
  }
  /** El renglón nuevo queda con el foco en «Desde». */
  agregar(): void {
    const clave = Math.max(-1, ...this.escalas().flatMap((e) => e.niveles.map((v) => v.clave))) + 1;
    this.tocados.update((t) => new Set([...t].filter((c) => c !== 'd' + clave && c !== 'v' + clave)));
    this.poner((ns) => [...ns, { clave, desde: '', campo: 'markup', valor: '', hoy: null }]);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLInputElement>(`#cpv-d${clave}`)?.focus(), { injector: this.injector });
  }

  private poner(fn: (ns: NivelTecleado[]) => NivelTecleado[]): void {
    const u = this.escala()?.unidad;
    this.escalas.update((es) => es.map((e) => {
      if (e.unidad !== u) return e;
      const niveles = fn(e.niveles);
      // Una unidad que no tenía niveles y se quedó otra vez sin ninguno no cambió nada.
      return { ...e, niveles, tocada: niveles.length > 0 };
    }));
  }
}
