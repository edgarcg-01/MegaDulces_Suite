import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { timeout, type Subscription } from 'rxjs';
import { cantidadEnPalabras, type DiferenciaConLoPedido, type OrdenDeEntradaDetalle, type OtraDelProveedor, type ProductoDeLaEntrada } from '@megadulces/contracts';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { motivoHttp, type ErrorHttpLike } from '../../shared/http-motivo';
import { TOPE } from '../anden-offline';
import { ESTILOS_DE_RECIBIR } from '../estilos-de-recibir';
import {
  NOMBRE_DEL_ESTADO, avanceEnPalabras, cajasEnPalabras, cajasPedidasYLlegadas, comoLlego, cuandoFue, diasDesde, enUnidades, fechaCorta, haceDias, mesDeCaducidad,
  motivoEnPalabras, productosEnPalabras, proveedorCorto, queSigue, type AlAbrir,
} from '../ordenes-del-control';
import { AndenAvisarCamionComponent } from './anden-avisar-camion.component';
import { AndenDocumentoComponent, type DocumentoPorVer } from './anden-documento.component';
import { AndenTituloComponent } from './anden-titulo.component';

/**
 * `[PQ.112.23]` **Una compra que ya entró, o que se canceló** (DR46, Edgar 2026-12-31): si llegó completa contra lo pedido, sus folios —que
 * se abren—, qué entró con su caducidad y qué sigue. Sin precios.
 *
 *  · Al cerrar una recepción se llega aquí: dice qué se acaba de hacer y ofrece «Recibir otra».
 *  · De una cancelada: que no se reciba, y las otras del mismo proveedor, porque el camión ya está enfrente.
 */
