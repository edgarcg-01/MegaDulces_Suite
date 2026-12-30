import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { cantidadEnPalabras } from '@megadulces/contracts';
import { cantidadLeida, contraLoQueFalta, conVale, leidasSinVale, textoDelProductoEnVale, type RespuestaDeRevision } from '../cantidad-del-vale';
import { cabeOtraFecha, cajasARegistrar, cajasPorConfirmar, mesEnEtiqueta, porFecha, rotuloSueltas, textoCaja, vaPorKilo, type ProductoEnCurso } from '../recibir-oc';
import { CantidadTactilComponent, TeclasTactilesComponent } from './cantidad-tactil.component';
import { MesTactilComponent } from './mes-tactil.component';

export type CampoDeCantidad = 'total' | 'sueltas' | 'kilos';
/** Qué cantidad se está escribiendo; `fecha`: cuántas cajas son de la primera caducidad. */
export type TeclasDe = CampoDeCantidad | 'fecha';
/** Qué sigue al decir cuántas cajas llegaron: se estaba guardando, o se iban a repartir en dos fechas. */
export type TrasLaPregunta = 'guardar' | 'fecha';
/** Lo que la persona tocó. Qué hace cada cosa lo decide la pantalla, que es la dueña del producto. */
export type ToqueEnProducto =
  | { que: 'paso'; campo: CampoDeCantidad; d: 1 | -1 }
  | { que: 'escribir'; valor: string }
  | { que: 'teclas'; de: TeclasDe | null }
  | { que: 'mes'; mes: string | null }
  | { que: 'cuantas'; leidas: boolean }
  | { que: 'revision'; cual: RespuestaDeRevision }
  | { que: 'fechas'; cambiar: boolean }
  | { que: 'una-fecha' | 'guardar' | 'descartar' | 'seguir' | 'lista' };

/**
 * `[PQ.112.13]` El producto que se recibe, en el equipo de mano (Edgar, 2026-12-29: «trabajar visualizando toda la información sin
 * necesidad de clic y scroll»). Cabe entero en la pantalla de la PDA: qué es, cuánto trae el vale, cuántas llegaron, su
 * caducidad y guardar. Lo normal son dos toques: el mes y «Guardar».
 *
 * Una sola zona cambia según lo que falta: los meses, las teclas de la cantidad o una pregunta. Ningún botón toma el foco: se
 * queda en el escaneo, así que la pistola siempre está lista.
 */
