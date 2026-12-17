import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DatePickerModule } from 'primeng/datepicker';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { catchError, distinctUntilChanged, map, of, startWith, switchMap, timer } from 'rxjs';
import { MAX_POR_BUSQUEDA, MOTIVOS_NO_ES_VENTA, compareWarehouseCodes } from '@megadulces/contracts';
import type { ClienteDeKepler, ColaDeDeposito, DepositoDelBancoDto, DepositoPorIdentificarDto, DestinoDelDeposito, RespuestaDePersona } from '@megadulces/contracts';

import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { money } from '../../../shared/util';
import { DepositosPorIdentificarApi } from '../depositos-por-identificar.service';
import {
  LISTA, LISTA_DE, RESPUESTA_DE, aFecha, completarReparto, conComas, cuentaDe, deFecha, diaChip, diaCorto, diasDeVenta, faltaPorRepartir, leerImporte, masDias, plural, porQue, sumar,
  type RenglonDeDia, type TipoDeRespuesta,
} from '../pages/depositos/depositos.ui';

const TIPOS: readonly { label: string; value: TipoDeRespuesta }[] = [
  { label: 'Una sucursal', value: 'tienda' }, { label: 'Un cliente', value: 'cliente' }, { label: 'No es venta', value: 'no_es_venta' },
];
const MOTIVOS = Object.entries(MOTIVOS_NO_ES_VENTA).map(([codigo, nombre]) => ({ codigo, nombre }));
const RENGLON: RenglonDeDia = { dia: null, importe: '', tocado: false };
const claveDe = (c: Pick<ClienteDeKepler, 'sucursal' | 'cliente'>): string => `${c.sucursal}|${c.cliente}`;
let instancias = 0;

type Busqueda = { estado: 'nada' | 'buscando' } | { estado: 'lista'; clientes: ClienteDeKepler[] } | { estado: 'error'; texto: string };
/** Lo que se elige vale para los depósitos marcados: agregar o quitar uno lo conserva; marcar otros empieza de nuevo. */
const siguenLosMismos = (antes: string, ahora: string): boolean => { const a = new Set(antes.split(',')); return ahora.split(',').some((id) => id && a.has(id)); };

/**
 * `[CSU.51]` R1 — **¿De quién es?**: lo que una persona contesta de uno o varios depósitos del banco. Lo usan «Depósitos por
 * identificar» (varios a la vez) y «Corregir» en «Depósitos identificados» (uno). No guarda: dice qué se contestó.
 *
 * La sucursal se conserva de un clic al siguiente, y el día mientras los depósitos sean de la misma fecha: la gestora captura
 * las fichas de una tienda juntas. El cliente y «qué es» no se conservan, porque el siguiente depósito es de otro.
 */
