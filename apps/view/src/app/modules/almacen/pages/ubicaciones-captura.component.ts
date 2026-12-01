import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import {
  expandLocationRange,
  LOCATION_BULK_MAX,
  LOCATION_KINDS,
  type BulkLocationAction,
  type BulkLocationInputRow,
  type BulkLocationsBody,
  type BulkLocationsPreview,
  type BulkLocationsResult,
  LOCATION_LEVEL_MAX,
  type LocationCaptureBatch,
  type LocationKind,
  type LocationRangeSpec,
  type LocationZone,
  type WarehouseLocationRow,
} from '@megadulces/contracts';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { AndenCartelComponent, type CartelUbicacion } from '../anden/components/anden-cartel.component';
import { csvATabla, decodificarCsv, leerTablaUbicaciones, leerXlsx } from '../shared/ubicaciones-archivo';
import { tipoPorDefecto } from '../components/ubicaciones-censo.logica';

/** `[UB.RF.15]` `rack` = productos por rack; `rango` y `archivo` crean ubicaciones. */
type Modo = 'rack' | 'rango' | 'archivo';
type Sev = 'success' | 'secondary' | 'warn' | 'danger' | 'info';

/**
 * `[UB.RF.18]` Qué zona nombra un tipo: `tienda_*` es de tienda; surtido y reserva son de bodega.
 * Recepción, cuarentena y merma no nombran zona y valen en las dos (devuelven `null`).
 *
 * ⚠️ Deuda con nombre (ADR-056): esto vive acá porque es el único consumidor. Su lugar es
 * `libs/contracts` junto a `LOCATION_KINDS`, para que el servidor avise lo mismo.
 */
export function zonaDelTipo(t: LocationKind | null): LocationZone | null {
  if (t === 'tienda_piso' || t === 'tienda_cabecera') return 'T';
  if (t === 'surtido' || t === 'reserva') return 'B';
  return null;
}

const ZONA_TXT: Record<LocationZone, string> = { B: 'bodega', T: 'tienda' };

// [UB.RF.9] En el resumen la etiqueta va con su cuenta: «Se crean 180», no «Se crea 180».
const ACCION: Record<BulkLocationAction, { label: string; plural: string; sev: Sev }> = {
  nueva: { label: 'Se crea', plural: 'Se crean', sev: 'success' },
  existe: { label: 'Ya existe', plural: 'Ya existen', sev: 'secondary' },
  baja: { label: 'Dada de baja', plural: 'Dadas de baja', sev: 'warn' },
  repetida: { label: 'Repetida', plural: 'Repetidas', sev: 'warn' },
  error: { label: 'Con error', plural: 'Con error', sev: 'danger' },
};

/**
 * `[UB.2]` Captura masiva de ubicaciones (Fase UB, ADR-090), dentro de `/almacen/ubicaciones`.
 *
 * Dos caminos — por rango o desde un Excel — que pasan por la MISMA vista previa del servidor: lo
 * que se ve es lo que se crea. Lo creado sale con sus carteles para imprimir, y cada captura queda
 * como lote que se deshace mientras nada de lo creado tenga mercancía.
 */
