import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { FIXTURE_KINDS, type AltaDePiezaResult, type FixtureKind, type LocationZone, type SimularAltaResult, type WarehouseFixture } from '@megadulces/contracts';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';
import { motivoHttp } from '../shared/http-motivo';
import { DevolverFocoDirective } from '../../../shared/directives/devolver-foco.directive';
import { cuerpoDelAlta, letrasSueltas, loQueVaAPasar, motivoDeLaLetra, motivoDeNiveles, motivoDeRacks, motivoDelBorrador, propuesta, type BorradorMueble } from './agregar-mueble.logica';

/**
 * `[UB.PL.20]` R6b — **Agregar un mueble** desde «Acomodar el croquis»: una cabecera entre dos pasillos,
 * una isla, una caja. Antes había que capturar los códigos en otra pantalla, recogerlos y cambiarle el
 * tipo al mueble que salía (tres pantallas).
 *
 * - Lo que el sistema ya sabe se propone hecho: la primera letra libre, los racks y niveles que más se
 *   repiten en la zona, el nombre de la caja que sigue (`agregar-mueble.logica`).
 * - Antes de guardar dice qué va a pasar con los códigos, con la cuenta del servidor (`fixtures/simular`).
 * - ⛔ El segundo clic no duplica: la llave se genera al abrir la ventana y el servidor la reconoce; el
 *   botón además se apaga en el primer clic.
 * - La ventana se abre y se cierra con teclado. Al abrir, el foco va a la letra (o al nombre) con el texto
 *   escogido; al cerrar sin agregar, vuelve a su botón (`appDevolverFoco` no alcanza: el botón vive
 *   dentro de otra ventana). Después de agregar, el foco lo toma el editor, en la cara nueva.
 * - El mueble nace FUERA del plano: lo pone en su lugar quien lo agrega, arrastrándolo desde la bandeja.
 */
@Component({
  selector: 'app-agregar-mueble',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, DialogModule, InputTextModule, SelectModule, DevolverFocoDirective],
  template: `
    <button #abrirBtn pButton type="button" class="p-button-sm p-button-text am-abrir" [disabled]="deshabilitado()" (click)="abrir()">
      <i class="pi pi-plus" aria-hidden="true"></i><span class="p-button-label">Agregar mueble</span>
    </button>

    <p-dialog appDevolverFoco closeAriaLabel="Cerrar" header="Agregar mueble" [visible]="abierta()" (visibleChange)="cerrar($event)" (onShow)="alMostrar()" (onHide)="alOcultar()"
      [modal]="true" [draggable]="false" [resizable]="false" [closable]="!guardando()" [closeOnEscape]="!guardando()" appendTo="body"
      [style]="{ width: '28rem' }">
      <form class="am" (ngSubmit)="guardar()" autocomplete="off">
        <div class="am-campo">
          <label for="am-tipo">Qué es</label>
          <p-select inputId="am-tipo" [options]="tipos" optionLabel="label" optionValue="value" [ngModel]="b().tipo" (ngModelChange)="cambiarTipo($event)"
            name="tipo" appendTo="body" [disabled]="guardando()" />
          <p class="am-ayuda">{{ ayuda() }}</p>
        </div>

        @if (conCodigos()) {
          <div class="am-fila">
            <div class="am-campo am-letra">
              <label for="am-letra">Letra</label>
              <input pInputText id="am-letra" name="letra" class="am-num" maxlength="1" autocapitalize="characters" spellcheck="false"
                [ngModel]="b().pasillo ?? ''" (ngModelChange)="poner({ pasillo: $any($event).toUpperCase() })" [disabled]="guardando()"
                [attr.aria-invalid]="!!motivoLetra()" [attr.aria-describedby]="motivoLetra() ? 'am-letra-mal' : null" />
            </div>
            <div class="am-campo">
              <label for="am-racks">Racks</label>
              <input pInputText id="am-racks" name="racks" type="number" inputmode="numeric" class="am-num" min="1" [attr.max]="forma().racksMax"
                [ngModel]="b().racks" (ngModelChange)="poner({ racks: numero($event) })" [disabled]="guardando()"
                [attr.aria-invalid]="!!racksMal()" [attr.aria-describedby]="racksMal() ? 'am-linea' : null" />
              <span class="am-tope">de 1 a {{ forma().racksMax }}</span>
            </div>
            <div class="am-campo">
              <label for="am-niveles">Niveles</label>
              <input pInputText id="am-niveles" name="niveles" type="number" inputmode="numeric" class="am-num" min="1" [attr.max]="forma().nivelesMax"
                [ngModel]="b().niveles" (ngModelChange)="poner({ niveles: numero($event) })" [disabled]="guardando()"
                [attr.aria-invalid]="!!nivelesMal()" [attr.aria-describedby]="nivelesMal() ? 'am-linea' : null" />
              <span class="am-tope">de 1 a {{ forma().nivelesMax }}</span>
            </div>
          </div>
          @if (motivoLetra(); as m) { <p id="am-letra-mal" class="am-mal" role="alert">{{ m }}</p> }
          @if (sueltas().length) {
            <p class="am-ayuda">Hay ubicaciones sin mueble con la letra
              @for (l of sueltas(); track l; let ult = $last) {<button type="button" class="am-suelta" [disabled]="guardando()" (click)="poner({ pasillo: l })" [attr.aria-label]="'Usar la letra ' + l">{{ l }}</button>@if (!ult) {, }}.
              Si la eliges, se suman a este mueble.</p>
          }
        } @else {
          <div class="am-campo">
            <label for="am-nombre">Nombre</label>
            <input pInputText id="am-nombre" name="nombre" [ngModel]="b().label ?? ''" (ngModelChange)="poner({ label: $event })" [disabled]="guardando()"
              [attr.aria-invalid]="!!motivo()" [attr.aria-describedby]="motivo() ? 'am-linea' : null" />
          </div>
        }

        <p id="am-linea" class="am-pasa" role="status" aria-live="polite" [attr.aria-busy]="contando()" [class.am-mal]="lineaMala()">{{ linea() }}
          @if (simErr()) { <button pButton type="button" class="p-button-sm p-button-text" (click)="otraVez()"><span class="p-button-label">Reintentar</span></button> }
        </p>
        @if (error(); as e) { <p class="am-mal" role="alert">{{ e }}</p> }

        <div class="am-pie">
          <button pButton type="button" class="p-button-sm p-button-text" [disabled]="guardando()" (click)="cerrar(false)"><span class="p-button-label">Cancelar</span></button>
          <button pButton type="submit" class="p-button-sm" [disabled]="!sePuede() || guardando()" [loading]="guardando()"><span class="p-button-label">Agregar mueble</span></button>
        </div>
      </form>
    </p-dialog>
  `,
  styles: [`
    :host { display:inline-block; }
    .am-abrir .pi { margin-right:var(--sp-1); }
    .am { display:flex; flex-direction:column; gap:var(--sp-3); }
    .am-campo { display:flex; flex-direction:column; gap:var(--sp-1); min-width:0; }
    .am-campo label { font-size:var(--fs-sm); color:var(--text-main); }
    .am-fila { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:var(--sp-3); }
    .am-num { width:100%; font-variant-numeric:tabular-nums; }
    .am-letra .am-num { text-transform:uppercase; }
    .am-ayuda, .am-tope { margin:0; font-size:var(--fs-xs); color:var(--text-muted); }
    .am-pasa { margin:0; font-size:var(--fs-sm); color:var(--text-main); min-height:1.5em; }
    .am-mal { margin:0; font-size:var(--fs-sm); color:var(--bad-fg); }
    .am-suelta { font:inherit; font-weight:600; color:var(--text-main); background:none; border:0; padding:0 var(--sp-1); text-decoration:underline; cursor:pointer; }
    .am-suelta:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    @media (pointer: coarse) { .am-suelta { min-width:44px; min-height:44px; } }
    .am-pie { display:flex; justify-content:flex-end; gap:var(--sp-2); padding-bottom:env(safe-area-inset-bottom); }
    @media (pointer: coarse) { .am-pie .p-button { min-height:44px; } }
  `],
})
export class AgregarMuebleComponent {
  private readonly api = inject(AlmacenUbicacionesCatalogoService);
  private readonly destroyRef = inject(DestroyRef);