@Component({
  selector: 'app-de-quien-es-deposito',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, DatePickerModule, InputTextModule, SelectModule, SegmentedComponent, SucursalPipe],
  template: `
    @if (!depositos().length) {
      <p class="dq-vacio">Marca uno o varios depósitos de la lista para decir de quién son.</p>
    } @else {
      <form class="dq" ngNoForm (submit)="$event.preventDefault(); enviar()">
        <div>
          <p class="dq-suma">{{ money(total()) }}</p>
          <p class="dq-de">{{ cuales() }}</p>
          @if (uno(); as u) { @if (u.dice) { <p class="dq-texto">{{ u.texto }}</p> } }
        </div>

        @if (tipos().length > 1) {
          <div class="dq-campo"><span class="dq-lbl">De quién es</span>
            <app-segmented class="seg--lleno" [options]="tipos()" [value]="tipo()" (valueChange)="tipo.set($any($event)); tocado.set(true)" ariaLabel="De quién es" /></div>
        }

        @if (!puede()) {
          <div class="dq-campo"><label class="dq-lbl" [attr.for]="id + '-nota'">Nota, si sabes algo</label>
            <input pInputText type="text" [id]="id + '-nota'" maxlength="300" autocomplete="off" [ngModel]="nota()" (ngModelChange)="escribirNota($event)" [placeholder]="tipo() === 'cliente' ? 'Nombre del cliente' : tipo() === 'tienda' ? 'Sucursal o día' : 'Qué crees que es'" /></div>
        } @else {
          @switch (tipo()) {
            @case ('tienda') {
              <fieldset class="dq-campo"><legend class="dq-lbl">Sucursal</legend>
                <div class="dq-sucs">
                  @for (s of ordenadas(); track s) {
                    <label class="dq-op"><input type="radio" [name]="id + '-suc'" [value]="s" [checked]="sucursal() === s" (change)="sucursal.set(s); tocado.set(true)" /><span>{{ s | sucursal }}</span></label>
                  }
                </div></fieldset>

              @if (renglones(); as rs) {
                <fieldset class="dq-campo"><legend class="dq-lbl">Día de la venta</legend>
                  @for (r of rs; track $index) {
                    <div class="dq-reng">
                      <p-select [options]="diasDelRenglon($index)" optionLabel="label" optionValue="value" [ngModel]="r.dia" (onChange)="ponerRenglon($index, { dia: $event.value })"
                                appendTo="body" placeholder="Día" [ariaLabel]="'Día ' + ($index + 1)" />
                      <input pInputText type="text" inputmode="decimal" autocomplete="off" class="dq-imp" [value]="r.importe" (change)="escribirImporte($index, $any($event.target))" placeholder="0.00" [attr.aria-label]="'Importe del día ' + ($index + 1)" />
                      <button pButton type="button" class="p-button-text p-button-secondary p-button-sm dq-quitar" (click)="quitarDia($index)" [attr.aria-label]="'Quitar el día ' + ($index + 1)"><i class="pi pi-times" aria-hidden="true"></i></button>
                    </div>
                  }
                  <div class="dq-fila"><button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary dq-tap" (click)="agregarDia()"><span class="p-button-label">Agregar día</span></button>
                    <span class="dq-falta" role="status">{{ textoFalta() }}</span></div></fieldset>
              } @else {
                <fieldset class="dq-campo"><legend class="dq-lbl">Día de la venta</legend>
                  <div class="dq-chips">
                    @for (d of chips(); track d) {
                      <label class="dq-op"><input type="radio" [name]="id + '-dia'" [value]="d" [checked]="dia() === d" (change)="dia.set(d); otroDia.set(false); tocado.set(true)" /><span>{{ diaChip(d) }}</span></label>
                    }
                    <label class="dq-op"><input type="radio" [name]="id + '-dia'" value="otro" [checked]="otroDia()" (change)="otroDia.set(true); dia.set(null)" /><span>Otro día</span></label>
                  </div>
                  @if (otroDia() && dias(); as ds) {
                    <p-datepicker [ngModel]="null" (ngModelChange)="elegirOtro($event)" [minDate]="aFecha(ds.min)" [maxDate]="aFecha(ds.max)" [defaultDate]="aFecha(ds.max)" [inline]="true" class="dq-cal" ariaLabel="Día de la venta" />
                  }
                  @if (uno()) {
                    <div><button type="button" class="dq-link" (click)="repartir()">Son varios días de venta</button></div>
                  }
                </fieldset>
              }
            }
            @case ('cliente') {
              @if (opciones().length) {
                <fieldset class="dq-campo"><legend class="dq-lbl">{{ rotuloClientes() }}</legend>
                  @for (c of opciones(); track claveDe(c)) {
                    <label class="dq-cli"><input type="radio" [name]="id + '-cli'" [checked]="esElElegido(c)" (change)="cliente.set(c); tocado.set(true)" />
                      <span><span class="dq-cli-n">{{ c.nombre ?? 'Cliente ' + c.cliente }}</span><span class="dq-cli-d">{{ c.sucursal | sucursal }}, {{ c.cliente }}</span></span></label>
                  }
                </fieldset>
              }
              <div class="dq-campo"><label class="dq-lbl" [attr.for]="id + '-q'">{{ opciones().length ? 'Otro cliente' : 'Cliente' }}</label>
                <input pInputText type="search" [id]="id + '-q'" autocomplete="off" enterkeyhint="search" [ngModel]="q()" (ngModelChange)="q.set($event)" (keydown.enter)="$event.preventDefault()" placeholder="Nombre o clave" />
                <span class="dq-nota" role="status">{{ avisoBusqueda() }}</span></div>
            }
            @case ('no_es_venta') {
              <fieldset class="dq-campo"><legend class="dq-lbl">Qué es</legend>
                <div class="dq-chips">
                  @for (m of motivos; track m.codigo) {
                    <label class="dq-op"><input type="radio" [name]="id + '-mot'" [value]="m.codigo" [checked]="motivo() === m.codigo" (change)="motivo.set(m.codigo); tocado.set(true)" /><span>{{ m.nombre }}</span></label>
                  }
                </div></fieldset>
            }
          }
        }

        <div class="dq-acc">
          <button pButton type="submit" class="dq-tap dq-ok" [loading]="guardando()" [disabled]="guardando() || !!falta()" [attr.aria-describedby]="falta() ? id + '-falta' : null"><span class="p-button-label">{{ boton() }}</span></button>
          @if (falta(); as f) { <p class="dq-nota" [id]="id + '-falta'">{{ f }}</p> }
          @if (otraLista(); as a) {
            <button pButton type="button" class="p-button-text p-button-secondary p-button-sm dq-tap" [disabled]="guardando()" (click)="pasar.emit({ a, nota: null })"><span class="p-button-label">{{ LISTA[a].pasar }}</span></button>
          }
        </div>
      </form>
    }
  `,
  styles: [`
    :host { display:block; min-width:0; }
    .dq { display:flex; flex-direction:column; gap:var(--sp-5); margin:0; }
    .dq p { margin:0; }
    .dq-vacio { margin:0; font-size:var(--fs-sm); line-height:1.5; color:var(--text-muted); }
    .dq-suma { font-size:var(--fs-h2); font-weight:var(--fw-bold); line-height:1.2; color:var(--text-main); font-variant-numeric:tabular-nums; }
    .dq .dq-de { margin-top:var(--sp-1); font-size:var(--fs-sm); color:var(--text-muted); }
    .dq .dq-texto { margin-top:var(--sp-2); font-size:var(--fs-xs); line-height:1.45; color:var(--text-muted); overflow-wrap:anywhere; }
    .dq-campo { display:flex; flex-direction:column; gap:var(--sp-2); min-width:0; margin:0; padding:0; border:0; }
    .dq-campo > input { min-height:max(2.25rem, var(--tap-min)); }
    .dq-lbl { padding:0; font-size:var(--fs-xs); font-weight:var(--fw-medium); color:var(--text-muted); }
    legend.dq-lbl { margin-bottom:var(--sp-2); }
    .dq-sucs { display:grid; grid-template-columns:repeat(auto-fill, minmax(8.5rem, 1fr)); gap:var(--sp-2); }
    .dq-chips { display:flex; flex-wrap:wrap; gap:var(--sp-2); }
    /* Cada opción es un radio de verdad: flechas del teclado, y un solo alto de tabulador por grupo. */
    .dq-op { position:relative; display:flex; align-items:center; min-height:max(2.25rem, var(--tap-min)); padding:var(--sp-1) var(--sp-3); border:1px solid var(--border-color); border-radius:var(--r-md);
      background:var(--card-bg); color:var(--text-main); font-size:var(--fs-sm); line-height:1.25; cursor:pointer; }
    .dq-op input { position:absolute; inset:0; width:100%; height:100%; margin:0; opacity:0; cursor:pointer; }
    .dq-op:hover { background:var(--overlay-hover); }
    .dq-op:has(input:checked) { background:var(--text-main); border-color:var(--text-main); color:var(--card-bg); font-weight:var(--fw-medium); }
    .dq-op:has(input:focus-visible), .dq-cli:has(input:focus-visible) { outline:2px solid var(--focus-ring); outline-offset:2px; }
    .dq-cli { display:flex; align-items:center; gap:var(--sp-3); min-height:var(--tap-min); padding:var(--sp-2) var(--sp-3); border:1px solid var(--border-color); border-radius:var(--r-md); cursor:pointer; }
    .dq-cli + .dq-cli { margin-top:var(--sp-2); }
    .dq-cli input { flex:none; width:1.125rem; height:1.125rem; margin:0; accent-color:var(--text-main); }
    .dq-cli:has(input:checked) { border-color:var(--text-main); }
    .dq-cli-n { display:block; font-size:var(--fs-sm); font-weight:var(--fw-medium); color:var(--text-main); overflow-wrap:anywhere; }
    .dq-cli-d { display:block; font-size:var(--fs-xs); color:var(--text-muted); }
    .dq-reng { display:grid; grid-template-columns:minmax(0, 1fr) 7rem auto; gap:var(--sp-1); align-items:center; }
    .dq-reng p-select, .dq-imp { min-height:max(2.25rem, var(--tap-min)); align-items:center; }
    .dq-imp { width:100%; text-align:right; font-family:var(--font-mono); font-variant-numeric:tabular-nums; }
    .dq-quitar { min-width:max(2rem, var(--tap-min)); min-height:max(2rem, var(--tap-min)); justify-content:center; }
    .dq-fila { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:var(--sp-2); }
    .dq-falta { font-size:var(--fs-sm); font-weight:var(--fw-medium); color:var(--text-main); font-variant-numeric:tabular-nums; }
    .dq-link { display:inline-flex; align-items:center; min-height:var(--tap-min); padding:0; border:0; background:none; font:inherit; font-size:var(--fs-sm); color:var(--action); text-decoration:underline; cursor:pointer; }
    .dq-link:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; }
    .dq-acc { display:flex; flex-direction:column; gap:var(--sp-2); }
    .dq-ok { width:100%; justify-content:center; min-height:max(2.5rem, var(--tap-min)); }
    .dq-tap { min-height:max(2.25rem, var(--tap-min)); justify-content:center; }
    .dq-nota { font-size:var(--fs-xs); line-height:1.4; color:var(--text-muted); }
    .dq-nota:empty { display:none; }
    @media (forced-colors: active) {
      .dq-op:has(input:checked), .dq-cli:has(input:checked) { outline:2px solid Highlight; outline-offset:-2px; }
    }
  `],
})
export class DeQuienEsDepositoComponent {
  private readonly api = inject(DepositosPorIdentificarApi);
  readonly id = `dq${++instancias}`;