@Component({
  selector: 'app-producto-tactil',
  standalone: true,
  imports: [ButtonModule, CantidadTactilComponent, MesTactilComponent, TeclasTactilesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let x = p();
    <section class="pt" aria-labelledby="pt-t" [attr.inert]="guardando() ? '' : null" (mousedown)="$event.preventDefault()">
      <div>
        <h3 id="pt-t" class="pt-t">{{ x.nombre || x.sku }}</h3>
        <p class="pt-s">{{ linea() }}</p>
        @if (enElVale(); as v) { <p class="pt-m">{{ v }}</p> }
        @if (x.fuera_de_oc) { <p class="pt-m"><i class="pi pi-info-circle" aria-hidden="true"></i> No viene en esta orden: se marca</p> }
        @if (x.liga_pendiente) { <p class="pt-m"><i class="pi pi-clock" aria-hidden="true"></i> Código ligado, pendiente de Compras</p> }
        @if (aviso(); as a) { <p class="pt-m" role="status"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ a }}</p> }
        @if (x.solo_piezas && !porKilo()) { <p class="pt-s">Kepler no dice cuánto trae su caja: no lleva etiqueta.</p> }
      </div>

      @if (porKilo()) {
        <app-cantidad-tactil etiqueta="Kilos que llegaron" [valor]="x.kilos" [abierto]="teclas() === 'kilos'" (alternar)="abrir('kilos')" (paso)="paso('kilos', $event)" />
      } @else {
        @if (!x.solo_piezas) {
          <app-cantidad-tactil etiqueta="Cajas que llegaron" [valor]="cajas()" [abierto]="teclas() === 'total'" (alternar)="abrir('total')" (paso)="paso('total', $event)" />
        }
        @if (x.solo_piezas || conSueltas()) {
          <app-cantidad-tactil [etiqueta]="rotuloSueltas(x)" [valor]="'' + (x.sueltas ?? '')" [abierto]="teclas() === 'sueltas'" (alternar)="abrir('sueltas')" (paso)="paso('sueltas', $event)" />
        }
      }
      @if (contraLoQueFalta(x); as c) { <p class="pt-m">{{ c }}</p> }
      @if (porLaPistola(); as l) { <p class="pt-s">{{ l }}</p> }
      @if (repartidas(); as r) { <p class="pt-m">{{ r }}</p> }

      @if (descartando()) {
        <div class="pt-q" role="alertdialog" aria-label="Descartar este producto">
          <p>Lo de este producto se pierde.</p>
          <button type="button" class="pt-b" (click)="toque.emit({ que: 'descartar' })">Descartar</button>
          <button type="button" class="pt-b" (click)="toque.emit({ que: 'seguir' })">Seguir aquí</button>
        </div>
      } @else if (teclas()) {
        <!-- Se abrieron a propósito: van antes que cualquier pregunta, y la que siga sale al terminar de escribir. -->
        @if (teclas() === 'fecha') { <p class="pt-m">¿Cuántas cajas son {{ textoMes(x.mesPropuesto) }}? {{ escrito() || '—' }}</p> }
        <app-teclas-tactiles [valor]="escrito()" [decimal]="teclas() === 'kilos'" [de]="x.llave + teclas()"
          (cambio)="toque.emit({ que: 'escribir', valor: $event })" (listo)="toque.emit({ que: 'teclas', de: null })" />
      } @else if (x.revisar) {
        <div class="pt-q" role="group" aria-label="Cuántas llegaron">
          @if (leidasSinVale(x); as n) { <p>Pasaste <b>{{ enCajas(n) }}</b> por la pistola. ¿Cuántas llegaron?</p> } @else { <p>¿Cuántas llegaron?</p> }
          @if (conVale(x)) { <button type="button" class="pt-b" (click)="toque.emit({ que: 'revision', cual: 'falta' })">{{ loQueFalta() }}</button> }
          <button type="button" class="pt-b" (click)="toque.emit({ que: 'revision', cual: 'puesta' })">{{ puesta() }}{{ x.vale && !conVale(x) ? ' más' : '' }}</button>
          @if (leidasSinVale(x)) { <button type="button" class="pt-b" (click)="toque.emit({ que: 'revision', cual: 'leidas' })">{{ cantidadLeida(x) }}</button> }
        </div>
      } @else if (preguntaCuantas()) {
        <div class="pt-q" role="group" aria-label="Cuántas cajas llegaron">
          <p>Pasaste <b>{{ enCajas(x.escaneadas ?? 0) }}</b> por la pistola. ¿Cuántas llegaron?</p>
          <button type="button" class="pt-b" (click)="toque.emit({ que: 'cuantas', leidas: false })">{{ verbo() }}{{ puesta() }}</button>
          <button type="button" class="pt-b" (click)="toque.emit({ que: 'cuantas', leidas: true })">{{ verbo() }}{{ cantidadLeida(x) }}</button>
        </div>
      } @else if (cajasPorConfirmar(x)) {
        <div class="pt-q" role="group" aria-label="Fecha de las cajas ya escaneadas">
          <p>{{ enCajas(cajasPorConfirmar(x)) }} ya {{ cajasPorConfirmar(x) === 1 ? 'decía' : 'decían' }} <b>{{ porConfirmar() }}</b>.</p>
          <button type="button" class="pt-b" (click)="toque.emit({ que: 'fechas', cambiar: true })">Cambiar a {{ textoMes(x.mesPropuesto) }}</button>
          <button type="button" class="pt-b" (click)="toque.emit({ que: 'fechas', cambiar: false })">Dejar {{ porConfirmar() }}</button>
        </div>
      } @else if (pideMes()) {
        <app-mes-tactil [mes]="mes()" [etiqueta]="x.cajas.length && conVale(x) ? 'Caducidad de las demás' : 'Caducidad'" [de]="x.llave + x.cajas.length" (anotado)="toque.emit({ que: 'mes', mes: $event })" />
      }

      <!-- Pegado abajo: con un nombre largo, lo suelto y un error a la vez, «Guardar» se sigue viendo entero. -->
      <div class="pt-pie">
        @if (error(); as e) { <p class="pt-e" role="alert">{{ e }}</p> }
        @if (!descartando() && (teclas() || (!x.revisar && !preguntaCuantas()))) {
          @if (motivo(); as m) {
            <p class="pt-falta">{{ m }}</p>
          } @else {
            <button pButton type="button" class="pt-g" [loading]="guardando()" [disabled]="guardando() || leyendo()" (click)="toque.emit({ que: 'guardar' })">{{ boton() }}</button>
          }
        }
      </div>
      <div class="pt-mas">
        @if (otros()) { <button type="button" class="pt-t2" (click)="toque.emit({ que: 'lista' })">{{ otros() }} sin guardar</button> }
        @if (x.cajas.length && conVale(x)) {
          <button type="button" class="pt-t2" (click)="toque.emit({ que: 'una-fecha' })">Una sola fecha</button>
        }
        @if (cabeOtraFecha(x) && teclas() !== 'fecha') {
          <button type="button" class="pt-t2" (click)="toque.emit({ que: 'teclas', de: 'fecha' })">Otra fecha</button>
        }
        @if (!porKilo() && !x.solo_piezas && !conSueltas()) {
          <button type="button" class="pt-t2" (click)="toque.emit({ que: 'teclas', de: 'sueltas' })">{{ rotuloSueltas(x) }}</button>
        }
        <button type="button" class="pt-t2" (click)="toque.emit({ que: 'descartar' })">Descartar</button>
      </div>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .pt { display: flex; flex-direction: column; gap: var(--sp-2); }
    .pt p { margin: 0; }
    .pt-t { margin: 0; font-size: var(--fs-h2); line-height: 1.2; font-weight: var(--fw-black); overflow-wrap: anywhere; }
    .pt-s { font-size: var(--fs-sm); color: var(--text-muted); }
    .pt-m { font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--text-main); }
    .pt-e { font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--bad-fg); }
    .pt-q { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3); border: 2px solid var(--text-main); border-radius: var(--r-md); background: var(--card-bg); }
    .pt-q p { font-size: var(--fs-body); }
    .pt-b, .pt-t2 { min-height: 44px; font: inherit; cursor: pointer; touch-action: manipulation; color: var(--text-main); }
    .pt-b { min-height: 52px; font-weight: var(--fw-bold); background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .pt-t2 { padding: 0 var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); background: none; border: 0; text-decoration: underline; }
    .pt-b:focus-visible, .pt-t2:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    .pt .pt-falta {
      display: flex; align-items: center; justify-content: center; min-height: 52px; font-size: var(--fs-body); font-weight: var(--fw-bold);
      color: var(--text-main); border: 1px dashed var(--border-color); border-radius: var(--r-md);
    }
    .pt-g { width: 100%; min-height: 52px; justify-content: center; font-size: var(--fs-body); }
    .pt-pie { position: sticky; bottom: 0; display: flex; flex-direction: column; gap: var(--sp-2); background: var(--surface-layout); }
    .pt-pie:empty { display: none; }
    .pt-mas { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 var(--sp-2); }
  `],
})
export class ProductoTactilComponent {
  readonly p = input.required<ProductoEnCurso>();
  /** La caducidad que se propone: la de las cajas que aún no tienen la suya. */
  readonly mes = input.required<string | null | undefined>();
  readonly pideMes = input(false);
  readonly conSueltas = input(false);
  readonly teclas = input<TeclasDe | null>(null);
  /** Cuántas cajas lleva escritas para la primera fecha. */
  readonly deLaPrimera = input('');
  readonly preguntaCuantas = input<TrasLaPregunta | null>(null);
  /** Contestar guarda sólo si se estaba guardando: el botón no promete otra cosa. */
  readonly verbo = computed(() => (this.preguntaCuantas() === 'guardar' ? 'Guardar ' : ''));
  readonly descartando = input(false);
  readonly guardando = input(false);
  readonly leyendo = input(false);
  /** Qué falta para guardar: se lee en el lugar del botón mientras no se puede. */
  readonly motivo = input<string | null>(null);
  readonly boton = input.required<string>();
  readonly aviso = input<string | null>(null);
  readonly error = input<string | null>(null);
  /** Otros productos empezados y sin guardar. */
  readonly otros = input(0);
  readonly toque = output<ToqueEnProducto>();

  readonly rotuloSueltas = rotuloSueltas;
  readonly contraLoQueFalta = contraLoQueFalta;
  readonly cantidadLeida = cantidadLeida;
  readonly leidasSinVale = leidasSinVale;
  readonly conVale = conVale;
  readonly cajasPorConfirmar = cajasPorConfirmar;
  readonly cabeOtraFecha = cabeOtraFecha;
  readonly porKilo = computed(() => vaPorKilo(this.p()));
  readonly cajas = computed(() => String(this.p().totalTecleado ?? cajasARegistrar(this.p())));
  readonly escrito = computed(() => {
    const p = this.p();
    const t = this.teclas();
    return t === 'fecha' ? this.deLaPrimera() : t === 'kilos' ? p.kilos : t === 'sueltas' ? String(p.sueltas ?? '') : this.cajas() === '0' ? '' : this.cajas();
  });
  readonly linea = computed(() => [`SKU ${this.p().sku}`, textoCaja(this.p().caja, this.p().unidad_base)].filter(Boolean).join(' · '));
  readonly enElVale = computed(() => {
    const p = this.p();
    if (!p.vale) return null;
    const t = textoDelProductoEnVale(p.vale, p.unidad_base);
    const trae = t.trae.replace('Vale:', `Vale ${p.vale.folio}:`);
    return t.completo ? `${trae} · ya se recibió completo` : [trae, t.falta].filter(Boolean).join(' · ');
  });
  readonly loQueFalta = computed(() => cantidadEnPalabras(this.p().vale!.falta, this.p().unidad_base));
  readonly puesta = computed(() => {
    const p = this.p();
    return vaPorKilo(p) ? `${p.kilos} kg` : cantidadEnPalabras({ cajas: p.totalTecleado ?? cajasARegistrar(p), sueltas: p.sueltas ?? 0, kilos: null }, p.unidad_base);
  });
  /** Con la cantidad del vale, la caja que pasa no la mueve: aquí se ve que sí se leyó. */
  readonly porLaPistola = computed(() => {
    const p = this.p();
    const n = p.escaneadas ?? 0;
    return conVale(p) && !p.solo_piezas && !vaPorKilo(p) && n >= 2 && !this.preguntaCuantas() ? `${this.enCajas(n)} por la pistola` : null;
  });
  /** Con dos fechas, cuántas cajas lleva cada una. */
  readonly repartidas = computed(() => {
    const g = porFecha(this.p());
    return g.length < 2 ? null : g.map((x) => (x.mes === undefined ? `faltan ${x.cajas}` : `${this.enCajas(x.cajas)} ${this.textoMes(x.mes)}`)).join(' · ');
  });
  readonly porConfirmar = computed(() => {
    const p = this.p();
    return (p.porConfirmar ?? []).filter((f) => p.cajas.some((c) => c.mes === f)).map((f) => this.textoMes(f)).join(' o ');
  });

  enCajas(n: number): string {
    return cantidadEnPalabras({ cajas: n, sueltas: 0, kilos: null }, null);
  }

  textoMes(mes: string | null | undefined): string {
    return mes === undefined ? 'sin fecha' : mes === null ? 'sin caducidad' : mesEnEtiqueta(mes) ?? '—';
  }

  abrir(de: CampoDeCantidad): void {
    this.toque.emit({ que: 'teclas', de: this.teclas() === de ? null : de });
  }

  paso(campo: CampoDeCantidad, d: 1 | -1): void {
    this.toque.emit({ que: 'paso', campo, d });
  }
}