@Component({
  selector: 'app-ubicaciones-captura',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, ButtonModule, SelectModule, InputTextModule, TableModule, TagModule, SegmentedComponent, AndenCartelComponent],
  template: `
    <section class="uc-block" aria-labelledby="uc-h">
      <div class="uc-bh">
        <h2 id="uc-h">Captura masiva · {{ warehouse().name }}</h2>
        <app-segmented [options]="modos" [value]="modo()" (valueChange)="pickModo($any($event))" ariaLabel="Forma de captura" />
      </div>

      @if (modo() === 'rack') {
        <!-- [UB.RF.15] Productos por rack: se elige el rack, se leen sus productos y se cierra. -->
      } @else if (modo() === 'rango') {
        <form class="uc-step uc-rango" (ngSubmit)="revisar()" aria-label="Rango">
          <div class="uc-field">
            <span class="uc-l" id="uc-zona-l">Zona</span>
            <app-segmented [options]="zonas" [value]="rango().zona" (valueChange)="setRango('zona', $any($event))" ariaLabel="Zona" />
          </div>
          <div class="uc-pair">
            <span class="uc-l">Pasillos</span>
            <label class="uc-mini"><span class="sr-only">Pasillo desde</span><input pInputText class="mono" name="pd" maxlength="1" [ngModel]="rango().pasillo_desde" (ngModelChange)="setRango('pasillo_desde', $event)" /></label>
            <span class="uc-a">a</span>
            <label class="uc-mini"><span class="sr-only">Pasillo hasta</span><input pInputText class="mono" name="ph" maxlength="1" [ngModel]="rango().pasillo_hasta" (ngModelChange)="setRango('pasillo_hasta', $event)" /></label>
          </div>
          <div class="uc-pair">
            <span class="uc-l">Racks</span>
            <label class="uc-mini"><span class="sr-only">Rack desde</span><input pInputText type="number" class="mono" name="rd" min="1" max="99" [ngModel]="rango().rack_desde" (ngModelChange)="setRango('rack_desde', $event)" /></label>
            <span class="uc-a">a</span>
            <label class="uc-mini"><span class="sr-only">Rack hasta</span><input pInputText type="number" class="mono" name="rh" min="1" max="99" [ngModel]="rango().rack_hasta" (ngModelChange)="setRango('rack_hasta', $event)" /></label>
          </div>
          <div class="uc-pair">
            <span class="uc-l">Niveles</span>
            <label class="uc-mini"><span class="sr-only">Nivel desde</span><input pInputText type="number" class="mono" name="nd" min="1" [max]="nivelMax" [ngModel]="rango().nivel_desde" (ngModelChange)="setRango('nivel_desde', $event)" /></label>
            <span class="uc-a">a</span>
            <label class="uc-mini"><span class="sr-only">Nivel hasta</span><input pInputText type="number" class="mono" name="nh" min="1" [max]="nivelMax" [ngModel]="rango().nivel_hasta" (ngModelChange)="setRango('nivel_hasta', $event)" /></label>
          </div>
          <label class="uc-field" for="uc-tipo-r"><span class="uc-l">Tipo</span>
            <p-select inputId="uc-tipo-r" name="tipo" [options]="tipos" optionLabel="label" optionValue="key" [ngModel]="tipoRango()" (onChange)="tipoRango.set($event.value); limpiarPrevia()" appendTo="body" placeholder="Sin tipo" [showClear]="true" />
          </label>
          <p class="uc-cuenta" [class.uc-bad]="!cuenta().ok" aria-live="polite">{{ cuentaTxt() }}</p>
          <!-- [UB.RF.18] El tipo y la zona se contradicen: medido en prod, 6 de las 7 capturas deshechas
               tenían esa mezcla y las 11 que se quedaron, ninguna. Se avisa, no se bloquea. -->
          @if (avisoZonaTipo(); as a) { <p class="uc-cuenta uc-warn" role="alert">{{ a }}</p> }
          <button pButton type="submit" class="p-button-sm p-button-outlined" [disabled]="!cuenta().ok || cargando()" [loading]="cargando() && !aplicando()"><span class="p-button-label">Revisar</span></button>
        </form>
      } @else {
        <div class="uc-step">
          <div class="uc-file">
            <label class="uc-filebtn">
              <input type="file" accept=".xlsx,.csv" class="sr-only" (change)="onArchivo($event)" />
              <span class="pi pi-upload" aria-hidden="true"></span><span>{{ archivo() ? 'Cambiar archivo' : 'Elegir archivo (.xlsx o .csv)' }}</span>
            </label>
            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="plantilla()"><span class="p-button-label">Descargar plantilla</span></button>
          </div>
          @if (archivo(); as a) { <p class="uc-sub">{{ a }} · {{ filas().length }} renglones@if (vacias()) { · {{ vacias() }} vacíos ignorados }</p> }
          @if (errArchivo(); as e) { <p class="uc-sub uc-bad" role="alert">{{ e }}</p> }
          <label class="uc-field" for="uc-tipo-a"><span class="uc-l">Tipo para los renglones que no lo traen</span>
            <p-select inputId="uc-tipo-a" [options]="tipos" optionLabel="label" optionValue="key" [ngModel]="tipo()" (onChange)="tipo.set($event.value); limpiarPrevia()" appendTo="body" placeholder="Sin tipo" [showClear]="true" />
          </label>
          <p class="uc-sub">Columnas: <b>Código</b> (obligatoria), Tipo y Nombre. Tope {{ max }} renglones.</p>
          <div><button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="!filas().length || cargando()" [loading]="cargando() && !aplicando()" (click)="revisar()"><span class="p-button-label">Revisar</span></button></div>
        </div>
      }

      @if (err(); as e) { <p class="uc-step uc-bad" role="alert">{{ e }}</p> }

      @if (previa(); as p) {
        <div class="uc-step">
          <div class="uc-resumen" aria-label="Qué va a pasar">
            @for (a of acciones; track a) {
              @if (p.conteo[a]) { <span class="uc-cnt"><p-tag [value]="accionLabel(a, p.conteo[a])" [severity]="accionSev(a)" /> <b class="num">{{ p.conteo[a] }}</b></span> }
            }
            <span class="uc-sub">de {{ p.total }}</span>
          </div>
          <div class="dt-scope">
            <p-table [value]="p.filas" size="small" class="surf-table dt-stack" [scrollable]="true" scrollHeight="22rem" dataKey="code">
              <ng-template #header>
                <tr><th class="num">Fila</th><th>Código</th><th>Tipo</th><th>Nombre</th><th>Qué pasará</th></tr>
              </ng-template>
              <ng-template #body let-r>
                <tr>
                  <td class="num" role="cell" data-label="Fila">{{ r.fila ?? '—' }}</td>
                  <td class="mono" role="cell" data-label="Código">{{ r.code || '—' }}</td>
                  <td role="cell" data-label="Tipo">{{ tipoLabel(r.tipo) }}</td>
                  <td role="cell" data-label="Nombre">{{ r.label || '—' }}</td>
                  <td role="cell" data-label="Qué pasará"><p-tag [value]="accionLabel(r.accion)" [severity]="accionSev(r.accion)" />@if (r.motivo) { <span class="uc-sub uc-mot">{{ r.motivo }}</span> }</td>
                </tr>
              </ng-template>
            </p-table>
          </div>
          @if (p.truncado) { <p class="uc-sub">Se muestran {{ p.filas.length }} de {{ p.total }}, primero los que tienen algo que revisar. Los conteos sí cubren todos.</p> }
          <div class="uc-acts">
            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="limpiarPrevia()"><span class="p-button-label">Cancelar</span></button>
            <button pButton type="button" class="p-button-sm" [disabled]="!p.conteo.nueva || aplicando()" [loading]="aplicando()" (click)="aplicar()"><span class="p-button-label">Crear {{ p.conteo.nueva }}</span></button>
          </div>
        </div>
      }

      @if (resultado(); as res) {
        <div class="uc-step">
          <p class="uc-ok" role="status">Se crearon <b class="num">{{ res.creadas }}</b> ubicaciones@if (res.omitidas) { · {{ res.omitidas }} no se crearon (ya existían o traían error) }. Quedaron como un lote: se puede deshacer abajo mientras ninguna tenga mercancía.</p>
          @if (carteles().length) { <app-anden-cartel [ubicaciones]="carteles()" (cerrar)="carteles.set([])" /> }
        </div>
      }

      @if (modo() !== 'rack') {
      <div class="uc-step">
        <h3>Últimas capturas en {{ warehouse().name }}</h3>
        <!-- [UB.RF.4] Cargando, falló y vacío son tres cosas: antes las tres decían «Todavía no hay
             capturas», y CEDIS sí tenía una (medido 2026-11-17). -->
        @if (lotesErr(); as e) {
          <p class="uc-sub uc-bad" role="alert">{{ e }} <button type="button" class="uc-link" (click)="cargarLotes()">Reintentar</button></p>
        } @else if (lotes() === null) {
          <p class="uc-sub" aria-busy="true">Leyendo las capturas de {{ warehouse().name }}…</p>
        } @else if (lotes()!.length) {
          <ul class="uc-lotes">
            @for (l of lotes()!; track l.id) {
              <li class="uc-lote">
                <span class="uc-lote-d">{{ l.descripcion }}</span>
                <span class="uc-sub">{{ fecha(l.created_at) }} · {{ l.created_by_name || 'sin usuario' }} · <b class="num">{{ l.created_count }}</b> creadas</span>
                @if (l.undone_at) {
                  <span class="uc-sub">Deshecho {{ fecha(l.undone_at) }} ({{ l.undone_count }} retiradas)</span>
                } @else if (l.en_uso) {
                  <span class="uc-sub">{{ l.en_uso }} ya en uso (con mercancía o con productos asignados): ya no se deshace</span>
                } @else if (confirmar() === l.id) {
                  <span class="uc-confirm">
                    <span class="uc-sub">¿Retirar las {{ l.created_count }}?</span>
                    <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="confirmar.set(null)"><span class="p-button-label">No</span></button>
                    <button pButton type="button" class="p-button-sm p-button-outlined p-button-danger" [loading]="deshaciendo()" (click)="deshacer(l)"><span class="p-button-label">Sí, deshacer</span></button>
                  </span>
                } @else {
                  <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="confirmar.set(l.id)"><span class="p-button-label">Deshacer</span></button>
                }
              </li>
            }
          </ul>
        } @else {
          <p class="uc-sub">Todavía no hay capturas masivas en este almacén.</p>
        }
      </div>
      }
    </section>
  `,
  styles: [`
    :host { display:block; }
    .uc-block { border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); }
    .uc-bh { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:.5rem; padding:.6rem .85rem; border-bottom:1px solid var(--border-color); }
    .uc-bh h2 { margin:0; font-size:var(--fs-h3); font-weight:700; }
    .uc-step { padding:.75rem .85rem; border-top:1px solid var(--border-color); display:flex; flex-direction:column; gap:.55rem; }
    .uc-bh + .uc-step { border-top:0; }
    .uc-step h3 { margin:0; font-size:var(--fs-sm); font-weight:700; }
    .uc-rango { flex-direction:row; flex-wrap:wrap; align-items:flex-end; gap:.75rem 1.25rem; }
    .uc-field { display:flex; flex-direction:column; gap:.25rem; }
    .uc-pair { display:grid; grid-template-columns:auto auto auto; grid-template-rows:auto auto; column-gap:.4rem; row-gap:.25rem; align-items:center; }
    .uc-pair .uc-l { grid-column:1 / -1; }
    .uc-l { font-size:var(--fs-xs); color:var(--text-muted); }
    .uc-mini input { width:4rem; height:2.5rem; text-align:center; }
    /* Los campos ya tenían su piso táctil; los BOTONES no. Esta pantalla se usa con el celular en la
       mano, igual que sus dos hermanas (.ur-tap, .ca-tap), y era la única sin el piso de 44 px. */
    @media (pointer: coarse) {
      .uc-mini input, .uc-filebtn { height:2.75rem; }
      .uc-step button, .uc-confirm button { min-height:2.75rem; }
      .uc-link { min-height:2.75rem; padding:0 .25rem; }
    }
    .uc-a { font-size:var(--fs-xs); color:var(--text-muted); }
    .uc-cuenta { margin:0; font-size:var(--fs-sm); flex-basis:100%; }
    .uc-file { display:flex; flex-wrap:wrap; gap:.5rem; align-items:center; }
    .uc-filebtn { display:inline-flex; align-items:center; gap:.45rem; height:2.5rem; padding:0 .9rem; border:1px dashed var(--border-color); border-radius:var(--r-sm); cursor:pointer; font-size:var(--fs-sm); }
    .uc-filebtn:focus-within { outline:2px solid var(--action-ring); outline-offset:1px; }
    .uc-resumen { display:flex; flex-wrap:wrap; gap:.4rem .9rem; align-items:center; }
    .uc-cnt { display:inline-flex; align-items:center; gap:.35rem; }
    /* [GP.RF.12] Aqui habia ":host ::ng-deep .uc-tag { font-size }": regla MUERTA (p-tag en PrimeNG 22 no recibe styleClass); la etiqueta mide 12 px por el tema. Se quitó junto con sus styleClass. */
    .uc-mot { display:block; margin-top:.15rem; }
    .uc-acts { display:flex; justify-content:flex-end; gap:.5rem; }
    .uc-sub { font-size:var(--fs-xs); color:var(--text-muted); margin:0; }
    .uc-sub.uc-bad, .uc-cuenta.uc-bad, .uc-step.uc-bad { color:var(--bad-fg); }
    /* [GP.RF.13] el tono para TEXTO: --warn-fg da 2.15:1 sobre blanco y no pasa AA. */
    .uc-cuenta.uc-warn { color:var(--warn-soft-fg); }
    .uc-link { background:none; border:0; padding:0; color:var(--action); font:inherit; text-decoration:underline; cursor:pointer; }
    .uc-link:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; }
    /* [GP.RF.13] texto: el tono para texto (el de relleno no llega a 4.5:1). */ .uc-ok { margin:0; font-size:var(--fs-sm); color:var(--ok-soft-fg); }
    .uc-lotes { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.4rem; }
    .uc-lote { display:grid; grid-template-columns:1fr auto; gap:.15rem .75rem; align-items:center; padding:.45rem .6rem; border:1px solid var(--border-color); border-radius:var(--r-sm); }
    .uc-lote > :nth-child(2) { grid-column:1; }
    .uc-lote > :nth-child(3) { grid-column:2; grid-row:1 / span 2; }
    .uc-lote-d { font-size:var(--fs-sm); }
    .uc-confirm { display:inline-flex; align-items:center; gap:.35rem; flex-wrap:wrap; }
    .num, .mono { font-family:var(--font-mono); font-variant-numeric:tabular-nums; white-space:nowrap; }
    .sr-only { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); border:0; }
  `],
})
export class UbicacionesCapturaComponent {
  /** [UB.NV.1] El tope del nivel sale del contrato (9 desde el 2026-11-26), no de un literal. */
  readonly nivelMax = LOCATION_LEVEL_MAX;
  private readonly api = inject(AlmacenUbicacionesCatalogoService);
  private readonly destroyRef = inject(DestroyRef);