  readonly depositos = input.required<readonly (DepositoDelBancoDto & Partial<Pick<DepositoPorIdentificarDto, 'pista'>>)[]>();
  /** La lista que se está viendo: con su respuesta natural abre el panel. */
  readonly lista = input.required<ColaDeDeposito>();
  /** Las listas que le tocan a esta persona. Tesorería contesta de todas. */
  readonly colas = input.required<readonly ColaDeDeposito[]>();
  readonly sucursales = input.required<readonly string[]>();
  readonly guardando = input(false);
  /** Al corregir: la respuesta de hoy, para cambiar sólo lo que está mal. */
  readonly corrige = input<{ destino: DestinoDelDeposito | null; cliente_nombre: string | null } | null>(null);

  readonly identificar = output<RespuestaDePersona>();
  readonly pasar = output<{ a: ColaDeDeposito; nota: string | null }>();

  readonly money = money;
  readonly diaChip = diaChip;
  readonly aFecha = aFecha;
  readonly LISTA = LISTA;
  readonly claveDe = claveDe;
  readonly motivos = MOTIVOS;

  /** Ya se contestó algo: cerrar sin guardar pregunta. */
  readonly tocado = linkedSignal({ source: () => this.ids(), computation: () => false });

  /** Escribió un reparto o una nota que se perdería al salir. Elegir una sucursal o un día no cuenta: es un clic. */
  readonly aMedias = computed(() => !!this.depositos().length && (this.puede() ? this.tipo() === 'tienda' && !!this.renglones() : !!this.nota().trim()));

