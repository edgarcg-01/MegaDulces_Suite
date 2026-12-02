import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, output, signal, untracked, viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { InputTextModule } from 'primeng/inputtext';
import type { LabelPaper, LocationZone, WarehouseLocationRow } from '@megadulces/contracts';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { printIsolated } from '../../../shared/util/print-isolated';
import { recordarRollo, rolloRecordado } from '../shared/almacen-preferido';
import {
  MEDIDA_MAX,
  MEDIDA_MIN,
  PAPELES_ETIQUETA,
  anaquelesDeZona,
  cssEtiquetasNivel,
  etiquetasAImprimir,
  etiquetasNivelHtml,
  medidaDeRollo,
  paginaEtiquetasNivel,
  type AnaquelParaEtiquetar,
  type MedidaEtiqueta,
} from '../shared/etiqueta-nivel';

/** Lo que se sabe de lo ya impreso: cargando, medido (con los niveles) o no medido (con su motivo). */
type Impresas =
  | { estado: 'cargando' }
  | { estado: 'medido'; ids: Set<string> }
  | { estado: 'no_medido'; motivo: string };

/** Cuántas etiquetas se muestran en la vista previa del rollo (la hoja carta se muestra entera). */
const PREVIA_ROLLO = 4;

/**
 * ⭐ `[ICR.Z.P2]` **Imprimir etiquetas de nivel** (`/almacen/ubicaciones` › Imprimir etiquetas).
 *
 * El conteo nuevo exige una etiqueta con código de barras en cada nivel de cada anaquel (`TC061`,
 * `TC062`…): el contador la escanea para decir en qué nivel está. Esta pieza responde UNA pregunta:
 * *¿qué etiquetas me faltan imprimir, y en qué papel?*
 *
 * Orden (para quien no tiene capacitación, en el piso, con prisa): zona → anaqueles → «sólo las que
 * faltan» → papel → el botón con la cuenta. La vista previa es el MISMO documento que se imprime.
 * Al cerrar el diálogo de impresión se anota qué salió (quién, cuándo, cuáles): de ahí sale «las que faltan».
 */
