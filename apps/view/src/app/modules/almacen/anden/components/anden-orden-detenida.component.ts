import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { firstValueFrom, timeout, type Subscription } from 'rxjs';
import type { MismaMercanciaResponse, OrdenDetenidaDetalle, ProductoQueYaEntro, RespuestaDeLaMercancia } from '@megadulces/contracts';
import { uuidV4 } from '../../../../core/utils/uuid';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { motivoHttp, type ErrorHttpLike } from '../../shared/http-motivo';
import { TOPE } from '../anden-offline';
import { ESTILOS_DE_RECIBIR } from '../estilos-de-recibir';
import {
  NOMBRE_DEL_ESTADO, avanceEnPalabras, cajasEnPalabras, cuandoFue, cuantos, desdeCuando, enUnidades, fechaCorta, lasOc, motivoEnPalabras, productosEnPalabras, proveedorCorto,
  quienSigue, sueltosEnPalabras, yaNoSeEscanea,
} from '../ordenes-del-control';
import { AndenDocumentoComponent, type DocumentoPorVer } from './anden-documento.component';
import { AndenTituloComponent } from './anden-titulo.component';

/** Mientras la Suite escribe la entrada en Kepler, se pregunta sola si ya quedó. */
const ESPERA_A_KEPLER_MS = 10_000;
/** Más renglones que éstos se ven en «Ver los N productos», completos. */
const DISTINTOS_A_LA_VISTA = 6;

/**
 * `[PQ.112.23]` **Una orden que no avanza** (DR46, Edgar 2026-12-31): qué pasó, con qué orden entró su mercancía, producto por producto, y
 * a quién le toca. La misma para quien recibe y para Compras: sólo a quien puede contestar se le hace la pregunta.
 *
 * ⛔ Nada se elige por la persona: hasta que contesta, el botón dice qué falta.
 */