  private readonly ids = computed(() => this.depositos().map((d) => d.id).join(','));
  readonly total = computed(() => sumar(this.depositos()));
  readonly uno = computed(() => (this.depositos().length === 1 ? this.depositos()[0] : null));
  readonly cuales = computed(() => {
    const u = this.uno(), ds = this.depositos();
    if (u) return `${cuentaDe(u)}${u.referencia ? `, referencia ${u.referencia}` : ''}, ${diaCorto(u.fecha).toLowerCase()}`;
    const cuentas = new Set(ds.map(cuentaDe));
    return `${plural(ds.length, 'depósito', 'depósitos')} de ${cuentas.size === 1 ? [...cuentas][0] : `${cuentas.size} cuentas`}`;
  });

  // ── Qué es ──────────────────────────────────────────────────────────────────────────────────────────────────────
  private leToca(t: TipoDeRespuesta): boolean { return this.colas().includes('tesoreria') || this.colas().includes(LISTA_DE[t]); }
  /** Al corregir no se pasa a nadie: sólo lo que esta persona puede contestar. */
  readonly tipos = computed<SegOption[]>(() => TIPOS.filter((t) => !this.corrige() || this.leToca(t.value)));
  readonly tipo = linkedSignal<{ ids: string; inicial: TipoDeRespuesta; lista: ColaDeDeposito }, TipoDeRespuesta>({
    source: () => ({ ids: this.ids(), lista: this.lista(), inicial: this.corrige()?.destino?.tipo ?? RESPUESTA_DE[this.lista()] }),
    computation: (s, antes) => (antes && antes.source.lista === s.lista && siguenLosMismos(antes.source.ids, s.ids) ? antes.value : s.inicial),
  });
  readonly puede = computed(() => this.leToca(this.tipo()));
  /** Lo escrito es de esos depósitos: agregar otro, o soltarlos y volver a marcarlos, no lo borra. */
  private readonly notaDe = linkedSignal<string, { ids: string; texto: string }>({
    source: () => this.ids(),
    computation: (ids, antes) => (!antes ? { ids, texto: '' } : !ids ? antes.value : { ids, texto: siguenLosMismos(antes.value.ids, ids) ? antes.value.texto : '' }),
  });
  readonly nota = computed(() => this.notaDe().texto);
  escribirNota(texto: string): void { this.notaDe.set({ ids: this.ids(), texto }); }
  /** Quien puede contestar de otra lista, pero no sabe de quién es, se lo pasa a quien sí. */
  readonly otraLista = computed<ColaDeDeposito | null>(() => {
    const a = LISTA_DE[this.tipo()];
    return !this.corrige() && this.puede() && a !== this.lista() ? a : null;
  });