@Component({
  selector: 'app-ubicaciones-etiquetas-nivel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, CheckboxModule, InputTextModule, SegmentedComponent],
  template: `
    <section class="en-panel" aria-labelledby="en-h">
      <div class="en-head">
        <h3 id="en-h">Etiquetas de nivel · {{ warehouse().name }}</h3>
        <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="cerrar.emit()"><span class="p-button-label">Cerrar</span></button>
      </div>
      <p class="en-sub">Una etiqueta por nivel. El contador la escanea para decir en qué nivel está.</p>

      <div class="en-paso">
        <span class="en-l" id="en-l-zona">1 · Zona</span>
        <app-segmented [options]="zonas()" [value]="zona()" (valueChange)="pickZona($any($event))" ariaLabel="Zona" />
      </div>

      <div class="en-paso">
        <span class="en-l" id="en-l-rack">2 · Anaqueles</span>
        @if (anaqueles().length) {
          @if (pasillos().length > 2) {
            <app-segmented [options]="pasillos()" [value]="pasillo()" (valueChange)="pasillo.set($any($event))" ariaLabel="Pasillo" />
          }
          <div class="en-racks" role="group" aria-labelledby="en-l-rack">
            @for (a of visibles(); track a.clave) {
              <button type="button" class="en-rack" [class.en-rack-on]="seleccion().has(a.clave)" [attr.aria-pressed]="seleccion().has(a.clave)" [attr.aria-label]="a.clave + ', ' + estadoDe(a)" (click)="toggle(a.clave)">
                <span class="en-rack-k mono">@if (seleccion().has(a.clave)) { <i class="pi pi-check" aria-hidden="true"></i> }{{ a.clave }}</span>
                <span class="en-rack-s">{{ estadoDe(a) }}</span>
              </button>
            }
          </div>
          <div class="en-acts">
            <button pButton type="button" class="p-button-sm p-button-outlined" (click)="todos()"><span class="p-button-label">Elegir {{ visibles().length === 1 ? 'el anaquel' : 'los ' + visibles().length }}{{ pasillo() === '*' ? ' de ' + nombreZona() : ' del pasillo ' + pasillo() }}</span></button>
            @if (seleccion().size) {
              <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="seleccion.set(vacio())"><span class="p-button-label">Quitar los {{ seleccion().size }}</span></button>
            }
          </div>
        } @else {
          <p class="en-sub" role="status">No hay anaqueles de {{ nombreZona() }} dados de alta en {{ warehouse().name }}.</p>
        }
      </div>

      <div class="en-paso">
        <label class="en-check" for="en-faltan">
          <p-checkbox inputId="en-faltan" [binary]="true" [ngModel]="soloFaltan()" (ngModelChange)="soloFaltan.set($event)" [disabled]="impresas().estado !== 'medido'" />
          <span>3 · Sólo los niveles que no se han impreso</span>
        </label>
        @switch (impresas().estado) {
          @case ('cargando') { <p class="en-sub" role="status">Revisando qué ya se imprimió…</p> }
          @case ('no_medido') { <p class="en-sub en-warn" role="status">{{ motivoNoMedido() }} Se imprimen todos los niveles elegidos.</p> }
          @default { <p class="en-sub">Cuenta lo impreso desde esta pantalla a partir del 2 de diciembre. Si una etiqueta salió mal, quita la marca y elige su anaquel.</p> }
        }
      </div>

      <div class="en-paso">
        <span class="en-l">4 · Papel</span>
        <app-segmented [options]="papeles" [value]="papel()" (valueChange)="pickPapel($any($event))" ariaLabel="Papel" />
        @if (papel() === 'rollo_medida') {
          <div class="en-medida">
            <label class="en-mini" for="en-ancho"><span>Ancho (mm)</span><input pInputText id="en-ancho" type="number" inputmode="decimal" [min]="min.ancho" [max]="max.ancho" class="mono" [ngModel]="ancho()" (ngModelChange)="ancho.set(+$event)" /></label>
            <span class="en-x" aria-hidden="true">×</span>
            <label class="en-mini" for="en-alto"><span>Alto (mm)</span><input pInputText id="en-alto" type="number" inputmode="decimal" [min]="min.alto" [max]="max.alto" class="mono" [ngModel]="alto()" (ngModelChange)="alto.set(+$event)" /></label>
          </div>
        }
        @if (medidaError(); as e) { <p class="en-sub en-bad" role="alert">{{ e }}</p> }
        @else { <p class="en-sub">{{ notaPapel() }}</p> }
      </div>

      <div class="en-fin">
        @if (etiquetas().length) {
          <p class="en-cuenta" aria-live="polite"><b>{{ etiquetas().length }}</b> {{ etiquetas().length === 1 ? 'etiqueta' : 'etiquetas' }} de {{ seleccion().size }} {{ seleccion().size === 1 ? 'anaquel' : 'anaqueles' }}{{ hojasTxt() }}</p>
          <div class="en-previa" aria-label="Vista previa: así salen">
            <iframe #previa title="Vista previa de las etiquetas" class="en-iframe" [class.en-iframe-carta]="medida()?.hoja === 'carta'"></iframe>
            @if (medida()?.hoja === 'rollo' && etiquetas().length > previaN) { <p class="en-sub">Vista previa de las primeras {{ previaN }}.</p> }
          </div>
        } @else if (seleccion().size) {
          <p class="en-cuenta" role="status">Los niveles de {{ seleccion().size === 1 ? 'ese anaquel' : 'esos anaqueles' }} ya se imprimieron. Quita la marca del paso 3 para reimprimirlos.</p>
        } @else {
          <p class="en-cuenta en-muted" role="status">Elige uno o más anaqueles.</p>
        }
        <button pButton type="button" class="en-go" [disabled]="!etiquetas().length || !medida() || imprimiendo()" [loading]="imprimiendo()" (click)="imprimir()">
          <span class="p-button-icon pi pi-print" aria-hidden="true"></span><span class="p-button-label">{{ textoBoton() }}</span>
        </button>
        @if (aviso(); as a) { <p class="en-aviso" [class.en-aviso-warn]="a.tono === 'warn'" role="status">{{ a.texto }}</p> }
      </div>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .en-panel { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-4) 0; }
    .en-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .en-head h3 { margin: 0; font-size: var(--fs-lg); font-weight: var(--fw-bold); color: var(--text-main); }
    .en-sub { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); line-height: 1.4; }
    .en-warn { color: var(--warn-fg, var(--text-main)); }
    .en-bad { color: var(--bad-fg, var(--text-main)); }
    .en-muted { color: var(--text-muted); }
    .en-paso { display: flex; flex-direction: column; gap: var(--sp-2); }
    .en-l { font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--text-main); }
    .en-racks { display: grid; grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr)); gap: var(--sp-2); }
    .en-rack {
      display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-height: 44px;
      padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-sm);
      background: var(--card-bg); color: var(--text-main); cursor: pointer; text-align: left; font: inherit;
    }
    .en-rack:hover { background: var(--overlay-hover); }
    .en-rack:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .en-rack-on { border-color: var(--action); box-shadow: inset 0 0 0 1px var(--action); background: var(--overlay-selected); }
    .en-rack-k { font-size: var(--fs-body); font-weight: var(--fw-bold); }
    .en-rack-k .pi { font-size: var(--fs-xs); color: var(--action); margin-right: var(--sp-1); }
    .en-rack-s { font-size: var(--fs-xs); color: var(--text-muted); }
    .en-acts { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .en-check { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--text-main); cursor: pointer; }
    .en-medida { display: flex; align-items: flex-end; gap: var(--sp-2); }
    .en-mini { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--text-muted); }
    .en-mini input { width: 6.5rem; }
    .en-x { padding-bottom: var(--sp-2); color: var(--text-muted); }
    .en-fin { display: flex; flex-direction: column; gap: var(--sp-3); }
    .en-cuenta { margin: 0; font-size: var(--fs-body); color: var(--text-main); font-variant-numeric: tabular-nums; }
    .en-cuenta b { font-size: var(--fs-lg); }
    .en-previa { display: flex; flex-direction: column; gap: var(--sp-1); }
    .en-iframe { width: 100%; max-width: 40rem; height: 15rem; border: 1px solid var(--border-color); border-radius: var(--r-sm); background: var(--hover-bg); }
    .en-iframe-carta { height: 24rem; }
    .en-go { width: 100%; max-width: 40rem; min-height: 54px; font-size: var(--fs-body); font-weight: var(--fw-bold); }
    .en-aviso { margin: 0; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-left: 3px solid var(--action); border-radius: var(--r-sm); font-size: var(--fs-sm); color: var(--text-main); background: var(--card-bg); }
    .en-aviso-warn { border-left-color: var(--warn-fg, var(--action)); }
  `],
})
export class UbicacionesEtiquetasNivelComponent {
  private readonly api = inject(AlmacenUbicacionesCatalogoService);
  private readonly destroyRef = inject(DestroyRef);