  readonly warehouse = input.required<{ id: string; code: string; name: string }>();
  /** `[UB.RF.15]` Las ubicaciones que ya leyó el mapa: de aquí salen los racks de la captura por rack. */
  readonly ubicaciones = input<WarehouseLocationRow[]>([]);
  /** El id, no el objeto: el mapa recarga tras crear y manda un objeto nuevo del MISMO almacén. */
  private readonly whId = computed(() => this.warehouse().id);
  /** Se creó o se deshizo algo: el mapa tiene que recargarse. */
  readonly cambio = output<void>();

  readonly max = LOCATION_BULK_MAX;
  readonly tipos = [...LOCATION_KINDS];
  readonly acciones: BulkLocationAction[] = ['nueva', 'existe', 'baja', 'repetida', 'error'];
  readonly modos: SegOption[] = [
    { label: 'Productos por rack', value: 'rack' },
    { label: 'Crear por rango', value: 'rango' },
    { label: 'Crear desde Excel', value: 'archivo' },
  ];
  readonly zonas: SegOption[] = [
    { label: 'B · Bodega', value: 'B' },
    { label: 'T · Tienda', value: 'T' },
  ];

  readonly modo = signal<Modo>('rango');
  /**
   * `[UB.RF.40]` **El rango arranca en TIENDA** (Edgar, 2026-11-30: «se arranca en tienda»).
   * Historicamente la captura por rango creo 758 ubicaciones de tienda contra 38 de bodega, pero
   * las dos capturas mas recientes fueron de bodega, asi que el numero solo no decidia: lo decidio
   * quien conoce el plan de la operacion. El tipo sigue saliendo de la zona (`tipoPorDefecto`).
   */
  readonly rango = signal<LocationRangeSpec>({ zona: 'T', pasillo_desde: 'A', pasillo_hasta: 'D', rack_desde: 1, rack_hasta: 15, nivel_desde: 1, nivel_hasta: 3 });
  /**
   * `[UB.RF.18]` El tipo del rango SALE de la zona (`tipoPorDefecto`, la misma regla del alta por
   * escaneo): bodega = surtido, tienda = piso. Se puede cambiar; vuelve a derivarse al tocar la zona.
   */
  readonly tipoRango = signal<LocationKind | null>(tipoPorDefecto('T'));
  /** El del Excel es otro: ahí la zona la trae cada código, así que nada se deriva. */
  readonly tipo = signal<LocationKind | null>(null);
  readonly archivo = signal<string | null>(null);
  readonly filas = signal<BulkLocationInputRow[]>([]);
  readonly vacias = signal(0);
  readonly errArchivo = signal<string | null>(null);