  // ── Una sucursal ────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly inicial = computed(() => { const d = this.corrige()?.destino; return d?.tipo === 'tienda' ? d : null; });
  readonly ordenadas = computed(() => [...this.sucursales()].sort(compareWarehouseCodes));
  readonly sucursal = linkedSignal<string | null, string | null>({ source: () => this.inicial()?.partes[0]?.sucursal ?? null, computation: (s, antes) => s ?? antes?.value ?? null });
  readonly dias = computed(() => diasDeVenta(this.depositos()));
  /** La fecha de los últimos marcados: sin ninguno marcado se conserva, para que el día sirva en el siguiente clic. */
  private readonly fecha = linkedSignal<string | null, string | null>({ source: () => this.dias()?.max ?? null, computation: (s, antes) => s ?? antes?.value ?? null });
  readonly dia = linkedSignal<{ fecha: string | null; inicial: string | null }, string | null>({
    source: () => ({ fecha: this.fecha(), inicial: this.inicial()?.partes.length === 1 ? (this.inicial()?.partes[0].dia_venta ?? null) : null }),
    computation: (s, antes) => (antes && antes.source.fecha === s.fecha && antes.source.inicial === s.inicial ? antes.value : s.inicial),
  });
  readonly otroDia = linkedSignal({ source: () => this.ids(), computation: () => false });
  /** Los tres días de antes y, si se eligió otro, también: lo elegido siempre se ve. */
  readonly chips = computed(() => {
    const tres = this.dias()?.aLaMano ?? [], d = this.dia();
    return d && !tres.includes(d) ? [...tres, d] : tres;
  });
  /** El reparto es de UN depósito: marcar otro lo esconde, y al quedar solo otra vez regresa como estaba. */
  private readonly reparto = linkedSignal<{ ids: string; inicial: DestinoDelDeposito | null }, { ids: string; rs: RenglonDeDia[] | null }>({
    source: () => ({ ids: this.ids(), inicial: this.inicial() }),
    computation: (s, antes) => {
      const ps = this.inicial()?.partes ?? [];
      if (ps.length > 1) return { ids: s.ids, rs: ps.map((p) => ({ dia: p.dia_venta, importe: conComas(p.importe), tocado: true })) };
      return antes && !s.inicial ? antes.value : { ids: s.ids, rs: null };
    },
  });
  readonly renglones = computed(() => { const r = this.reparto(); return r.ids === this.ids() ? r.rs : null; });
  private ponerReparto(rs: RenglonDeDia[] | null): void { this.reparto.set({ ids: this.ids(), rs }); }
  private readonly resto = computed(() => faltaPorRepartir(this.total(), this.renglones() ?? []));
  readonly textoFalta = computed(() => {
    const f = this.resto();
    return f === null ? 'Revisa los importes' : f === 0 ? 'Suma completa' : f > 0 ? `Faltan ${money(f)}` : `Sobran ${money(-f)}`;
  });