  readonly warehouse = input.required<{ id: string; code: string; name: string }>();
  readonly ubicaciones = input.required<WarehouseLocationRow[]>();
  /** La zona en que estaba el mapa al abrir. */
  readonly zonaInicial = input<LocationZone>('T');
  readonly cerrar = output<void>();

  readonly previaN = PREVIA_ROLLO;
  readonly min = MEDIDA_MIN;
  readonly max = MEDIDA_MAX;

  readonly zonaElegida = signal<LocationZone | null>(null);
  readonly zona = computed<LocationZone>(() => this.zonaElegida() ?? this.zonaInicial());
  readonly nombreZona = computed(() => (this.zona() === 'T' ? 'tienda' : 'bodega'));
  readonly pasillo = signal<string>('*');
  readonly seleccion = signal<Set<string>>(new Set());
  readonly soloFaltan = signal(true);
  readonly impresas = signal<Impresas>({ estado: 'cargando' });
  readonly imprimiendo = signal(false);
  readonly aviso = signal<{ tono: 'ok' | 'warn'; texto: string } | null>(null);

  /** El papel se recuerda por máquina, como el rollo del mapa: el rollo está en la impresora de al lado. */
  readonly papel = signal<LabelPaper>(rolloRecordado() === '60x29' ? 'rollo_60x29' : 'rollo_55x25');
  readonly ancho = signal(55);
  readonly alto = signal(25);
  readonly papeles: SegOption[] = [
    { label: PAPELES_ETIQUETA.rollo_55x25.nombre, value: 'rollo_55x25' },
    { label: PAPELES_ETIQUETA.rollo_60x29.nombre, value: 'rollo_60x29' },
    { label: PAPELES_ETIQUETA.carta_30.nombre, value: 'carta_30' },
    { label: PAPELES_ETIQUETA.carta_10.nombre, value: 'carta_10' },
    { label: 'Otra medida', value: 'rollo_medida' },
  ];