  readonly warehouseId = input.required<string>();
  readonly zona = input.required<LocationZone>();
  readonly piezas = input.required<readonly WarehouseFixture[]>();
  /** Letras con ubicaciones sin mueble (`sin_pieza_letras` del croquis): se ofrecen, no se proponen. */
  readonly letrasSinMueble = input<readonly string[]>([]);
  /** Mientras el editor guarda otra cosa, no se abre. */
  readonly deshabilitado = input(false);
  /** El mueble nació: quien lo monta recarga el croquis y lo deja listo en la bandeja. */
  readonly agregado = output<AltaDePiezaResult>();

  readonly tipos = (Object.keys(FIXTURE_KINDS) as FixtureKind[]).map((k) => ({ value: k, label: FIXTURE_KINDS[k].label }));

  readonly abierta = signal(false);
  readonly guardando = signal(false);
  readonly error = signal<string | null>(null);
  readonly b = signal<BorradorMueble>({ tipo: 'cabecera', pasillo: null, racks: 1, niveles: 1, label: null });
  readonly sim = signal<SimularAltaResult | null>(null);
  readonly simErr = signal<string | null>(null);
  /** La llave del alta: nace al abrir la ventana y se repite si la misma petición sale dos veces. */
  private llave = '';
  private folioSim = 0;
  /** Sube para volver a contar con el mismo borrador: tras un rechazo al guardar, o con «Reintentar». */
  readonly intento = signal(0);
  /** Se agregó: el foco lo toma el editor, no el botón. */
  private recienAgregado = false;
  private readonly abrirBtn = viewChild<ElementRef<HTMLButtonElement>>('abrirBtn');
  private reloj: ReturnType<typeof setTimeout> | null = null;