  elegirOtro(d: Date | null): void {
    if (!d) return;
    this.dia.set(deFecha(d));
    this.otroDia.set(false);
    this.tocado.set(true);
  }
  repartir(): void { this.ponerReparto([{ ...RENGLON, dia: this.dia() }, { ...RENGLON }]); this.tocado.set(true); }
  agregarDia(): void { this.ponerReparto(completarReparto(this.total(), [...(this.renglones() ?? []).map((r) => ({ ...r, tocado: r.tocado || !!r.importe })), { ...RENGLON }])); }
  quitarDia(i: number): void {
    const quedan = (this.renglones() ?? []).filter((_, k) => k !== i);
    if (quedan.length > 1) this.ponerReparto(completarReparto(this.total(), quedan));
    else { this.dia.set(quedan[0]?.dia ?? null); this.ponerReparto(null); }
    this.tocado.set(true);
  }
  ponerRenglon(i: number, x: Partial<RenglonDeDia>): void {
    this.ponerReparto(completarReparto(this.total(), (this.renglones() ?? []).map((r, k) => (k === i ? { ...r, ...x } : r))));
    this.tocado.set(true);
  }
  escribirImporte(i: number, campo: HTMLInputElement): void {
    const n = leerImporte(campo.value);
    // Vacío vuelve a ser «el que nadie escribió»: lleva lo que falte.
    const importe = n === null ? campo.value.trim() : conComas(n);
    this.ponerRenglon(i, { importe, tocado: !!importe });
    campo.value = this.renglones()?.[i]?.importe ?? '';
  }
  diasDelRenglon(i: number): { label: string; value: string }[] {
    const ds = this.dias(), otros = new Set((this.renglones() ?? []).flatMap((r, k) => (k !== i && r.dia ? [r.dia] : [])));
    if (!ds) return [];
    const lista: { label: string; value: string }[] = [];
    for (let d = ds.max; d >= ds.min; d = masDias(d, -1)) if (!otros.has(d)) lista.push({ label: diaCorto(d), value: d });
    return lista;
  }

  // ── Un cliente ──────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly pista = computed(() => this.uno()?.pista ?? null);
  readonly cliente = linkedSignal<{ ids: string; inicial: ClienteDeKepler | null }, ClienteDeKepler | null>({
    source: () => { const c = this.corrige(), d = c?.destino; return { ids: this.ids(), inicial: d?.tipo === 'cliente' ? { sucursal: d.sucursal, cliente: d.cliente, nombre: c?.cliente_nombre ?? null } : null }; },
    computation: (s, antes) => (antes && siguenLosMismos(antes.source.ids, s.ids) ? antes.value : s.inicial),
  });
  readonly q = linkedSignal({ source: () => this.ids(), computation: () => '' });
  private readonly busqueda = signal<Busqueda>({ estado: 'nada' });
  readonly opciones = computed<ClienteDeKepler[]>(() => {
    const b = this.busqueda(), elegido = this.cliente();
    // Con búsqueda mandan sus resultados; sin ella, los de la clave que tecleó quien depositó.
    const base = b.estado === 'lista' ? b.clientes : this.q().trim().length < 2 ? (this.pista()?.clientes ?? []) : [];
    return elegido && !base.some((c) => claveDe(c) === claveDe(elegido)) ? [elegido, ...base] : base;
  });
  readonly rotuloClientes = computed(() => {
    const p = this.pista(), n = p?.clientes.length ?? 0;
    if (!p || n < 2 || this.busqueda().estado !== 'nada') return 'Cliente';
    return `La clave ${p.texto} es de ${n === 2 ? 'dos' : n === 3 ? 'tres' : n} clientes`;
  });
  readonly avisoBusqueda = computed(() => {
    const b = this.busqueda();
    if (b.estado === 'buscando') return 'Buscando…';
    if (b.estado === 'error') return b.texto;
    if (b.estado === 'lista') return !b.clientes.length ? 'Ningún cliente con ese nombre o clave.' : b.clientes.length < MAX_POR_BUSQUEDA ? '' : `Se ven ${MAX_POR_BUSQUEDA}. Si no está, escribe más del nombre.`;
    const p = this.pista();
    return p && !p.clientes.length ? `La clave ${p.texto} no es de ningún cliente.` : '';
  });
  esElElegido(c: ClienteDeKepler): boolean { const e = this.cliente(); return !!e && claveDe(e) === claveDe(c); }