@Component({
  selector: 'app-anden-orden-detenida',
  standalone: true,
  imports: [ButtonModule, NgTemplateOutlet, AndenDocumentoComponent, AndenTituloComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rc-pila">
      <app-anden-titulo [a]="lista() ? nombre() : volverA()" [titulo]="titulo()" [sub]="sub()" [ocupado]="contestando()" (volver)="atras()" />

      @if (error(); as e) {
        <div class="rc-error" role="alert"><p>No se pudo cargar la orden</p><p>{{ e }}</p><button pButton type="button" class="rc-bt" severity="secondary" [outlined]="true" (click)="cargar()">Reintentar</button></div>
      } @else if (hecho(); as h) {
        <div class="rc-caja" role="status">
          <p class="rc-gde"><i class="pi pi-check-circle" aria-hidden="true"></i>{{ h.respuesta === 'aparte' ? 'Quedó como mercancía nueva' : 'Quedó como la misma mercancía' }}</p>
          @if (h.respuesta === 'misma') {
            @for (x of h.a; track x.oc) { <p>{{ productosEnPalabras(x.productos) }} {{ x.productos === 1 ? 'pasó' : 'pasaron' }} a la OC {{ x.oc }}@if (x.por_contar) {; <b>{{ x.por_contar === 1 ? 'falta contar 1' : 'faltan contar ' + x.por_contar }}</b>}.</p> }
            @if (h.repetidos) { <p>{{ h.repetidos === 1 ? 'Se quitó 1 que estaba escaneado' : 'Se quitaron ' + h.repetidos + ' que estaban escaneados' }} dos veces.</p> }
            <p class="rc-s">Kepler no cambió.</p>
          } @else { <p>{{ eraCerrada() ? 'Falta capturar su vale en Kepler.' : 'Sigue recibiéndola aquí.' }}</p> }
        </div>
        <div class="rc-pie">
          @if (h.respuesta === 'aparte' && !eraCerrada()) { <button pButton type="button" class="rc-pr" (click)="abrir.emit(folio())">Seguir recibiendo</button> }
          @else if (!eraCerrada() && h.a.length === 1) { <button pButton type="button" class="rc-pr" (click)="abrir.emit(h.a[0].oc)">Seguir con la OC {{ h.a[0].oc }}</button> }
          @else { <button pButton type="button" class="rc-pr" (click)="volver.emit()">Volver a {{ volverA() }}</button> }
        </div>
      } @else if (orden(); as o) {
        @switch (lista()) {
          @case ('productos') {
            @if (totalEscaneado(); as t) { <div class="rc-caja"><p><b>{{ t }}.</b></p></div> }
            @for (g of grupos(); track g.titulo) {
              <div class="rc-h"><h3>{{ g.titulo }} <small>{{ g.de.length }}</small></h3></div>
              <ul class="rc-lista">
                @for (p of g.de; track p.sku + p.oc) {
                  <li class="rc-fila"><span class="rc-fila-t">{{ p.nombre || p.sku }}</span><span class="rc-fila-n">{{ enUnidades(p.escaneado ? p.escaneado.base : p.en_kepler, p.unidad_base) }}</span>
                    <span class="rc-fila-s">{{ comoSeEscaneo(p) }}</span></li>
                }
              </ul>
            }
          }
          @case ('faltan') {
            <ul class="rc-lista">
              @for (p of o.pide.faltan; track p.sku) { <li class="rc-fila"><span class="rc-fila-t">{{ p.nombre || p.sku }}</span><span class="rc-fila-s">SKU {{ p.sku }}</span></li> }
            </ul>
          }
          @default {
            <div class="rc-caja">
              <p class="rc-gde" [class.rc-mal]="o.estado === 'detenida'"><i class="pi" [class.pi-exclamation-circle]="!cerreYo()" [class.pi-check-circle]="cerreYo()" aria-hidden="true"></i>{{ quePaso() }}</p>
              @if (entroConOtra()) {
                <p>{{ comoFue() }}</p>
                @for (c of o.con; track c.oc + c.entrada) {
                  <p class="dt-con"><b>{{ c.productos }} con la OC {{ c.oc }}</b> · <button type="button" class="rc-lk" (click)="doc.set({ oc: c.oc, clase: 'entrada', folio: c.entrada })">entrada {{ c.entrada }}</button>@if (!mismaFecha()) { <span class="rc-s"> del {{ fechaCorta(c.fecha) }}</span> }</p>
                }
              } @else {
                <p>{{ motivo() }}</p>
                @if (o.cerrada; as c) { <p class="rc-s">{{ cerreYo() ? 'La cerraste' : 'La cerró ' + c.por }} {{ cuandoFue(c.at) }}.</p> }
                @if (o.vale; as v) { <p class="dt-con"><button type="button" class="rc-lk" (click)="doc.set({ oc: folio(), clase: 'vale', folio: v.folio })">Vale {{ v.folio }}</button> <span class="rc-s">del {{ fechaCorta(v.fecha) }}</span></p> }
              }
            </div>

            @if (escaneados().length) {
              <div class="rc-caja">
                @if (distintos().length; as n) {
                  <p><b>@if (iguales()) { {{ iguales() === 1 ? '1 tiene' : iguales() + ' tienen' }} la misma cantidad. } {{ n }} no:</b></p>
                  <table class="dt-tb">
                    <thead><tr><th scope="col">{{ unaUnidad() ?? 'Producto' }}</th><th scope="col">Escaneado</th><th scope="col">En Kepler</th></tr></thead>
                    <tbody>
                      @for (p of distintos().slice(0, tope); track p.sku + p.oc) {
                        <tr><th scope="row">{{ p.nombre || p.sku }}</th><td>{{ enLaTabla(p.escaneado!.base, p) }}</td><td>{{ enLaTabla(p.en_kepler, p) }}</td></tr>
                      }
                    </tbody>
                  </table>
                  @if (n > tope) { <p class="rc-s">Y otros {{ n - tope }}, en la lista completa.</p> }
                } @else { <p><b>Todos tienen la misma cantidad que en Kepler.</b></p> }
                @if (repetidos(); as r) { <p><b>{{ r.cuantos }} dos veces:</b> {{ r.donde }}</p> }
                <button type="button" class="rc-lk" (click)="lista.set('productos')">{{ verLos(o.ya_entraron.length) }}</button>
              </div>
            } @else if (o.ya_entraron.length) {
              <div class="rc-caja"><button type="button" class="rc-lk" (click)="lista.set('productos')">{{ verLos(o.ya_entraron.length) }}</button></div>
            }

            @if (entroConOtra() && o.pide.total) {
              <div class="rc-caja">
                <p><b>Esta orden pide {{ productosEnPalabras(o.pide.total) }}.</b> {{ loQuePide() }}</p>
                @if (o.pide.faltan.length && escaneados().length) { <button type="button" class="rc-lk" (click)="lista.set('faltan')">{{ o.pide.faltan.length === 1 ? 'Ver el que falta' : 'Ver los ' + o.pide.faltan.length + ' que faltan' }}</button> }
              </div>
            }

            @if (entroConOtra() && o.puede_contestar) {
              <div class="rc-h"><h3 id="dt-q">Te toca decidir: ¿es la misma mercancía?</h3></div>
              <div class="rc-lista" role="radiogroup" aria-labelledby="dt-q">
                <label class="rc-op"><input type="radio" name="dt-r" value="misma" [checked]="respuesta() === 'misma'" [disabled]="contestando()" (change)="elegir('misma')" /><span><b>Sí, es la misma</b><span class="rc-s">{{ siEsLaMisma() }}</span></span></label>
                <label class="rc-op dt-op2"><input type="radio" name="dt-r" value="aparte" [checked]="respuesta() === 'aparte'" [disabled]="contestando()" (change)="elegir('aparte')" /><span><b>No, llegó aparte</b><span class="rc-s">{{ o.cerrada ? 'Captura su vale en Kepler y entra como mercancía nueva.' : 'Sigues recibiéndola en esta orden, como mercancía nueva.' }}</span></span></label>
              </div>
              @if (errorAlContestar(); as e) { <p class="rc-nota rc-mal" role="alert"><i class="pi pi-exclamation-circle" aria-hidden="true"></i> {{ e }}</p> }
              <div class="rc-pie"><button pButton type="button" class="rc-pr" [loading]="contestando()" [disabled]="!respuesta() || contestando()" (click)="contestar()">{{ respuesta() === 'misma' ? 'Es la misma' : respuesta() === 'aparte' ? 'Llegó aparte' : 'Elige una respuesta' }}</button></div>
            } @else if (aQuienLeToca(); as q) {
              <div class="rc-caja"><p><b>{{ q.quien }}{{ q.quien.endsWith('.') ? '' : '.' }}</b> {{ q.que }}</p></div>
            }

            <ng-container [ngTemplateOutlet]="pie" [ngTemplateOutletContext]="{ $implicit: o }" />
          }
        }
      } @else { <p class="rc-nota" role="status">Buscando la orden…</p> }
    </div>

    <ng-template #pie let-o>
      <div class="rc-pie">
        @if (cerreYo()) { <button pButton type="button" class="rc-pr" (click)="otra.emit()">Recibir otra</button> }
        @if (o.motivo === 'espera_a_otra' && o.con[0]; as c) { <button pButton type="button" class="rc-pr" severity="secondary" [outlined]="true" (click)="verOtra.emit(c.oc)">Ver la OC {{ c.oc }}</button> }
        @if (seRecibe()) { <button pButton type="button" class="rc-pr" severity="secondary" [outlined]="true" (click)="abrir.emit(folio())">{{ o.avance?.escaneados ? 'Seguir recibiendo' : 'Recibir' }}</button> }
        @else if (o.cerrada && !o.puede_contestar && !paraCompras()) { <button pButton type="button" class="rc-pr" severity="secondary" [outlined]="true" (click)="abrir.emit(folio())">Reimprimir etiquetas</button> }
      </div>
    </ng-template>

    <app-anden-documento [sucursal]="sucursal()" [(doc)]="doc" />
  `,
  styles: [ESTILOS_DE_RECIBIR, `
    :host { display: block; max-width: 44rem; }
    .dt-con { display: flex; flex-wrap: wrap; align-items: center; gap: 0 var(--sp-1); }
    .rc-caja .dt-con + .dt-con { margin-top: 0; }
    .dt-tb { width: 100%; margin: var(--sp-1) 0; border-collapse: collapse; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
    .dt-tb th, .dt-tb td { padding: var(--sp-1) 0; text-align: right; vertical-align: baseline; border-bottom: 1px solid var(--border-color); }
    .dt-tb td, .dt-tb thead th { padding-left: var(--sp-2); white-space: nowrap; }
    .dt-tb thead th { font-size: var(--fs-xs); font-weight: var(--fw-regular); color: var(--text-muted); }
    .dt-tb th:first-child, .dt-tb thead th:first-child { padding-left: 0; text-align: left; white-space: normal; overflow-wrap: anywhere; }
    .dt-tb tbody th { font-weight: var(--fw-regular); }
    .dt-op2 { border-top: 1px solid var(--border-color); }
  `],
})
export class AndenOrdenDetenidaComponent {
  private readonly api = inject(RecepcionOcService);

  readonly folio = input.required<string>();
  readonly sucursal = input.required<string>();
  /** A dónde regresa el botón de arriba. */
  readonly volverA = input('Detenidas');
  readonly sinGuardar = input(false);
  /** Quien mira la cerró: se le dice qué acaba de hacer. */
  readonly cerreYo = input(false);
  /** Se abrió desde la bandeja de Compras: ahí no se recibe ni se imprime. */
  readonly paraCompras = input(false);
  readonly volver = output<void>();
  /** Abrir la recepción de esa orden. */
  readonly abrir = output<string>();
  readonly verOtra = output<string>();
  /** Otra recepción: a la entrada de «Recibir compra». */
  readonly otra = output<void>();
  /** Ya se contestó: las listas cambiaron. */
  readonly resuelta = output<void>();
  /** Ya no está detenida: su entrada quedó en Kepler. */
  readonly yaEntro = output<void>();

  readonly orden = signal<OrdenDetenidaDetalle | null>(null);
  readonly error = signal<string | null>(null);
  readonly lista = signal<'productos' | 'faltan' | null>(null);
  readonly doc = signal<DocumentoPorVer | null>(null);
  readonly respuesta = signal<RespuestaDeLaMercancia | null>(null);
  readonly contestando = signal(false);
  readonly errorAlContestar = signal<string | null>(null);
  readonly hecho = signal<MismaMercanciaResponse | null>(null);
  readonly eraCerrada = signal(false);

  readonly tope = DISTINTOS_A_LA_VISTA;
  readonly enUnidades = enUnidades;
  readonly fechaCorta = fechaCorta;
  readonly cuandoFue = cuandoFue;
  readonly productosEnPalabras = productosEnPalabras;

  readonly nombre = computed(() => { const o = this.orden(); return o ? proveedorCorto(o.proveedor_nombre) : `Orden ${this.folio()}`; });
  readonly titulo = computed(() => {
    const o = this.orden();
    if (this.lista() === 'productos') return productosEnPalabras(o?.ya_entraron.length ?? 0);
    if (this.lista() === 'faltan') return `Faltan ${productosEnPalabras(o?.pide.faltan.length ?? 0)}`;
    return this.nombre();
  });
  readonly sub = computed(() => {
    const o = this.orden();
    if (!o) return null;
    const d = this.lista() ? null : desdeCuando({ estado: o.estado, motivo: o.motivo, desde: o.desde, avance: o.avance, vale: o.vale });
    return `OC ${o.folio}${d ? ` · ${d.texto.charAt(0).toLowerCase()}${d.texto.slice(1)}` : ''}`;
  });
  readonly motivo = computed(() => {
    const o = this.orden();
    if (!o) return null;
    return motivoEnPalabras({ estado: o.estado, motivo: o.motivo, le_toca: o.le_toca, avance: o.avance, con: o.con.map((c) => c.oc), vale: o.vale, avisada: o.avisada })
      ?? `Esta orden ya cambió: ahora está en ${NOMBRE_DEL_ESTADO[o.estado]}.`;
  });
  readonly entroConOtra = computed(() => { const m = this.orden()?.motivo; return m === 'entro_con_otra' || m === 'cambiar_de_orden'; });
  readonly quePaso = computed(() => {
    const o = this.orden();
    if (this.cerreYo() && o?.motivo !== 'entro_con_otra') return 'Cerraste la recepción';
    switch (o?.motivo) {
      case 'entro_con_otra': return this.escaneados().length ? 'Parece que ya había entrado' : 'Su mercancía ya entró';
      case 'cambiar_de_orden': return 'Entró con otra orden';
      case 'espera_a_otra': return `Espera a ${lasOc(o.con.map((c) => c.oc))}`;
      case 'sin_vale': return 'Falta su vale en Kepler';
      case 'por_escribir': return 'Se está escribiendo su entrada';
      case 'a_mano': case 'vale_sin_entrada': return 'Falta su entrada en Kepler';
      case 'entrada_cancelada': return 'Se canceló su entrada';
      default: return o ? NOMBRE_DEL_ESTADO[o.estado] : '';
    }
  });

  readonly escaneados = computed(() => (this.orden()?.ya_entraron ?? []).filter((p) => p.escaneado));
  readonly distintos = computed(() => this.escaneados().filter((p) => p.escaneado!.base !== p.en_kepler));
  readonly iguales = computed(() => this.escaneados().length - this.distintos().length);
  readonly mismaFecha = computed(() => new Set(this.orden()?.con.map((c) => c.fecha)).size === 1);

  /** «Juan Manuel E. cerró aquí 22 productos el 28 dic. Los mismos 22 habían entrado a Kepler el 17 dic con otras dos órdenes:» */
  readonly comoFue = computed(() => {
    const o = this.orden();
    if (!o) return '';
    const [n, total] = [this.escaneados().length, o.avance?.escaneados ?? this.escaneados().length];
    const cuando = this.mismaFecha() ? ` el ${fechaCorta(o.con[0].fecha)}` : '';
    const con = o.con.length === 1 ? 'con otra orden' : `con otras ${o.con.length} órdenes`;
    if (!n) return `De los ${productosEnPalabras(o.pide.total)} que pide, ${o.ya_entraron.length === 1 ? '1 entró' : `${o.ya_entraron.length} entraron`} a Kepler${cuando} ${con}:`;
    const aqui = o.cerrada ? `${o.cerrada.por} cerró aquí ${productosEnPalabras(total)} el ${fechaCorta(o.cerrada.at)}.` : `Aquí ${total === 1 ? 'se escaneó' : 'se escanearon'} ${productosEnPalabras(total)}.`;
    const cuales = n === total ? (n === 1 ? 'El mismo producto' : `Los mismos ${n}`) : `${n} de ellos`;
    return `${aqui} ${cuales} ${n === 1 ? 'entró' : o.cerrada ? 'habían entrado' : 'entraron'} a Kepler${cuando} ${con}:`;
  });

  /** «5 están escaneados dos veces: aquí y en la OC 0001169. Son 24 cajas y 90 sueltos.» */
  readonly repetidos = computed(() => {
    const r = this.escaneados().filter((p) => p.repetido_en);
    if (!r.length) return null;
    const en = [...new Set(r.map((p) => p.repetido_en!))];
    return { cuantos: r.length === 1 ? '1 está escaneado' : `${r.length} están escaneados`, donde: `aquí y en ${lasOc(en)}. Son ${this.cuanto(r)}.` };
  });
  readonly totalEscaneado = computed(() => (this.escaneados().length ? this.cuanto(this.escaneados()) : null));

  /** Si todos se cuentan igual, la tabla lo dice una vez, arriba. */
  readonly unaUnidad = computed(() => {
    const u = new Set(this.distintos().map((p) => p.unidad_base));
    if (u.size !== 1) return null;
    const plural = enUnidades(2, [...u][0]).replace(/^2 /, '');
    return plural.charAt(0).toUpperCase() + plural.slice(1);
  });

  readonly loQuePide = computed(() => {
    const o = this.orden();
    if (!o) return '';
    const { escaneados, faltan } = o.pide;
    if (!this.escaneados().length) return o.pide.total > o.ya_entraron.length ? `Los otros ${o.pide.total - o.ya_entraron.length} no aparecen en esas entradas.` : 'Todos entraron con esa mercancía.';
    const total = o.avance?.escaneados ?? this.escaneados().length;
    const fuera = total - escaneados;
    const partes = [
      escaneados ? `${escaneados === 1 ? '1 está' : `${escaneados} están`} entre ${total === 1 ? 'lo escaneado' : `los ${total} escaneados`}${faltan.length ? ` y ${faltan.length} no` : ''}.` : 'Ninguno está entre lo escaneado.',
      fuera > 0 ? `${escaneados ? (fuera === 1 ? 'El otro escaneado no lo' : `Los otros ${fuera} escaneados no los`) : fuera === 1 ? 'El escaneado no lo' : `Los ${fuera} escaneados no los`} pide.` : '',
    ];
    return partes.filter(Boolean).join(' ');
  });

  /** Qué pasa si contesta que sí, con sus números: es lo que va a hacer el servidor. */
  readonly siEsLaMisma = computed(() => {
    const o = this.orden();
    if (!o) return '';
    const a = lasOc(o.con.map((c) => c.oc));
    const n = this.distintos().length;
    return [
      o.cerrada ? 'Kepler se queda como está.' : '',
      `Lo escaneado pasa a ${a}.`,
      this.escaneados().some((p) => p.repetido_en) ? 'Lo repetido se quita.' : '',
      n ? (o.cerrada ? `A Recepción le llega contar ${n === 1 ? 'el distinto' : `los ${n} distintos`}.` : `Ahí ${n === 1 ? 'se cuenta el distinto' : `se cuentan los ${n} distintos`}.`) : '',
      'Esta orden vuelve a Por llegar.',
    ].filter(Boolean).join(' ');
  });

  readonly aQuienLeToca = computed<{ quien: string; que: string } | null>(() => {
    const o = this.orden();
    if (!o?.le_toca || o.le_toca.a === 'tu') return null;
    const quien = quienSigue(o.le_toca, o.avisada);
    if (!quien) return null;
    const nada = 'A ti no te toca nada por ahora.';
    switch (o.motivo) {
      case 'entro_con_otra': case 'espera_a_otra': return { quien, que: o.motivo === 'entro_con_otra' && !this.escaneados().length ? `Tiene que cancelar ésta en Kepler. ${nada}` : `Va a decir si es la misma mercancía. ${nada}` };
      case 'cambiar_de_orden': return { quien, que: 'Lo escaneó: tiene que pasarlo a esa orden, o quien supervisa la recepción.' };
      case 'por_escribir': return { quien, que: 'Tarda unos minutos.' };
      case 'a_mano': return { quien, que: 'Se captura en Kepler.' };
      default: return { quien, que: o.le_toca.a === 'compras' ? nada : '' };
    }
  });
  /** Todavía se puede escanear en ella. */
  readonly seRecibe = computed(() => { const o = this.orden(); return !!o && !this.paraCompras() && !o.cerrada && !yaNoSeEscanea(o.motivo) && !(o.motivo === 'entro_con_otra' && !this.sinGuardar()) && !(this.entroConOtra() && o.puede_contestar); });

  readonly grupos = computed(() => {
    const todos = this.orden()?.ya_entraron ?? [];
    if (!this.escaneados().length) return [{ titulo: 'Entraron con otra orden', de: todos }];
    const iguales = this.escaneados().filter((p) => p.escaneado!.base === p.en_kepler);
    return [
      { titulo: 'Cantidad distinta a la de Kepler', de: this.distintos() },
      { titulo: 'Escaneados dos veces, igual que en Kepler', de: iguales.filter((p) => p.repetido_en) },
      { titulo: 'Igual que en Kepler', de: iguales.filter((p) => !p.repetido_en) },
      { titulo: 'Entraron con otra orden, sin escanear aquí', de: todos.filter((p) => !p.escaneado) },
    ].filter((g) => g.de.length);
  });

  private enCurso: Subscription | null = null;
  private reloj: ReturnType<typeof setTimeout> | null = null;
  /** La misma mientras no conteste el servidor: volver a tocar no contesta dos veces. */
  private llave = uuidV4();

  constructor() {
    effect(() => {
      this.folio(); this.sucursal();
      untracked(() => { this.orden.set(null); this.lista.set(null); this.hecho.set(null); this.respuesta.set(null); this.errorAlContestar.set(null); this.llave = uuidV4(); this.cargar(); });
    });
    inject(DestroyRef).onDestroy(() => { this.enCurso?.unsubscribe(); if (this.reloj) clearTimeout(this.reloj); });
  }

  cargar(): void {
    this.enCurso?.unsubscribe();
    if (this.reloj) clearTimeout(this.reloj);
    this.error.set(null);
    this.enCurso = this.api.detenida(this.folio(), this.sucursal()).pipe(timeout(TOPE.lectura)).subscribe({
      next: (o) => {
        if (o.estado === 'completada') { this.yaEntro.emit(); return; }
        this.orden.set(o);
        if (o.motivo === 'por_escribir') this.reloj = setTimeout(() => this.cargar(), ESPERA_A_KEPLER_MS);
      },
      // Lo que ya se ve se queda: sólo se dice si no hay nada a la vista.
      error: (e: unknown) => { if (!this.orden()) this.error.set(motivoHttp(e as ErrorHttpLike, 'cargar la orden')); else if (this.orden()?.motivo === 'por_escribir') this.reloj = setTimeout(() => this.cargar(), ESPERA_A_KEPLER_MS); },
    });
  }

  atras(): void { if (this.lista()) this.lista.set(null); else this.volver.emit(); }

  elegir(r: RespuestaDeLaMercancia): void {
    if (r !== this.respuesta()) this.llave = uuidV4();
    this.respuesta.set(r);
  }

  async contestar(): Promise<void> {
    const [o, respuesta] = [this.orden(), this.respuesta()];
    if (!o || !respuesta || this.contestando()) return;
    this.contestando.set(true);
    this.errorAlContestar.set(null);
    try {
      const r = await firstValueFrom(this.api.mismaMercancia(o.folio, { sucursal: this.sucursal(), respuesta, request_key: this.llave }));
      this.eraCerrada.set(!!o.cerrada);
      this.hecho.set(r);
      this.resuelta.emit();
    } catch (e) {
      this.errorAlContestar.set(motivoHttp(e as ErrorHttpLike, 'guardar tu respuesta'));
    } finally {
      this.contestando.set(false);
    }
  }

  verLos(n: number): string { return n === 1 ? 'Ver el producto' : `Ver los ${n} productos`; }
  enLaTabla(n: number, p: ProductoQueYaEntro): string { return this.unaUnidad() ? n.toLocaleString('es-MX', { maximumFractionDigits: 3 }) : enUnidades(n, p.unidad_base); }

  /** «1 caja de 100 + 7 sueltos · en Kepler 170 · entró con la OC 0001169 · esta orden no lo pide». */
  comoSeEscaneo(p: ProductoQueYaEntro): string {
    const e = p.escaneado;
    const cajas = e?.cajas ? `${cajasEnPalabras(e.cajas)}${e.por_caja ? ` de ${e.por_caja}` : ''}` : '';
    return [
      e ? [cajas, e.sueltas ? sueltosEnPalabras(e.sueltas, p.unidad_base) : ''].filter(Boolean).join(' + ') : '',
      e && e.base !== p.en_kepler ? `en Kepler ${p.en_kepler.toLocaleString('es-MX', { maximumFractionDigits: 3 })}` : '',
      `entró con la OC ${p.oc}`,
      p.repetido_en && p.repetido_en !== p.oc ? `también escaneado en la OC ${p.repetido_en}` : '',
      p.fuera_de_oc ? 'esta orden no lo pide' : '',
    ].filter(Boolean).join(' · ');
  }

  /** «59 cajas y 288 paquetes sueltos». */
  private cuanto(ps: readonly ProductoQueYaEntro[]): string {
    const cajas = ps.reduce((a, p) => a + p.escaneado!.cajas, 0);
    const con = ps.filter((p) => p.escaneado!.sueltas);
    const sueltas = con.reduce((a, p) => a + p.escaneado!.sueltas, 0);
    const u = new Set(con.map((p) => p.unidad_base));
    const [una] = u;
    const sueltos = !sueltas ? '' : u.size === 1 ? `${enUnidades(sueltas, una)} ${sueltosEnPalabras(sueltas, una).replace(/^\S+ /, '')}` : cuantos(sueltas, 'suelto', 'sueltos');
    return [cajas ? cajasEnPalabras(cajas) : '', sueltos].filter(Boolean).join(' y ') || avanceEnPalabras(this.orden()?.avance) || 'nada';
  }
}