@Component({
  selector: 'app-anden-orden-hecha',
  standalone: true,
  imports: [ButtonModule, AndenAvisarCamionComponent, AndenDocumentoComponent, AndenTituloComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rc-pila">
      <app-anden-titulo [a]="volverA()" [titulo]="nombre()" [sub]="sub()" (volver)="volver.emit()" />
      @if (error(); as e) {
        <div class="rc-error" role="alert"><p>No se pudo cargar la orden</p><p>{{ e }}</p><button pButton type="button" class="rc-bt" severity="secondary" [outlined]="true" (click)="cargar()">Reintentar</button></div>
      } @else if (orden(); as o) {
        @if (o.estado === 'cancelada') {
          <div class="rc-caja">
            <p class="rc-gde rc-mal"><i class="pi pi-ban" aria-hidden="true"></i>No la recibas: está cancelada</p>
            <p>{{ comoSeCancelo() }}</p>
            @if (o.recibio.length) { <p><b>{{ o.recibio.join(', ') }} ya había escaneado mercancía aquí.</b></p> }
            @if (sinGuardar()) { <p><b>Este equipo tiene productos escaneados sin guardar de esta orden.</b></p> }
          </div>
          @if (o.productos.length) {
            <div class="rc-h"><h3>Pedía <small>{{ productosEnPalabras(o.productos.length) }}</small></h3></div>
            <ul class="rc-lista">@for (p of o.productos; track p.sku) { <li class="rc-fila"><span class="rc-fila-t">{{ p.nombre || p.sku }}</span><span class="rc-fila-s">SKU {{ p.sku }}</span></li> }</ul>
          }
          @if (o.otras_del_proveedor?.length; as n) {
            <div class="rc-h"><h3>¿Llegó el camión? {{ n === 1 ? 'Hay otra' : 'Hay otras ' + n }} de este proveedor</h3></div>
            @for (x of o.otras_del_proveedor; track x.folio) {
              <article class="rc-caja" [attr.aria-label]="'OC ' + x.folio">
                <p class="oh-a"><b>OC {{ x.folio }}</b><b>{{ x.avance?.escaneados ? x.avance!.completos + ' de ' + productosEnPalabras(x.avance!.productos) : x.productos ? productosEnPalabras(x.productos) : 'Sin productos' }}</b></p>
                <div class="oh-b">
                  <p class="rc-s">{{ comoVa(x) }}<br>{{ x.trae.length ? x.trae.join(', ') : 'En Kepler no dice qué pide: pregunta a Compras' }}</p>
                  @if (x.productos) { @if (boton(x); as b) { <button pButton type="button" class="rc-bt" severity="secondary" [outlined]="true" (click)="irA(x.folio, b.va)">{{ b.boton }}</button> } }
                </div>
              </article>
            }
          }
          <app-anden-avisar-camion [sucursal]="sucursal()" [pregunta]="o.otras_del_proveedor?.length ? (o.otras_del_proveedor!.length === 1 ? '¿No es ésa?' : '¿No es ninguna de ésas?') : '¿Llegó el camión?'" />
        } @else {
          <div class="rc-caja">
            <p class="rc-gde"><i class="pi" [class.pi-check-circle]="cerreYo() || !llego().distinta" [class.pi-info-circle]="!cerreYo() && llego().distinta" aria-hidden="true"></i>{{ titular() }}</p>
            @if (resumen(); as r) { <p><b>{{ r.como }}</b> {{ r.cuanto }}</p> }
            @if (sinComparar(); as s) { <p>{{ s }}</p> }
            <p class="rc-s">{{ quienYCuando() }}</p>
          </div>
          @if (sinGuardar()) {
            <div class="rc-caja oh-b"><p><b>Este equipo tiene productos escaneados sin guardar de esta orden.</b></p><button pButton type="button" class="rc-bt" severity="secondary" [outlined]="true" (click)="abrir.emit(folio())">Seguir recibiendo</button></div>
          }

          <nav class="oh-fo" aria-label="Documentos de la compra">
            <div><button type="button" class="oh-doc" (click)="doc.set({ oc: folio(), clase: 'compra', folio: folio() })">OC<b>{{ o.folio }}</b></button></div>
            <i class="pi pi-chevron-right" aria-hidden="true"></i>
            <div>@for (v of o.vales; track v.folio) { <button type="button" class="oh-doc" (click)="doc.set({ oc: folio(), clase: 'vale', folio: v.folio })">Vale<b>{{ v.folio }}</b></button> } @empty { <span class="oh-doc">Vale<b>No tiene</b></span> }</div>
            <i class="pi pi-chevron-right" aria-hidden="true"></i>
            <div>@for (x of o.entradas; track x.folio) { <button type="button" class="oh-doc" (click)="doc.set({ oc: folio(), clase: 'entrada', folio: x.folio })">Entrada<b>{{ x.folio }}</b></button> } @empty { <span class="oh-doc">Entrada<b>No tiene</b></span> }</div>
          </nav>

          @if (llego().distinta) {
            @if (o.de_menos?.length) { <div class="rc-h"><h3>Llegó de menos <small>{{ cuantoDe(o.de_menos!) }}</small></h3></div><ul class="rc-lista">@for (d of o.de_menos; track d.sku) { <li class="rc-fila"><span class="rc-fila-t">{{ d.nombre || d.sku }}</span><span class="rc-fila-n">{{ deCuanto(d) }}</span><span class="rc-fila-s">{{ enElVale(d) }}</span></li> }</ul> }
            @if (o.de_mas?.length) { <div class="rc-h"><h3>Llegó de más <small>{{ cuantoDe(o.de_mas!) }}</small></h3></div><ul class="rc-lista">@for (d of o.de_mas; track d.sku) { <li class="rc-fila"><span class="rc-fila-t">{{ d.nombre || d.sku }}</span><span class="rc-fila-n">{{ deCuanto(d) }}</span><span class="rc-fila-s">{{ enElVale(d) }}</span></li> }</ul> }
          } @else {
            @if (!paraCompras()) { <button pButton type="button" class="rc-pr" (click)="otra.emit()">Recibir otra</button> }
          }

          @if (losDemas().length) {
            <div class="rc-h"><h3>{{ llego().distinta ? 'Llegó igual' : 'Lo que entró' }} <small>{{ notaDeLoQueEntro() }}</small></h3>
              @if (llego().distinta) { <button type="button" class="rc-lk" [attr.aria-expanded]="verIguales()" (click)="verIguales.set(!verIguales())">{{ verIguales() ? 'Ocultar' : losDemas().length === 1 ? 'Ver el producto' : 'Ver los ' + losDemas().length }}</button> }</div>
            @if (!llego().distinta || verIguales()) {
              <ul class="rc-lista">@for (p of losDemas(); track p.sku) { <li class="rc-fila"><span class="rc-fila-t">{{ p.nombre || p.sku }}</span><span class="rc-fila-n">{{ cantidad(p) }}</span><span class="rc-fila-s">{{ detalle(p) }}</span></li> }</ul>
            }
          }
          @if (llego().distinta && o.avisada && !paraCompras()) {
            <div class="rc-caja"><p><b>Compras ya tiene el aviso.</b> {{ queDecideCompras() }} A ti ya no te toca nada.</p></div>
          }
          @if (o.recibio.length && !paraCompras()) {
            <button pButton type="button" class="rc-pr" severity="secondary" [outlined]="true" (click)="abrir.emit(folio())">Reimprimir etiquetas</button>
          }
          @if (llego().distinta && !paraCompras()) { <div class="rc-pie"><button pButton type="button" class="rc-pr" (click)="otra.emit()">Recibir otra</button></div> }
        }
      } @else { <p class="rc-nota" role="status">Buscando la orden…</p> }
    </div>
    <app-anden-documento [sucursal]="sucursal()" [(doc)]="doc" />
  `,
  styles: [ESTILOS_DE_RECIBIR, `
    :host { display: block; max-width: 44rem; }
    .oh-a, .oh-b { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); }
    .rc-caja .oh-b p { min-width: 0; }
    .oh-fo { display: grid; grid-template-columns: 1fr 14px 1fr 14px 1fr; align-items: center; }
    .oh-fo > div { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
    .oh-fo > .pi { font-size: var(--fs-micro); color: var(--text-muted); text-align: center; }
    .oh-doc {
      display: block; min-height: 52px; padding: var(--sp-1); font: inherit; font-size: var(--fs-xs); line-height: 1.3; text-align: center; color: var(--text-muted);
      background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md);
    }
    .oh-doc b { display: block; font-size: var(--fs-body); font-weight: var(--fw-bold); color: var(--text-main); font-variant-numeric: tabular-nums; }
    button.oh-doc { cursor: pointer; }
    button.oh-doc b { text-decoration: underline; text-underline-offset: 3px; }
    button.oh-doc:hover { background: var(--overlay-hover); }
    button.oh-doc:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    span.oh-doc { border-style: dashed; padding-top: var(--sp-2); }
  `],
})
export class AndenOrdenHechaComponent {
  private readonly api = inject(RecepcionOcService);

  readonly folio = input.required<string>();
  readonly sucursal = input.required<string>();
  /** A dónde regresa el botón de arriba. */
  readonly volverA = input('Recibir compra');
  /** Este equipo tiene algo escaneado de esta orden sin guardar. */
  readonly sinGuardar = input(false);
  /** Quien mira la cerró: se le dice qué acaba de hacer. */
  readonly cerreYo = input(false);
  /** Se abrió desde la bandeja de Compras: ahí no se recibe ni se imprime. */
  readonly paraCompras = input(false);
  readonly volver = output<void>();
  /** Otra recepción: a la entrada de «Recibir compra». */
  readonly otra = output<void>();
  /** Abrir la recepción de esa orden: para terminarla o para sacar sus etiquetas. */
  readonly abrir = output<string>();
  /** Otra orden del proveedor, o ésta si todavía espera algo. */
  readonly verOtra = output<{ folio: string; como: 'hecha' | 'detenida' }>();

  readonly orden = signal<OrdenDeEntradaDetalle | null>(null);
  readonly error = signal<string | null>(null);
  readonly verIguales = signal(false);
  readonly doc = signal<DocumentoPorVer | null>(null);
  readonly productosEnPalabras = productosEnPalabras;
  private enCurso: Subscription | null = null;

  readonly nombre = computed(() => { const o = this.orden(); return o ? proveedorCorto(o.proveedor_nombre) : `Orden ${this.folio()}`; });
  readonly sub = computed(() => { const o = this.orden(); return o ? `OC ${o.folio}${o.estado === 'cancelada' ? ` · pedida ${haceDias(diasDesde(o.doc_date))}` : ''}` : null; });
  readonly llego = computed(() => comoLlego(this.orden()?.contra_lo_pedido));
  readonly titular = computed(() => (this.cerreYo() ? 'Cerraste la recepción' : this.llego().distinta ? 'Llegó distinta a lo pedido' : 'Ya entró a Kepler'));
  private readonly cajas = computed(() => { const o = this.orden(); return o ? cajasPedidasYLlegadas(o) : null; });

  /** «Llegó completa: 9 de 9 productos, 248 de 248 cajas.» */
  readonly resumen = computed<{ como: string; cuanto: string } | null>(() => {
    const c = this.orden()?.contra_lo_pedido;
    if (!c) return null;
    const cajas = this.cajas();
    const productos = `${c.llegaron} de ${productosEnPalabras(c.pedidos)}`;
    if (!this.llego().distinta) return c.sin_comparar ? { como: `${productos}.`, cuanto: '' } : { como: 'Llegó completa:', cuanto: `${productos}${cajas ? `, ${cajas.llegadas} de ${cajasEnPalabras(cajas.pedidas)}` : ''}.` };
    const como = this.cerreYo() ? `${this.llego().texto}:` : '';
    const frase = cajas ? `${cajas.pedidas === 1 ? 'Se pidió' : 'Se pidieron'} ${cajasEnPalabras(cajas.pedidas)} y ${cajas.llegadas === 1 ? 'llegó' : 'llegaron'} ${cajas.llegadas}.` : `De ${productosEnPalabras(c.pedidos)}, ${c.llegaron} ${c.llegaron === 1 ? 'llegó' : 'llegaron'} con lo pedido o más.`;
    return { como, cuanto: como ? frase.charAt(0).toLowerCase() + frase.slice(1) : frase };
  });
  readonly sinComparar = computed(() => { const n = this.orden()?.contra_lo_pedido?.sin_comparar; return n ? `${n === 1 ? '1 producto no se pudo' : `${n} productos no se pudieron`} comparar con lo pedido.` : null; });
  readonly quienYCuando = computed(() => {
    const o = this.orden();
    if (!o) return '';
    const nada = this.llego().distinta || this.sinGuardar() ? '' : ' y no falta nada';
    if (o.cerrada) { const c = cuandoFue(o.cerrada.at); return `${this.cerreYo() ? c.charAt(0).toUpperCase() + c.slice(1) : `La cerró ${o.cerrada.por} ${c}`}. Ya entró a Kepler${nada}.`; }
    const e = o.entradas.at(-1);
    return e ? `Se capturó en Kepler el ${fechaCorta(e.fecha)}${o.recibio.length ? `; aquí la escaneó ${o.recibio.join(', ')}` : ', sin escanearla aquí'}.` : '';
  });

  /** Lo que llegó como se pidió; si nada llegó distinto, todo. */
  readonly losDemas = computed<ProductoDeLaEntrada[]>(() => {
    const o = this.orden();
    const distintos = new Set([...(o?.de_menos ?? []), ...(o?.de_mas ?? [])].map((d) => d.sku));
    return (o?.productos ?? []).filter((p) => !distintos.has(p.sku));
  });
  /** Si todo caduca igual se dice una vez, no en cada producto. */
  private readonly unaCaducidad = computed(() => {
    const ps = this.losDemas();
    const c = new Set(ps.flatMap((p) => p.caducidades.map((x) => x.caducidad)));
    return ps.length > 0 && ps.every((p) => p.caducidades.length) && c.size === 1 ? [...c][0] : undefined;
  });
  readonly notaDeLoQueEntro = computed(() => {
    const ps = this.losDemas();
    const cajas = ps.reduce((a, p) => a + (p.cantidad && p.cantidad.kilos == null && !p.cantidad.sueltas ? p.cantidad.cajas : NaN), 0);
    const caduca = this.unaCaducidad();
    return [
      this.llego().distinta ? `${productosEnPalabras(ps.length)}${cajas ? `, ${cajasEnPalabras(cajas)}` : ''}` : '',
      caduca === undefined ? (this.orden()?.recibio.length ? '' : 'sin caducidades: no se escaneó aquí') : caduca ? `todo caduca en ${mesDeCaducidad(caduca)}` : 'nada caduca',
    ].filter(Boolean).join(' · ');
  });

  readonly queDecideCompras = computed(() => {
    const o = this.orden();
    const [menos, mas] = [o?.de_menos ?? [], o?.de_mas ?? []];
    const cuanto = (ds: DiferenciaConLoPedido[]): string => { const n = this.enCajas(ds); return n == null ? 'lo que' : `${n === 1 ? 'la caja que' : `las ${n} cajas que`}`; };
    const partes = [menos.length ? `si vuelve a pedir ${cuanto(menos)} ${this.enCajas(menos) === 1 || this.enCajas(menos) == null ? 'faltó' : 'faltaron'}` : '', mas.length ? `si se ${this.enCajas(mas) === 1 || this.enCajas(mas) == null ? 'queda' : 'quedan'} ${cuanto(mas)} ${this.enCajas(mas) === 1 || this.enCajas(mas) == null ? 'llegó' : 'llegaron'} de más` : ''];
    return `Compras decide ${partes.filter(Boolean).join(' y ')}.`;
  });

  /** «Se canceló en Kepler ayer a las 14:00. No tuvo vale ni entrada, y Kepler ya no dice qué pedía.» */
  readonly comoSeCancelo = computed(() => {
    const o = this.orden();
    if (!o) return '';
    const [d, h] = (o.cancelada_at ?? '').split(' ');
    const n = d ? diasDesde(d) : 0;
    const cuando = d ? ` ${n <= 1 ? haceDias(n) : `el ${fechaCorta(d)}`}${h ? ` a las ${h}` : ''}` : '';
    const nada = !o.vales.length && !o.entradas.length ? 'No tuvo vale ni entrada' : '';
    const que = o.productos.length ? '' : 'Kepler ya no dice qué pedía';
    return `Se canceló en Kepler${cuando}.${nada || que ? ` ${[nada, que].filter(Boolean).join(', y ')}.` : ''}`;
  });

  constructor() {
    effect(() => { this.folio(); this.sucursal(); untracked(() => this.cargar()); });
    inject(DestroyRef).onDestroy(() => this.enCurso?.unsubscribe());
  }

  cargar(): void {
    this.enCurso?.unsubscribe();
    this.error.set(null);
    this.orden.set(null);
    this.verIguales.set(false);
    this.enCurso = this.api.entrada(this.folio(), this.sucursal()).pipe(timeout(TOPE.lectura)).subscribe({
      // Se cerró y todavía le falta su vale o su entrada: eso se ve en la otra pantalla.
      next: (o) => { if (o.estado === 'detenida') this.verOtra.emit({ folio: o.folio, como: 'detenida' }); else this.orden.set(o); },
      error: (e: unknown) => this.error.set(motivoHttp(e as ErrorHttpLike, 'cargar la orden')),
    });
  }

  boton(x: OtraDelProveedor): { va: AlAbrir; boton: string } { return queSigue({ estado: x.estado, motivo: x.motivo ?? null, avance: x.avance }); }
  irA(folio: string, va: AlAbrir): void { if (va === 'recibir') this.abrir.emit(folio); else this.verOtra.emit({ folio, como: va }); }
  comoVa(x: OtraDelProveedor): string {
    const pasa = x.motivo === 'cambiar_de_orden' || x.motivo === 'entro_con_otra' || x.motivo === 'espera_a_otra';
    if (pasa) return `${NOMBRE_DEL_ESTADO[x.estado]} · ${motivoEnPalabras({ estado: x.estado, motivo: x.motivo ?? null, le_toca: null, avance: x.avance, con: x.con ?? [], vale: null, avisada: false })}`;
    return `${NOMBRE_DEL_ESTADO[x.estado]} · ${avanceEnPalabras(x.avance)?.replace(/[;.].*$/, '').toLowerCase() ?? `pedida ${haceDias(x.dias)}`}`; }

  /** En cajas si la ficha lo permite; si no, en su unidad. */
  cantidad(p: ProductoDeLaEntrada): string { return p.cantidad ? cantidadEnPalabras(p.cantidad, p.unidad_base) : p.base == null ? '' : enUnidades(p.base, p.unidad_base); }

  /** «100 paquetes, 10 por caja · caduca en jun 2027». */
  detalle(p: ProductoDeLaEntrada): string {
    const porCaja = p.base && p.cantidad?.cajas && !p.cantidad.sueltas ? p.base / p.cantidad.cajas : 0;
    const cuanto = p.base != null && p.cantidad?.cajas ? `${enUnidades(p.base, p.unidad_base)}${porCaja && Number.isInteger(porCaja) ? `, ${porCaja} por caja` : ''}` : '';
    const caduca = this.unaCaducidad() !== undefined ? '' : p.caducidades.length === 1 ? (p.caducidades[0].caducidad ? `caduca en ${mesDeCaducidad(p.caducidades[0].caducidad)}` : 'no caduca')
      : p.caducidades.map((c) => `${cajasEnPalabras(c.cajas)} ${mesDeCaducidad(c.caducidad)}`).join(', ');
    return [cuanto, caduca].filter(Boolean).join(' · ') || `SKU ${p.sku}`;
  }

  /** «21 de 10 cajas», «0 de 348 piezas». */
  deCuanto(d: DiferenciaConLoPedido): string {
    const enteras = [d.pedido_en, d.llego_en].every((c) => c && c.kilos == null && !c.sueltas);
    return enteras ? `${d.llego_en!.cajas} de ${cajasEnPalabras(d.pedido_en!.cajas)}` : `${d.llego.toLocaleString('es-MX', { maximumFractionDigits: 3 })} de ${enUnidades(d.pedido, d.unidad_base)}`;
  }
  enElVale(d: DiferenciaConLoPedido): string {
    const caduca = this.orden()?.productos.find((p) => p.sku === d.sku)?.caducidades ?? [];
    const vale = d.en_vale == null ? 'No viene en el vale' : d.en_vale === d.llego ? 'El vale trae lo mismo que llegó' : `El vale trae ${enUnidades(d.en_vale, d.unidad_base)}`;
    return [d.pedido ? '' : 'No se pidió', vale, caduca.length ? caduca.map((c) => (c.caducidad ? `caduca en ${mesDeCaducidad(c.caducidad)}` : 'no caduca')).join(', ') : ''].filter(Boolean).join(' · ');
  }
  /** «3 productos, 34 cajas». */
  cuantoDe(ds: DiferenciaConLoPedido[]): string { const n = this.enCajas(ds); return `${productosEnPalabras(ds.length)}${n == null ? '' : `, ${cajasEnPalabras(n)}`}`; }

  /** La diferencia, en cajas. `null` si alguna no se cuenta en cajas completas. */
  private enCajas(ds: readonly DiferenciaConLoPedido[]): number | null {
    let n = 0;
    for (const d of ds) {
      if (![d.pedido_en, d.llego_en].every((c) => c && c.kilos == null && !c.sueltas)) return null;
      n += Math.abs(d.pedido_en!.cajas - d.llego_en!.cajas);
    }
    return n;
  }
}