  // ── No es venta ─────────────────────────────────────────────────────────────────────────────────────────────────
  readonly motivo = linkedSignal<{ ids: string; inicial: string | null }, string | null>({
    source: () => { const d = this.corrige()?.destino; return { ids: this.ids(), inicial: d?.tipo === 'no_es_venta' ? d.categoria : null }; },
    computation: (s, antes) => (antes && siguenLosMismos(antes.source.ids, s.ids) ? antes.value : s.inicial),
  });

  // ── Enviar ──────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Qué falta elegir para poder guardar, en pocas palabras. `null` = está completo. */
  readonly falta = computed<string | null>(() => {
    if (!this.puede()) return null;
    if (this.tipo() === 'cliente') return this.cliente() ? null : 'Elige el cliente';
    if (this.tipo() === 'no_es_venta') return this.motivo() ? null : 'Elige qué es';
    const rs = this.renglones();
    if (!this.sucursal()) return rs || this.dia() ? 'Elige la sucursal' : 'Elige la sucursal y el día de la venta';
    if (!rs) return this.dia() ? null : 'Elige el día de la venta';
    if (rs.some((r) => !r.dia)) return 'Elige cada día de venta';
    return this.resto() === 0 && rs.every((r) => leerImporte(r.importe)) ? null : 'Los importes tienen que sumar el depósito';
  });
  readonly boton = computed(() => {
    if (!this.puede()) return LISTA[LISTA_DE[this.tipo()]].pasar;
    return this.corrige() ? 'Guardar corrección' : `Identificar (${this.depositos().length.toLocaleString('es-MX')})`;
  });

  constructor() {
    toObservable(this.q).pipe(
      map((q) => q.trim()), distinctUntilChanged(),
      switchMap((q) => (q.length < 2 ? of<Busqueda>({ estado: 'nada' }) : timer(300).pipe(
        switchMap(() => this.api.clientes(q)),
        map((clientes): Busqueda => ({ estado: 'lista', clientes })),
        catchError((e) => of<Busqueda>({ estado: 'error', texto: porQue(e, 'buscar clientes') })),
        startWith<Busqueda>({ estado: 'buscando' }),
      ))),
      takeUntilDestroyed(),
    ).subscribe((b) => this.busqueda.set(b));
  }

  enviar(): void {
    if (this.guardando() || !this.depositos().length) return;
    if (!this.puede()) { this.pasar.emit({ a: LISTA_DE[this.tipo()], nota: this.nota().trim() || null }); return; }
    const r = this.falta() ? null : this.respuesta();
    if (r) this.identificar.emit(r);
  }

  private respuesta(): RespuestaDePersona | null {
    const c = this.cliente(), m = this.motivo(), s = this.sucursal(), d = this.dia(), rs = this.renglones();
    if (this.tipo() === 'cliente') return c && { tipo: 'cliente', sucursal: c.sucursal, cliente: c.cliente };
    if (this.tipo() === 'no_es_venta') return m ? { tipo: 'no_es_venta', categoria: m } : null;
    if (!s) return null;
    if (rs) return { tipo: 'tienda', sucursal: s, dias: rs.map((r) => ({ dia_venta: r.dia ?? '', importe: leerImporte(r.importe) })) };
    return d ? { tipo: 'tienda', sucursal: s, dias: [{ dia_venta: d }] } : null;
  }
}