  readonly forma = computed(() => FIXTURE_KINDS[this.b().tipo]);
  readonly conCodigos = computed(() => this.forma().generaCodigos);
  readonly ayuda = computed(() => this.forma().ayuda);
  readonly motivoLetra = computed(() => (this.conCodigos() ? motivoDeLaLetra(this.b().pasillo, this.piezas(), this.zona()) : null));
  readonly racksMal = computed(() => motivoDeRacks(this.b()));
  readonly nivelesMal = computed(() => motivoDeNiveles(this.b()));
  readonly sueltas = computed(() => (this.conCodigos() ? letrasSueltas(this.piezas(), this.zona(), this.letrasSinMueble()) : []));
  readonly contando = computed(() => this.abierta() && this.conCodigos() && this.motivo() === null && !this.sim() && !this.simErr());
  readonly motivo = computed(() => motivoDelBorrador(this.b(), this.piezas(), this.zona()));
  readonly sePuede = computed(() => this.motivo() === null && (!this.conCodigos() || this.sim()?.ok === true));
  readonly linea = computed(() => {
    const m = this.motivo();
    if (m && m !== this.motivoLetra()) return m;
    if (m) return '';
    return this.simErr() ?? loQueVaAPasar(this.b().tipo, this.sim(), this.b().pasillo);
  });
  readonly lineaMala = computed(() => {
    const m = this.motivo();
    return (!!m && m !== this.motivoLetra()) || !!this.simErr() || this.sim()?.ok === false;
  });

  constructor() {
    // Cada cambio del borrador vuelve a contar con el servidor, un momento después de la última tecla.
    // La respuesta vieja se tira: una cuenta que llega tarde no puede pisar a la nueva.
    effect(() => {
      const b = this.b();
      const abierta = this.abierta();
      const valido = this.motivo() === null;
      const w = this.warehouseId();
      const z = this.zona();
      this.intento();
      const folio = ++this.folioSim;
      this.sim.set(null);
      this.simErr.set(null);
      if (this.reloj) clearTimeout(this.reloj);
      if (!abierta || !valido || !FIXTURE_KINDS[b.tipo].generaCodigos) return;
      this.reloj = setTimeout(() => {
        this.api.simularPieza(cuerpoDelAlta(b, w, z, this.llave)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
          next: (r) => { if (folio === this.folioSim) this.sim.set(r); },
          error: (e: HttpErrorResponse) => { if (folio === this.folioSim) this.simErr.set(motivoHttp(e, 'contar las ubicaciones')); },
        });
      }, 250);
    });
    this.destroyRef.onDestroy(() => { if (this.reloj) clearTimeout(this.reloj); });
  }

  abrir(): void {
    this.llave = crypto.randomUUID();
    this.recienAgregado = false;
    this.error.set(null);
    this.b.set(propuesta(this.b().tipo, this.piezas(), this.zona(), this.letrasSinMueble()));
    this.abierta.set(true);
  }

  /** Lo que diga la ventana se refleja siempre: una ventana escondida que se cree abierta ya no abre. */
  cerrar(visible: boolean): void {
    this.abierta.set(visible);
  }

  /** Al abrir, el foco en lo primero que se escribe, con el texto escogido para reemplazarlo de un golpe. */
  alMostrar(): void {
    const el = document.getElementById(this.conCodigos() ? 'am-letra' : 'am-nombre') as HTMLInputElement | null;
    el?.focus();
    el?.select();
  }

  alOcultar(): void {
    if (this.recienAgregado) return;
    queueMicrotask(() => this.abrirBtn()?.nativeElement.focus());
  }

  otraVez(): void {
    this.intento.update((n) => n + 1);
  }

  /** Cambiar de tipo propone lo de ese tipo, pero no tira la letra que ya se había escrito. */
  cambiarTipo(tipo: FixtureKind): void {
    this.error.set(null);
    const antes = this.b().pasillo;
    const nuevo = propuesta(tipo, this.piezas(), this.zona(), this.letrasSinMueble());
    this.b.set(FIXTURE_KINDS[tipo].generaCodigos && antes ? { ...nuevo, pasillo: antes } : nuevo);
  }

  poner(cambio: Partial<BorradorMueble>): void {
    this.error.set(null);
    this.b.update((b) => ({ ...b, ...cambio }));
  }

  numero(v: unknown): number | null {
    const n = Number(v);
    return v === '' || v == null || !Number.isFinite(n) ? null : n;
  }

  guardar(): void {
    if (this.guardando() || !this.sePuede()) return;
    this.guardando.set(true);
    this.error.set(null);
    this.api.crearPieza(cuerpoDelAlta(this.b(), this.warehouseId(), this.zona(), this.llave)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.guardando.set(false);
        this.recienAgregado = true;
        this.abierta.set(false);
        this.agregado.emit(r);
      },
      // El rechazo se ve en la ventana (aunque la hayan cerrado con Esc a la mitad), y la cuenta vieja
      // se tira y se vuelve a pedir: lo que dijo antes del rechazo ya puede no ser cierto.
      error: (e: HttpErrorResponse) => {
        this.guardando.set(false);
        this.error.set(motivoHttp(e, 'agregar el mueble'));
        this.abierta.set(true);
        this.otraVez();
      },
    });
  }
}
