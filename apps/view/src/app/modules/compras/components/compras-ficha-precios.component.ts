import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, inject, input, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import type { ProductPriceSheetDto } from '@megadulces/contracts';
import { normalizarDecimal, pesos } from '../cambios-precio';
import { NIVELES_MAXIMOS, cantidad } from '../precio-por-volumen';
import { bloquesDeLaCaptura, tambienCambia, type BloqueDeFicha, type CampoDePrecio, type NivelDeFicha, type RenglonDeFicha, type UnidadDeFicha } from '../ficha-unica-precios';

/**
 * `[CPK.1.8.5]` La tabla de la ficha única: cada unidad con su precio normal y sus niveles por volumen juntos, hoy contra
 * nuevo. La misma para quien propone (con campos) y para quien aprueba (`bloques`, sólo lectura).
 *
 * Mientras se escribe en un campo se ve lo tecleado; al salir, lo que queda con el redondeo, y una línea dice qué se tecleó.
 */
@Component({
  selector: 'app-compras-ficha-precios',
  standalone: true,
  imports: [FormsModule, ButtonModule, InputTextModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dt-scope">
      <table class="surf-table surf-table--plain cfu" [class.dt-stack]="editable()" [class.cfu-lee]="!editable()" [attr.aria-label]="editable() ? 'Markup y precios por unidad' : 'Precios de hoy y nuevos por unidad'">
        <thead>
          <tr>
            <th scope="col">Cuántas lleva</th>
            <th scope="col" class="comm-num">Hoy {{ impuestos() }}</th>
            @if (editable()) { <th scope="col" class="comm-num">Markup (%)</th> }
            <th scope="col" class="comm-num" title="Precio de venta, con los impuestos que ya trae la ficha">Precio nuevo {{ impuestos() }}</th>
            <th scope="col">Cómo salió</th>
          </tr>
        </thead>
        @for (b of filas(); track b.unidad) {
          <tbody role="rowgroup" [attr.aria-label]="b.titulo">
            <tr class="cfu-unidad">
              <th scope="rowgroup" [attr.colspan]="editable() ? 5 : 4">{{ b.titulo }}@if (b.costo) { <span class="cfu-sub"> · costo {{ pesos(b.costo) }} sin impuestos</span> }</th>
            </tr>
            @for (r of b.renglones; track r.clave) {
              <tr [class.cfu-quieto]="r.marca === 'igual'">
                <td role="cell" data-label="Cuántas lleva">
                  @if (r.nivel; as x) {
                    <span class="cfu-rango">De
                      <input pInputText class="cfu-desde" [id]="'cfu-d' + x.clave" inputmode="numeric" autocomplete="off" [ngModel]="x.desde"
                             (ngModelChange)="cambiar(b, x, { desde: $event })" (blur)="tocar('d' + x.clave)"
                             [attr.aria-label]="'Desde cuántas, ' + b.titulo" [attr.aria-invalid]="maloDesde(x)" [attr.aria-describedby]="maloDesde(x) ? 'cfu-de' + x.clave : null" />
                      {{ r.hasta }}</span>
                    @if (maloDesde(x)) { <small class="cfu-error" [id]="'cfu-de' + x.clave">Escribe una cantidad entera de 2 o más</small> }
                  } @else { <span class="cfu-rotulo">{{ r.rotulo }}</span> }
                </td>
                <td role="cell" [attr.data-label]="'Hoy ' + impuestos()" class="comm-num">
                  <span class="cfu-apilado"><span>{{ r.hoyPrecio }}</span>@if (r.hoyMarkup) { <span class="cfu-sub">{{ r.hoyMarkup }}</span> }</span>
                </td>
                @for (campo of campos(); track campo) {
                  <td role="cell" [attr.data-label]="campo === 'markup' ? 'Markup' : 'Precio nuevo ' + impuestos()" class="comm-num">
                    <span class="cfu-apilado">
                    @if (editable()) {
                      <input pInputText class="cfu-campo" [id]="idDe(b, r, campo)" inputmode="decimal" autocomplete="off" [ngModel]="valor(b, r, campo)"
                             (ngModelChange)="teclear(b, r, campo, $event)" (focus)="enfocado.set(idDe(b, r, campo))" (blur)="salir(b, r, campo)"
                             [attr.aria-label]="(campo === 'markup' ? 'Markup en porcentaje, ' : 'Precio, ') + b.titulo + ', ' + r.rotulo"
                             [attr.aria-invalid]="malo(b, r, campo) || (campo === 'precio' && !!r.freno)" [attr.aria-describedby]="malo(b, r, campo) ? idDe(b, r, campo) + '-e' : r.freno ? idDe(b, r, 'precio') + '-f' : null" />
                      @if (malo(b, r, campo)) { <small class="cfu-error" [id]="idDe(b, r, campo) + '-e'">Escribe solo el número, como {{ campo === 'markup' ? '12.5' : '125.50' }}</small> }
                    } @else { <span [class.cfu-nuevo]="r.marca !== 'igual'">{{ r.precio }}</span><span class="cfu-sub">{{ r.markup }}</span> }
                    @if (campo === 'precio' && r.porPieza) { <small class="cfu-sub cfu-pieza">{{ r.porPieza }}</small> }
                    </span>
                  </td>
                }
                <td role="cell" data-label="Cómo salió" class="cfu-salio">
                  <span class="cfu-marca">
                    <span [class.cfu-mano]="r.marca === 'a_mano'">{{ marca(r) }}</span>
                    @if (editable() && sePuedeVolver(b, r)) {
                      <button pButton type="button" class="p-button-text p-button-sm" (click)="volver(b, r)" [attr.aria-label]="'Volver a lo de antes en ' + b.titulo + ', ' + r.rotulo"><span class="p-button-label">Volver</span></button>
                    }
                    @if (editable() && r.nivel && sePuedeQuitar(b)) {
                      <button pButton type="button" class="p-button-text p-button-sm" (click)="quitar(b, r.nivel)" [attr.aria-label]="'Quitar nivel ' + r.rotulo + ', ' + b.titulo"><span class="p-button-label">Quitar</span></button>
                    }
                  </span>
                  @if (r.freno; as f) {
                    <small class="cfu-error" [id]="idDe(b, r, 'precio') + '-f'"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> {{ f.texto }}</small>
                    @if (f.poner; as v) {
                      <button pButton type="button" class="p-button-outlined p-button-sm cfu-poner" (click)="ponerPrecio(b, r, v)" [attr.aria-label]="'Poner ' + pesos(v) + ' en ' + b.titulo + ', ' + r.rotulo"><span class="p-button-label">Poner {{ pesos(v) }}</span></button>
                    }
                  }
                  @if (r.nota) { <small class="cfu-sub cfu-nota">{{ r.nota }}</small> }
                </td>
              </tr>
            }
            @if (b.lineaDelMarkup || b.seQuitan || editable()) {
              <tr class="cfu-pie">
                <td [attr.colspan]="editable() ? 5 : 4">
                  @if (b.lineaDelMarkup) { <p class="cfu-linea">{{ b.lineaDelMarkup }}</p> }
                  @if (b.seQuitan) { <p class="cfu-linea">{{ b.seQuitan === 1 ? 'Se quita 1 nivel de hoy.' : 'Se quitan ' + b.seQuitan + ' niveles de hoy.' }}</p> }
                  @if (editable()) {
                    <span class="cfu-acciones">
                      @if (b.renglones.length <= maximo) {
                        <button pButton type="button" class="p-button-text p-button-sm" (click)="agregar(b)" [attr.aria-label]="'Agregar nivel, ' + b.titulo">
                          <i class="pi pi-plus" aria-hidden="true"></i><span class="p-button-label">Agregar nivel</span>
                        </button>
                      }
                      @if (b.tocada) {
                        <button pButton type="button" class="p-button-text p-button-sm" (click)="dejarComoHoy(b)" [attr.aria-label]="'Dejar como hoy, ' + b.titulo"><span class="p-button-label">Dejar como hoy</span></button>
                      }
                    </span>
                  }
                </td>
              </tr>
            }
          </tbody>
        }
        @if (dePaso().length) {
          <tbody role="rowgroup" aria-label="También cambia" id="cfu-de-paso">
            <tr class="cfu-unidad"><th scope="rowgroup" [attr.colspan]="editable() ? 5 : 4">También cambia <span class="cfu-sub"> · Kepler lo recalcula al guardar la ficha</span></th></tr>
            @for (d of dePaso(); track d.clave) {
              <tr>
                <td role="cell" data-label="Cuántas lleva">{{ d.que }}</td>
                <td role="cell" [attr.data-label]="'Hoy ' + impuestos()" class="comm-num">{{ d.antes }}</td>
                @if (editable()) { <td role="cell" data-label="Markup" class="comm-num cfu-sub">sin cambio</td> }
                <td role="cell" [attr.data-label]="'Precio nuevo ' + impuestos()" class="comm-num cfu-nuevo">{{ d.despues }}</td>
                <td role="cell" data-label="Cómo salió" class="cfu-sub">De paso</td>
              </tr>
            }
          </tbody>
        }
      </table>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .cfu { width: 100%; max-width: 64rem; }
    .cfu th { white-space: normal; }
    .cfu td { vertical-align: top; }
    .cfu-unidad th { text-align: left; font-weight: 600; padding-top: var(--sp-4); }
    .cfu-sub { color: var(--text-muted); font-size: var(--fs-sm); font-weight: 400; }
    .cfu-quieto .cfu-rotulo { color: var(--text-muted); }
    .cfu-apilado { display: inline-flex; flex-direction: column; align-items: flex-end; }
    .cfu-rango { display: inline-flex; align-items: center; gap: var(--sp-2); white-space: nowrap; }
    .cfu-desde { width: 4.5rem; text-align: right; }
    .cfu-campo { width: 7rem; text-align: right; font-variant-numeric: tabular-nums; }
    .cfu-nuevo { font-weight: 600; }
    .cfu-marca { display: inline-flex; align-items: center; flex-wrap: wrap; gap: var(--sp-1); min-height: 2rem; }
    .cfu-mano { font-weight: 600; }
    .cfu-nota, .cfu-pieza, .cfu-error { display: block; }
    .cfu-pieza { white-space: nowrap; }
    .cfu-lee td, .cfu-lee th { padding-inline: var(--sp-2); }
    .cfu-error { color: var(--bad-fg); font-size: var(--fs-sm); }
    .cfu-poner { margin-top: var(--sp-1); }
    .cfu-campo[aria-invalid='true'] { border-color: var(--bad-fg); }
    .cfu-linea { margin: 0 0 var(--sp-1); font-size: var(--fs-sm); }
    .cfu-acciones { display: inline-flex; flex-wrap: wrap; gap: var(--sp-2); }
    @media (pointer: coarse) { .cfu-poner { min-height: 44px; } }
    @container densetable (max-width: 34rem) {
      /* Apilada, una celda con dos líneas crece: con la altura fija del renglón se encima con la de abajo. */
      .cfu.dt-stack td { height: auto; min-height: var(--row-h-md); padding-block: var(--sp-1); }
      .cfu-unidad th { display: block; }
      .cfu-desde, .cfu-campo { width: 7rem; }
      .cfu-pie td::before { content: none; }
      /* La explicación y su botón, cada uno en su línea: junto a la marca se aprietan. */
      .cfu.dt-stack td.cfu-salio { flex-wrap: wrap; }
      .cfu-salio > .cfu-nota, .cfu-salio > .cfu-error { flex: 1 0 100%; }
      .cfu-salio > .cfu-poner { margin-left: auto; }
    }
  `],
})
export class ComprasFichaPreciosComponent {
  private readonly injector = inject(Injector);

  /** Quien aprueba: la tabla ya resuelta. Sin ella, es la captura. */
  readonly bloques = input<BloqueDeFicha[] | null>(null);
  /** `model` y no `input`: dos teclas seguidas, sin redibujar entre ellas, parten de lo último tecleado. */
  readonly unidades = model<UnidadDeFicha[]>([]);
  readonly deHoy = input<UnidadDeFicha[]>([]);
  /** Lo que calculó el servidor para lo que se ve. `null` = todavía no llega. */
  readonly sheet = input<ProductPriceSheetDto | null>(null);
  readonly calculando = input(false);
  /** Con qué impuestos guarda la ficha sus precios (`impuestosDelPrecio`): cambia por producto. */
  readonly impuestos = input.required<string>();

  readonly maximo = NIVELES_MAXIMOS;
  readonly pesos = pesos;
  readonly enfocado = signal<string | null>(null);
  private readonly tocados = signal<ReadonlySet<string>>(new Set());

  readonly editable = computed(() => this.bloques() == null);
  /** Quien aprueba lee el markup debajo de su precio, hoy junto a nuevo: así cabe sin apilarse en el panel y en el celular. */
  readonly campos = computed<CampoDePrecio[]>(() => (this.editable() ? ['markup', 'precio'] : ['precio']));
  readonly filas = computed<BloqueDeFicha[]>(() => this.bloques() ?? bloquesDeLaCaptura(this.unidades(), this.deHoy(), this.sheet()));
  readonly dePaso = computed(() => tambienCambia(this.sheet()));

  idDe(b: BloqueDeFicha, r: RenglonDeFicha, campo: CampoDePrecio): string {
    return `cfu-${campo[0]}-${b.unidad}-${r.clave}`;
  }
  private tecleado(b: BloqueDeFicha, r: RenglonDeFicha) {
    const u = this.unidades().find((x) => x.unidad === b.unidad);
    return r.nivel ? u?.niveles.find((x) => x.clave === r.nivel?.clave)?.tecleado ?? null : u?.normal ?? null;
  }
  valor(b: BloqueDeFicha, r: RenglonDeFicha, campo: CampoDePrecio): string {
    const t = this.tecleado(b, r);
    return this.enfocado() === this.idDe(b, r, campo) && t?.campo === campo ? t.valor : campo === 'markup' ? r.markup : r.precio;
  }
  marca(r: RenglonDeFicha): string {
    if (r.marca === 'sugerido') return 'Sugerido';
    if (r.marca === 'a_mano') return 'A mano';
    if (r.marca === 'igual') return 'Como hoy';
    if (r.marca === 'falta') return 'Falta completar';
    return this.calculando() ? 'Calculando…' : 'Sin calcular';
  }

  tocar(campo: string): void {
    this.tocados.update((t) => new Set([...t, campo]));
  }
  salir(b: BloqueDeFicha, r: RenglonDeFicha, campo: CampoDePrecio): void {
    this.enfocado.set(null);
    this.tocar(this.idDe(b, r, campo));
  }
  maloDesde(x: NivelDeFicha): boolean {
    return this.tocados().has('d' + x.clave) && (cantidad(x.desde) ?? 0) < 2;
  }
  malo(b: BloqueDeFicha, r: RenglonDeFicha, campo: CampoDePrecio): boolean {
    const t = this.tecleado(b, r);
    return t?.campo === campo && t.valor.trim() !== '' && normalizarDecimal(t.valor) == null && this.tocados().has(this.idDe(b, r, campo));
  }

  private unidad(b: BloqueDeFicha, fn: (u: UnidadDeFicha) => UnidadDeFicha): void {
    this.unidades.update((us) => us.map((u) => (u.unidad === b.unidad ? fn(u) : u)));
  }
  /** Vaciar un campo es «lo que sugiera la Suite» (o lo de hoy, si nada más cambió). */
  teclear(b: BloqueDeFicha, r: RenglonDeFicha, campo: CampoDePrecio, v: string): void {
    const tecleado = (v ?? '').trim() === '' ? null : { campo, valor: v };
    if (r.nivel) this.cambiar(b, r.nivel, { tecleado });
    else this.unidad(b, (u) => ({ ...u, normal: tecleado, redondear: false }));
  }
  cambiar(b: BloqueDeFicha, x: NivelDeFicha, con: Partial<NivelDeFicha>): void {
    this.unidad(b, (u) => ({ ...u, niveles: u.niveles.map((v) => (v.clave === x.clave ? { ...v, ...con } : v)) }));
  }
  /** `[CPK.1.9.4]` El precio que arregla un freno: queda a mano, como si se tecleara. */
  ponerPrecio(b: BloqueDeFicha, r: RenglonDeFicha, v: string): void {
    this.teclear(b, r, 'precio', v);
    this.enfocar(this.idDe(b, r, 'precio'));
  }
  sePuedeVolver(b: BloqueDeFicha, r: RenglonDeFicha): boolean {
    return !!this.tecleado(b, r) && (!r.nivel || !!r.nivel.hoy);
  }
  volver(b: BloqueDeFicha, r: RenglonDeFicha): void {
    if (r.nivel) this.cambiar(b, r.nivel, { tecleado: null });
    else this.unidad(b, (u) => ({ ...u, normal: null }));
    this.enfocar(this.idDe(b, r, 'markup'));
  }
  /** Dejar sin ningún nivel una unidad que hoy los tiene no se propone desde aquí: siempre queda uno. */
  sePuedeQuitar(b: BloqueDeFicha): boolean {
    const suyos = this.unidades().find((u) => u.unidad === b.unidad)?.niveles ?? [];
    return suyos.length > 1 || !this.deHoy().find((u) => u.unidad === b.unidad)?.niveles.length;
  }
  quitar(b: BloqueDeFicha, x: NivelDeFicha): void {
    this.unidad(b, (u) => ({ ...u, niveles: u.niveles.filter((v) => v.clave !== x.clave) }));
    this.enfocar(`cfu-m-${b.unidad}-normal`);
  }
  /** El renglón nuevo queda con el foco en su cantidad. */
  agregar(b: BloqueDeFicha): void {
    const clave = Math.max(-1, ...[...this.unidades(), ...this.deHoy()].flatMap((u) => u.niveles.map((v) => v.clave))) + 1;
    this.tocados.update((t) => new Set([...t].filter((c) => c !== 'd' + clave && !c.endsWith(`-n${clave}`))));
    this.unidad(b, (u) => ({ ...u, niveles: [...u.niveles, { clave, desde: '', tecleado: null, hoy: null }] }));
    this.enfocar(`cfu-d${clave}`);
  }
  dejarComoHoy(b: BloqueDeFicha): void {
    const hoy = this.deHoy().find((u) => u.unidad === b.unidad);
    if (hoy) this.unidad(b, () => hoy);
    this.enfocar(`cfu-m-${b.unidad}-normal`);
  }

  /** El botón que se oprime desaparece: el foco no se pierde. */
  private enfocar(id: string): void {
    afterNextRender(() => document.getElementById(id)?.focus(), { injector: this.injector });
  }
}