  private readonly medidaOError = computed<MedidaEtiqueta | { error: string }>(() => {
    const p = this.papel();
    return p === 'rollo_medida' ? medidaDeRollo(this.ancho(), this.alto()) : PAPELES_ETIQUETA[p];
  });
  readonly medida = computed<MedidaEtiqueta | null>(() => { const m = this.medidaOError(); return 'error' in m ? null : m; });
  readonly medidaError = computed<string | null>(() => { const m = this.medidaOError(); return 'error' in m ? m.error : null; });
  readonly notaPapel = computed(() => {
    const m = this.medida();
    if (!m) return '';
    if (m.hoja === 'rollo') return `En la etiquetera térmica (TSC TE200), una por etiqueta. Al imprimir, elige la TSC con papel de ${m.anchoMm} × ${m.altoMm} mm.`;
    return `En la impresora de hojas, papel carta, sin ajustar a la página (escala 100 %). En papel normal, recorta por la línea punteada.`;
  });

  readonly anaqueles = computed(() => anaquelesDeZona(this.ubicaciones(), this.zona()));
  readonly pasillos = computed<SegOption[]>(() => {
    const as = this.anaqueles();
    const ps = [...new Set(as.map((a) => a.pasillo))];
    return [{ label: 'Todos', value: '*', count: as.length }, ...ps.map((p) => ({ label: 'Pasillo ' + p, value: p, count: as.filter((a) => a.pasillo === p).length }))];
  });
  readonly visibles = computed(() => {
    const p = this.pasillo();
    return p === '*' ? this.anaqueles() : this.anaqueles().filter((a) => a.pasillo === p);
  });
  readonly zonas = computed<SegOption[]>(() => [
    { label: 'Tienda', value: 'T', count: anaquelesDeZona(this.ubicaciones(), 'T').length },
    { label: 'Bodega', value: 'B', count: anaquelesDeZona(this.ubicaciones(), 'B').length },
  ]);

  private readonly idsImpresos = computed<Set<string> | null>(() => { const i = this.impresas(); return i.estado === 'medido' ? i.ids : null; });
  readonly motivoNoMedido = computed(() => { const i = this.impresas(); return i.estado === 'no_medido' ? i.motivo : ''; });

  /** Las etiquetas que salen: de los anaqueles elegidos (de la zona a la vista), sin las ya impresas si se pidió. */
  readonly etiquetas = computed(() => {
    const sel = this.seleccion();
    const ids = this.idsImpresos();
    const elegidos = this.anaqueles().filter((a) => sel.has(a.clave));
    return etiquetasAImprimir(elegidos, ids, this.soloFaltan() && ids != null);
  });
  readonly hojasTxt = computed(() => {
    const m = this.medida();
    if (!m || m.hoja !== 'carta') return '';
    const n = Math.ceil(this.etiquetas().length / ((m.columnas ?? 1) * (m.filas ?? 1)));
    return ` · ${n} ${n === 1 ? 'hoja' : 'hojas'} carta`;
  });
  readonly textoBoton = computed(() => {
    if (this.imprimiendo()) return 'Preparando…';
    const n = this.etiquetas().length;
    return n === 1 ? 'Imprimir 1 etiqueta' : n ? `Imprimir ${n} etiquetas` : 'Imprimir';
  });

  private readonly previa = viewChild<ElementRef<HTMLIFrameElement>>('previa');

  constructor() {
    // Lo impreso se lee al abrir y al cambiar de almacén.
    // Al cambiar de almacén, la elección anterior no vale.
    effect(() => {
      const id = this.warehouse().id;
      untracked(() => {
        this.seleccion.set(new Set());
        this.pasillo.set('*');
        this.aviso.set(null);
        this.cargarImpresas(id);
      });
    });
    // La vista previa es el MISMO documento que se imprime (srcdoc: no pasa por el sanitizador porque
    // lo genera esta pantalla con texto escapado y el SVG de JsBarcode).
    effect(() => {
      const el = this.previa()?.nativeElement;
      const m = this.medida();
      const es = this.etiquetas();
      if (!el || !m) return;
      const muestra = m.hoja === 'rollo' ? es.slice(0, PREVIA_ROLLO) : es.slice(0, (m.columnas ?? 1) * (m.filas ?? 1));
      el.srcdoc = documentoPrevia(etiquetasNivelHtml(muestra, m), m);
    });
  }

  estadoDe(a: AnaquelParaEtiquetar): string {
    const n = a.niveles.length;
    const ids = this.idsImpresos();
    const niveles = `${n} ${n === 1 ? 'nivel' : 'niveles'}`;
    if (!ids) return niveles;
    const faltan = a.niveles.filter((u) => !ids.has(u.id)).length;
    if (!faltan) return `${niveles} · impresos`;
    return faltan === n ? `${niveles} · sin imprimir` : `${niveles} · faltan ${faltan}`;
  }

