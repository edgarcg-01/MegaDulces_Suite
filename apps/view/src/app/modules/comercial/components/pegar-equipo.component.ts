import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { TextareaModule } from 'primeng/textarea';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { leerListaPegada, resumenDeLaLista, type CuentaParaPegar, type RenglonPegado } from '../pages/pegar-equipo.logic';

/**
 * ⭐ `[ICR.8E.11]` «Pegar la lista del equipo», dentro de «Quién cuenta». Se pega de Excel o de WhatsApp; dice quién tiene
 * cuenta, pregunta lo parecido y nombra a quien no la tiene. No guarda nada: deja a las personas en «Contadores».
 */
@Component({
  selector: 'app-pegar-equipo',
  standalone: true,
  imports: [FormsModule, ButtonModule, TextareaModule, SucursalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details class="pe">
      <summary>Pegar la lista del equipo <span class="pe-dim">desde Excel o WhatsApp</span></summary>
      <label for="pe-texto">Un nombre completo por renglón</label>
      <textarea pTextarea id="pe-texto" rows="4" class="pe-texto" [ngModel]="texto()" (ngModelChange)="cambiar($event)"
                autocomplete="off" spellcheck="false" aria-describedby="pe-resumen"></textarea>
      <p id="pe-resumen" class="pe-resumen" role="status">{{ texto().trim() ? resumen() : '' }}</p>

      @if (porConfirmar().length) {
        <h4>Por confirmar: toca la cuenta correcta</h4>
        <ul class="pe-lista">
          @for (r of porConfirmar(); track $index) {
            <li>
              <span class="pe-nombre">{{ r.texto }}</span>
              <span class="pe-opciones" role="group" [attr.aria-label]="'Cuentas parecidas a ' + r.texto">
                @for (c of r.cuentas; track c.id) {
                  <button pButton type="button" size="small" [severity]="elegidas()[r.texto] === c.id ? 'primary' : 'secondary'" [outlined]="elegidas()[r.texto] !== c.id"
                          [attr.aria-pressed]="elegidas()[r.texto] === c.id" (click)="elegir(r, c)"><span class="p-button-label">{{ c.nombre || c.username }} · {{ c.warehouse_code ? (c.warehouse_code | sucursal) : 'oficina' }}</span></button>
                }
              </span>
            </li>
          }
        </ul>
      }
      @if (sinCuenta().length) {
        <h4>Sin cuenta en la Suite</h4>
        <ul class="pe-lista pe-lista--corta">
          @for (r of sinCuenta(); track $index) { <li class="pe-nombre">{{ r.texto }}</li> }
        </ul>
        <small>Dales de alta en Usuarios antes de empezar: sin cuenta no pueden entrar a contar.</small>
      }
      @if (enOtroFolio().length) {
        <p class="pe-aviso" role="note">Ya están en otro inventario abierto: {{ enOtroFolio().join(', ') }}.</p>
      }
      @if (listas().length) {
        <button pButton type="button" class="pe-agregar" [disabled]="!nuevas().length" (click)="agregar.emit(nuevas())">
          <span class="p-button-icon p-button-icon-left pi pi-user-plus" aria-hidden="true"></span>
          <span class="p-button-label">{{ nuevas().length ? 'Agregar ' + nuevas().length + ' a Contadores' : (listas().length === 1 ? 'Ya está en Contadores' : 'Los ' + listas().length + ' ya están en Contadores') }}</span>
        </button>
        @if (!nuevas().length) { <small>Falta guardar para que puedan entrar.</small> }
      }
    </details>
  `,
  styles: [`
    :host { display: block; }
    .pe { margin-top: var(--sp-2); }
    .pe > summary { min-height: 44px; display: list-item; align-content: center; cursor: pointer; font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
    .pe > summary:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .pe-dim { font-weight: 400; color: var(--text-muted); }
    label, h4 { display: block; margin: var(--sp-2) 0 var(--sp-1); font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
    .pe-texto { width: 100%; }
    .pe-resumen { margin: var(--sp-1) 0 0; min-height: 1.25rem; font-size: var(--fs-sm); color: var(--text-main); font-variant-numeric: tabular-nums; }
    .pe-lista { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sp-2); }
    .pe-lista--corta { gap: var(--sp-1); }
    .pe-lista li { display: grid; gap: var(--sp-1); }
    .pe-nombre { font-size: var(--fs-sm); color: var(--text-main); overflow-wrap: anywhere; }
    .pe-opciones { display: flex; flex-wrap: wrap; gap: var(--sp-1); }
    .pe-aviso { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--text-main); }
    .pe-agregar { margin-top: var(--sp-3); min-height: 44px; }
    small { display: block; margin-top: var(--sp-1); font-size: var(--fs-xs); color: var(--text-muted); }
    @media (pointer: coarse) { .pe-opciones button { min-height: 44px; } }
  `],
})
export class PegarEquipoComponent {
  readonly cuentas = input.required<readonly CuentaParaPegar[]>();
  /** Los que ya están en «Contadores». */
  readonly contadores = input<readonly string[]>([]);
  /** El folio que se arma: estar en él no es «estar en otro». */
  readonly folio = input<string | null>(null);
  readonly agregar = output<string[]>();

  readonly texto = signal('');
  /** Lo elegido en «Por confirmar»: por el nombre pegado. */
  readonly elegidas = signal<Record<string, string>>({});
  readonly lista = computed(() => leerListaPegada(this.texto(), this.cuentas()));
  readonly resumen = computed(() => resumenDeLaLista(this.lista()));
  readonly porConfirmar = computed(() => this.lista().renglones.filter((r) => r.estado === 'por_confirmar'));
  readonly sinCuenta = computed(() => this.lista().renglones.filter((r) => r.estado === 'sin_cuenta'));
  /** Las cuentas que se pueden agregar: las encontradas y las confirmadas, sin repetir. */
  readonly listas = computed(() => {
    const elegidas = this.elegidas();
    const ids = this.lista().renglones.flatMap((r) => (r.estado === 'encontrada' ? [r.cuentas[0].id] : r.estado === 'por_confirmar' && elegidas[r.texto] ? [elegidas[r.texto]] : []));
    return [...new Set(ids)];
  });
  readonly nuevas = computed(() => { const ya = new Set(this.contadores()); return this.listas().filter((id) => !ya.has(id)); });
  readonly enOtroFolio = computed(() => {
    const ids = new Set(this.listas());
    return this.cuentas().filter((c) => ids.has(c.id) && !!c.folio_vivo && c.folio_vivo !== this.folio()).map((c) => `${c.nombre || c.username} (${c.folio_vivo})`);
  });

  cambiar(t: string): void { this.texto.set(t ?? ''); this.elegidas.set({}); }
  /** Tocar la misma cuenta otra vez la suelta. */
  elegir(r: RenglonPegado, c: CuentaParaPegar): void {
    this.elegidas.update((e) => { const { [r.texto]: antes, ...resto } = e; return antes === c.id ? resto : { ...resto, [r.texto]: c.id }; });
  }
}