  readonly cargando = signal(false);
  readonly aplicando = signal(false);
  readonly err = signal<string | null>(null);
  readonly previa = signal<BulkLocationsPreview | null>(null);
  readonly resultado = signal<BulkLocationsResult | null>(null);
  readonly carteles = signal<CartelUbicacion[]>([]);
  /** [UB.RF.4] null = todavía leyendo (no es «no hay»). */
  readonly lotes = signal<LocationCaptureBatch[] | null>(null);
  readonly lotesErr = signal<string | null>(null);
  /** Folio de la lectura vigente: la respuesta del almacén anterior no pisa la del nuevo. */
  private folioLotes = 0;
  readonly confirmar = signal<string | null>(null);
  readonly deshaciendo = signal(false);

  /** La misma regla que usa el servidor: lo que dice esta línea es lo que dirá la vista previa. */
  readonly cuenta = computed(() => expandLocationRange(this.rango()));

  constructor() {
    // Si cambia el almacén estando en la captura, lo visto era del almacén anterior: se limpia todo y
    // se cargan los lotes del nuevo. Sin esto, «Crear 180» de PH se mandaba a 8ESQ (revisión del PR).
    // [UB.RF.15] Por el ID: con el objeto, la recarga del mapa tras «Crear» (otro objeto, mismo almacén)
    // borraba el resultado y los carteles recién creados.
    effect(() => {
      const id = this.whId();
      if (!id) return;
      untracked(() => {
        // Con ubicaciones ya dadas de alta, lo que sigue es ponerles productos; sin ninguna, crearlas.
        this.modo.set(this.ubicaciones().some((u) => u.familia === 'ubicacion' && u.estado !== 'baja') ? 'rack' : 'rango');
        this.previa.set(null);
        this.resultado.set(null);
        this.carteles.set([]);
        this.confirmar.set(null);
        this.err.set(null);
        this.lotes.set(null);
        this.cargarLotes();
      });
    });
  }