  pickZona(z: LocationZone): void {
    this.zonaElegida.set(z);
    this.pasillo.set('*');
    this.seleccion.set(new Set());
  }

  toggle(clave: string): void {
    this.seleccion.update((s) => { const n = new Set(s); if (n.has(clave)) n.delete(clave); else n.add(clave); return n; });
    this.aviso.set(null);
  }

  todos(): void {
    this.seleccion.update((s) => new Set([...s, ...this.visibles().map((a) => a.clave)]));
    this.aviso.set(null);
  }

  vacio(): Set<string> { return new Set(); }

  pickPapel(p: LabelPaper): void {
    this.papel.set(p);
    if (p === 'rollo_55x25') recordarRollo('55x25');
    if (p === 'rollo_60x29') recordarRollo('60x29');
  }

  imprimir(): void {
    const m = this.medida();
    const es = this.etiquetas();
    if (!m || !es.length || this.imprimiendo()) return;
    this.imprimiendo.set(true); // síncrono: el doble toque no manda dos tandas
    this.aviso.set(null);
    const binIds = es.map((e) => e.bin_id);
    const papel = this.papel();
    printIsolated({
      html: etiquetasNivelHtml(es, m),
      page: paginaEtiquetasNivel(m),
      css: cssEtiquetasNivel(m),
      bodyClass: 'etiquetas-nivel-printing',
      fallbackClass: 'etiquetas-nivel-fallback',
      onDone: () => this.anotar(binIds, papel),
    });
  }

  /** Se anota al cerrar el diálogo de impresión. Si no se puede, se dice: la etiqueta ya salió. */
  private anotar(binIds: string[], papel: LabelPaper): void {
    const wh = this.warehouse();
    this.api.registerLabelPrints({ warehouse_id: wh.id, bin_ids: binIds, paper: papel })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.imprimiendo.set(false);
          const hora = new Date(r.printed_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
          this.aviso.set({ tono: 'ok', texto: `Anotado: ${r.anotadas} ${r.anotadas === 1 ? 'etiqueta impresa' : 'etiquetas impresas'} a las ${hora}. Si alguna no salió, quita la marca del paso 3 y vuelve a imprimir su anaquel.` });
          const i = this.impresas();
          if (i.estado === 'medido') this.impresas.set({ estado: 'medido', ids: new Set([...i.ids, ...binIds]) });
        },
        error: (e: HttpErrorResponse) => {
          this.imprimiendo.set(false);
          const pendiente = e.status === 503;
          this.aviso.set({
            tono: 'warn',
            texto: pendiente
              ? 'Se mandaron a imprimir, pero todavía no se pueden anotar (falta una actualización del sistema). Lleva la cuenta en papel por ahora.'
              : 'Se mandaron a imprimir, pero no quedaron anotadas (sin conexión o error). El paso 3 las seguirá contando como no impresas.',
          });
        },
      });
  }

  private cargarImpresas(warehouseId: string): void {
    this.impresas.set({ estado: 'cargando' });
    this.api.labelPrints(warehouseId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        if (r.warehouse_id !== this.warehouse().id) return;
        if (r.medido) this.impresas.set({ estado: 'medido', ids: new Set(r.impresas.map((x) => x.bin_id)) });
        else { this.impresas.set({ estado: 'no_medido', motivo: r.motivo }); this.soloFaltan.set(false); }
      },
      error: () => {
        // Una lectura fallida NUNCA se pinta como «ninguna impresa».
        this.impresas.set({ estado: 'no_medido', motivo: 'No se pudo revisar qué ya se imprimió.' });
        this.soloFaltan.set(false);
      },
    });
  }
}

/** El documento de la vista previa: el CSS de impresión + el papel de fondo para verlo en pantalla. */
function documentoPrevia(html: string, m: MedidaEtiqueta): string {
  const pantalla = m.hoja === 'rollo'
    ? 'body{display:flex;flex-direction:column;gap:3mm;padding:3mm;background:#e7e5e4}.en{box-shadow:0 0 0 .3mm #a8a29e}'
    : 'body{padding:3mm;background:#e7e5e4}.en-hoja{background:#fff;zoom:.6}';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>${cssEtiquetasNivel(m)}${pantalla}</style></head><body>${html}</body></html>`;
}