  cuentaTxt(): string {
    const c = this.cuenta();
    if (!c.ok) return c.motivo;
    const r = this.rango();
    const pas = r.pasillo_hasta.toUpperCase().charCodeAt(0) - r.pasillo_desde.toUpperCase().charCodeAt(0) + 1;
    return `${pas} pasillo${pas === 1 ? '' : 's'} × ${r.rack_hasta - r.rack_desde + 1} racks × ${r.nivel_hasta - r.nivel_desde + 1} niveles = ${c.total} ubicaciones`;
  }

  pickModo(m: Modo): void {
    this.modo.set(m);
    this.limpiarPrevia();
  }

  setRango<K extends keyof LocationRangeSpec>(k: K, v: LocationRangeSpec[K]): void {
    const val = (k === 'pasillo_desde' || k === 'pasillo_hasta' ? String(v ?? '').toUpperCase() : k === 'zona' ? v : Number(v)) as LocationRangeSpec[K];
    this.rango.update((r) => ({ ...r, [k]: val }));
    // [UB.RF.18] La zona ya dice el tipo: tocarla lo pone, en vez de preguntarlo aparte.
    if (k === 'zona') this.tipoRango.set(tipoPorDefecto(val as LocationZone));
    this.limpiarPrevia();
  }

  /** `[UB.RF.18]` El tipo elegido nombra la otra zona: se dice antes de crear. No bloquea. */
  avisoZonaTipo(): string | null {
    const t = this.tipoRango();
    const z = zonaDelTipo(t);
    const zr = this.rango().zona;
    if (!z || z === zr) return null;
    return `«${this.tipoLabel(t)}» es de ${ZONA_TXT[z]} y estás creando en ${ZONA_TXT[zr]}: los códigos van a empezar con ${zr}.`;
  }

  limpiarPrevia(): void {
    this.previa.set(null);
    this.err.set(null);
  }

  private cuerpo(): BulkLocationsBody {
    const id = this.warehouse().id;
    return this.modo() === 'rango'
      ? { warehouse_id: id, tipo: this.tipoRango(), rango: this.rango() }
      : { warehouse_id: id, tipo: this.tipo(), filas: this.filas(), archivo: this.archivo() };
  }

  revisar(): void {
    if (this.cargando()) return;
    if (this.modo() === 'rango' && !this.cuenta().ok) return;
    if (this.modo() === 'archivo' && !this.filas().length) return;
    this.cargando.set(true);
    this.err.set(null);
    this.resultado.set(null);
    this.api.preview(this.cuerpo()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => { this.previa.set(p); this.cargando.set(false); },
      error: (e: HttpErrorResponse) => { this.cargando.set(false); this.err.set(mensaje(e, 'No se pudo revisar la captura.')); },
    });
  }

  aplicar(): void {
    if (this.aplicando()) return;
    // Se deshabilita SÍNCRONO al primer clic (DESIGN.md 13): un doble clic no crea dos lotes.
    this.aplicando.set(true);
    this.err.set(null);
    this.api.apply(this.cuerpo()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        this.aplicando.set(false);
        this.previa.set(null);
        this.resultado.set(res);
        this.carteles.set(res.codigos.map((code) => ({ code, label: null, almacen: this.warehouse().code })));
        this.cargarLotes();
        this.cambio.emit();
      },
      error: (e: HttpErrorResponse) => { this.aplicando.set(false); this.err.set(mensaje(e, 'No se pudo crear la captura.')); },
    });
  }

  async onArchivo(ev: Event): Promise<void> {
    const f = (ev.target as HTMLInputElement).files?.[0];
    (ev.target as HTMLInputElement).value = '';
    if (!f) return;
    this.limpiarPrevia();
    this.errArchivo.set(null);
    this.archivo.set(f.name);
    this.filas.set([]);
    // La cuenta de vacíos es del archivo ANTERIOR hasta que éste se lea: si no se puede leer, no se
    // deja «· 3 vacíos ignorados» colgando del nombre del nuevo.
    this.vacias.set(0);
    try {
      const tabla = /\.csv$/i.test(f.name) ? csvATabla(decodificarCsv(await f.arrayBuffer())) : await leerXlsx(await f.arrayBuffer());
      const r = leerTablaUbicaciones(tabla);
      if (!r.ok) { this.errArchivo.set(r.motivo); return; }
      if (r.filas.length > LOCATION_BULK_MAX) { this.errArchivo.set(`El archivo trae ${r.filas.length} renglones; el tope por captura es ${LOCATION_BULK_MAX}. Pártelo en varios.`); return; }
      this.filas.set(r.filas);
      this.vacias.set(r.vacias);
      this.revisar();
    } catch {
      this.errArchivo.set('No se pudo leer el archivo. Guárdalo como .xlsx o .csv y vuelve a intentar.');
    }
  }

  async plantilla(): Promise<void> {
    try {
      await this.armarPlantilla();
    } catch {
      this.err.set('No se pudo generar la plantilla. Vuelve a intentar.');
    }
  }

  private async armarPlantilla(): Promise<void> {
    const mod = (await import('exceljs')) as unknown as Record<string, any>;
    const ExcelJS = mod['default'] ?? mod;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Ubicaciones');
    ws.columns = [{ header: 'Código', width: 12 }, { header: 'Tipo', width: 18 }, { header: 'Nombre', width: 30 }];
    ws.getRow(1).font = { bold: true };
    ws.addRow(['BA011', 'surtido', 'Pasillo A, rack 01, nivel 1']);
    ws.addRow(['BA012', 'reserva', '']);
    ws.addRow(['TA021', 'tienda_piso', '']);
    const tipos = wb.addWorksheet('Tipos válidos');
    tipos.columns = [{ header: 'Tipo', width: 18 }, { header: 'Qué es', width: 30 }];
    tipos.getRow(1).font = { bold: true };
    for (const k of LOCATION_KINDS) tipos.addRow([k.key, k.label]);
    const buf = await wb.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla-ubicaciones.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revocar en el mismo tick a veces corta la descarga en Firefox/Safari.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  cargarLotes(): void {
    const folio = ++this.folioLotes;
    this.lotesErr.set(null);
    this.api.batches(this.warehouse().id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (l) => { if (folio === this.folioLotes) this.lotes.set(l); },
      error: (e: HttpErrorResponse) => { if (folio === this.folioLotes) this.lotesErr.set(mensaje(e, 'No se pudieron leer las capturas.')); },
    });
  }

  deshacer(l: LocationCaptureBatch): void {
    if (this.deshaciendo()) return;
    this.deshaciendo.set(true);
    this.err.set(null);
    this.api.undo(l.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.deshaciendo.set(false);
        this.confirmar.set(null);
        if (this.resultado()?.batch_id === l.id) { this.resultado.set(null); this.carteles.set([]); }
        this.cargarLotes();
        this.cambio.emit();
      },
      error: (e: HttpErrorResponse) => { this.deshaciendo.set(false); this.confirmar.set(null); this.err.set(mensaje(e, 'No se pudo deshacer el lote.')); this.cargarLotes(); },
    });
  }

  accionLabel(a: BulkLocationAction, n = 1): string { return n === 1 ? ACCION[a].label : ACCION[a].plural; }
  accionSev(a: BulkLocationAction): Sev { return ACCION[a].sev; }
  tipoLabel(t: LocationKind | null): string { return t ? LOCATION_KINDS.find((k) => k.key === t)?.label ?? t : '—'; }
  fecha(iso: string): string {
    return new Date(iso).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Mexico_City' });
  }
}

function mensaje(e: HttpErrorResponse, fallback: string): string {
  const m = e.error?.message;
  return typeof m === 'string' ? m : Array.isArray(m) ? m.join(' · ') : fallback;
}
