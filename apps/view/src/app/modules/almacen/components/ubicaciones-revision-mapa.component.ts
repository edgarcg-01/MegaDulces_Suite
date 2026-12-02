import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import type { LocationZone, MapReviewRack, MapReviewResponse, MapReviewVerdictBody } from '@megadulces/contracts';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { avance, enLista, errorAlTerminar, etiquetasPorImprimir, fraseDelResumen, siguientePendiente, textoVeredicto, zonaInicial } from './ubicaciones-revision-mapa.logica';

/**
 * ⭐ `[ICR.Z0.2]` — **Revisión del mapa contra el piso** (`/almacen/ubicaciones?vista=revision`).
 *
 * Las cinco preguntas, contestadas antes de la plantilla:
 *  1. **Qué ve y en qué orden:** cuántos anaqueles van revisados, la zona, y la lista en orden de
 *     recorrido con el SIGUIENTE pendiente marcado; cada anaquel con tres botones que dicen lo que
 *     se vio. Al final, terminar y el resumen con quién y cuándo.
 *  2. **Qué no ve:** productos, existencias, tipos de surtido: aquí se revisa que el mueble exista y
 *     tenga sus etiquetas, nada más.
 *  3. **Accesibilidad:** un toque por anaquel en el caso común («Existe y tiene etiqueta en cada
 *     nivel»), en tableta (botones de 44 px), con teclado, y el estado dicho en texto, no en color.
 *  4. **Ligas:** las etiquetas que faltan se imprimen en «Imprimir etiquetas» del mismo mapa; lo
 *     que está en el piso y no en el mapa se da de alta en «Captura masiva».
 *  5. **¿Le toca?:** sí: es la cuenta física del mapa del plan ICR (etapa 2), antes del corte.
 */
@Component({
  selector: 'app-ubicaciones-revision-mapa',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, ButtonModule, InputTextModule, LoadStateComponent, SegmentedComponent, MetricStripComponent],
  template: `
    <section class="rv" aria-labelledby="rv-h">
      <div class="rv-head">
        <div>
          <h2 id="rv-h">Revisión del mapa contra el piso</h2>
          <p class="rv-sub">Recorre la sucursal y di qué encuentras en cada anaquel. Así el conteo total cubre todo lo que existe, y nada más.</p>
        </div>
        <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="cerrar.emit()"><span class="p-button-icon pi pi-arrow-left" aria-hidden="true"></span><span class="p-button-label">Volver al mapa</span></button>
      </div>

      <app-load-state [loading]="cargando() && !datos()" [error]="errorCarga()" [isEmpty]="false" (retry)="cargar()">
        @if (datos(); as d) {
          @if (!d.medido) {
            <p class="rv-aviso" role="status">{{ d.motivo }}</p>
          } @else if (!d.anaqueles.length) {
            <p class="rv-aviso">Este almacén todavía no tiene anaqueles en el mapa. Dalos de alta en «Captura masiva» y regresa a revisarlos.</p>
          } @else if (!d.revision || d.revision.status === 'terminada') {
            @if (d.revision?.resumen; as r) {
              <div class="rv-resumen" role="status">
                <p class="rv-frase">{{ frase(r) }}</p>
                <p class="rv-sub">Revisó {{ d.revision?.finished_by_name ?? 'alguien sin nombre' }} · {{ d.revision?.finished_at | date: 'd MMM, HH:mm' }}@if (r.fuera_del_mapa_nota) { · {{ r.fuera_del_mapa_nota }} }</p>
                @if (porImprimir().length) {
                  <p class="rv-sub">Etiquetas por imprimir: {{ listaPorImprimir() }}.</p>
                  <button pButton type="button" class="p-button-sm p-button-outlined" (click)="imprimir.emit()"><span class="p-button-icon pi pi-print" aria-hidden="true"></span><span class="p-button-label">Imprimir las que faltan</span></button>
                }
              </div>
            } @else {
              <p class="rv-sub">Este mapa todavía no se ha revisado contra el piso.</p>
            }
            @if (puedeRevisar()) {
              <button pButton type="button" class="rv-empezar" [disabled]="ocupado()" [loading]="ocupado()" (click)="empezar()"><span class="p-button-label">{{ d.revision ? 'Empezar otra revisión' : 'Empezar la revisión' }} ({{ d.anaqueles.length }} anaqueles)</span></button>
            } @else {
              <p class="rv-sub">Para revisar el mapa necesitas el permiso de gestionar ubicaciones o de supervisar el inventario.</p>
            }
            @if (errorAccion(); as e) { <p class="rv-bad" role="alert">{{ e }}</p> }
          } @else {
            <div class="rv-avance">
              <app-metric-strip [items]="kpis()" ariaLabel="Avance de la revisión del mapa" />
              <progress [max]="av().total" [value]="av().revisados" aria-label="Avance de la revisión"></progress>
              <p class="rv-sub">Empezó {{ d.revision.started_by_name ?? 'alguien sin nombre' }} · {{ d.revision.started_at | date: 'd MMM, HH:mm' }}</p>
            </div>

            <app-segmented [options]="zonaOpts()" [value]="zona()" (valueChange)="zona.set($any($event))" ariaLabel="Zona" />

            <ol class="rv-lista" aria-label="Anaqueles de esta zona, en orden de recorrido">
              @for (a of deLaZona(); track a.code) {
                <li class="rv-rack" [class.es-siguiente]="a.code === siguiente()" [attr.id]="'rv-' + a.code" [attr.aria-current]="a.code === siguiente() ? 'step' : null">
                  <div class="rv-rack-head">
                    <span class="rv-code">{{ a.code }}</span>
                    <span class="rv-sub">{{ a.niveles.length ? a.niveles.length + (a.niveles.length === 1 ? ' nivel: ' : ' niveles: ') + codigos(a) : 'sin niveles en el mapa' }}</span>
                    @if (a.code === siguiente()) { <span class="rv-sigue">Sigue este</span> }
                  </div>
                  @if (a.veredicto; as v) {
                    <p class="rv-estado">
                      <i class="pi" [class.pi-check-circle]="v.verdict === 'ok'" [class.pi-tag]="v.verdict === 'faltan_etiquetas'" [class.pi-times-circle]="v.verdict === 'no_existe'" aria-hidden="true"></i>
                      {{ texto(v.verdict, v.niveles_sin_etiqueta) }}@if (v.dado_de_baja) { · dado de baja del mapa }
                      <span class="rv-sub"> · {{ v.checked_by_name ?? 'sin nombre' }}, {{ v.checked_at | date: 'HH:mm' }}</span>
                    </p>
                  }
                  @if (!a.veredicto?.dado_de_baja) {
                    @if (eligiendoNiveles() === a.code) {
                      <fieldset class="rv-niveles">
                        <legend>¿Qué niveles NO tienen etiqueta?</legend>
                        @for (n of a.niveles; track n.bin_id) {
                          <label class="rv-check"><input type="checkbox" [checked]="marcados().includes(n.nivel ?? -1)" (change)="alternar(n.nivel ?? -1)" /> Nivel {{ n.nivel }} <span class="rv-sub">({{ n.code }})</span></label>
                        }
                        <div class="rv-acciones">
                          <button pButton type="button" [disabled]="!marcados().length || ocupado()" [loading]="ocupado()" (click)="guardar(a, { verdict: 'faltan_etiquetas', niveles_sin_etiqueta: marcados() })"><span class="p-button-label">Guardar{{ marcados().length ? ' (' + marcados().length + ')' : '' }}</span></button>
                          <button pButton type="button" class="p-button-text p-button-secondary" (click)="eligiendoNiveles.set(null)"><span class="p-button-label">Cancelar</span></button>
                        </div>
                      </fieldset>
                    } @else {
                      <div class="rv-acciones" role="group" [attr.aria-label]="'Qué encontraste en ' + a.code">
                        <button pButton type="button" [class.p-button-outlined]="a.veredicto?.verdict !== 'ok'" [attr.aria-pressed]="a.veredicto?.verdict === 'ok'" [disabled]="ocupado()" (click)="guardar(a, { verdict: 'ok' })"><span class="p-button-icon pi pi-check" aria-hidden="true"></span><span class="p-button-label">Existe y tiene etiqueta en cada nivel</span></button>
                        <button pButton type="button" class="p-button-outlined p-button-secondary" [attr.aria-pressed]="a.veredicto?.verdict === 'faltan_etiquetas'" [disabled]="ocupado() || !a.niveles.length" (click)="elegirNiveles(a)"><span class="p-button-icon pi pi-tag" aria-hidden="true"></span><span class="p-button-label">Faltan etiquetas</span></button>
                        <button pButton type="button" class="p-button-outlined p-button-secondary" [attr.aria-pressed]="a.veredicto?.verdict === 'no_existe'" [disabled]="ocupado()" (click)="guardar(a, { verdict: 'no_existe' })"><span class="p-button-icon pi pi-times" aria-hidden="true"></span><span class="p-button-label">No existe</span></button>
                      </div>
                      @if (a.veredicto?.verdict === 'faltan_etiquetas') {
                        <button pButton type="button" class="p-button-sm p-button-text" (click)="imprimir.emit()"><span class="p-button-icon pi pi-print" aria-hidden="true"></span><span class="p-button-label">Imprimir las que faltan</span></button>
                      }
                      @if (a.veredicto?.verdict === 'no_existe' && puedeDarDeBaja()) {
                        @if (porDarDeBaja() === a.code) {
                          <div class="rv-confirma" role="alertdialog" [attr.aria-labelledby]="'rv-cf-' + a.code">
                            <p [id]="'rv-cf-' + a.code">¿Quitar {{ a.code }} del mapa? Sus {{ a.niveles.length }} niveles quedan dados de baja. No se puede si algún producto asignado ahí tiene existencia: primero hay que cambiarlo de lugar.</p>
                            <div class="rv-acciones">
                              <button pButton type="button" class="p-button-danger" [disabled]="ocupado()" [loading]="ocupado()" (click)="darDeBaja(a)"><span class="p-button-label">Sí, quitarlo del mapa</span></button>
                              <button pButton type="button" class="p-button-text p-button-secondary" (click)="porDarDeBaja.set(null)"><span class="p-button-label">No</span></button>
                            </div>
                          </div>
                        } @else {
                          <button pButton type="button" class="p-button-sm p-button-text p-button-danger rv-baja" (click)="porDarDeBaja.set(a.code)"><span class="p-button-icon pi pi-trash" aria-hidden="true"></span><span class="p-button-label">Quitar {{ a.code }} del mapa</span></button>
                        }
                      }
                    }
                  }
                  @if (errorDe()?.rack === a.code) { <p class="rv-bad" role="alert">{{ errorDe()?.texto }}</p> }
                </li>
              }
            </ol>

            @if (av().revisados === av().total) {
              <form class="rv-fin" (ngSubmit)="terminar()" aria-labelledby="rv-fin-h">
                <h3 id="rv-fin-h">Todos revisados. Una pregunta más y terminas</h3>
                <label for="rv-fuera">¿Cuántos anaqueles viste en el piso que NO están en esta lista?</label>
                <input pInputText id="rv-fuera" name="fuera" type="text" inputmode="numeric" autocomplete="off" class="rv-fuera" [ngModel]="fuera()" (ngModelChange)="fuera.set(aNumero($event))" aria-describedby="rv-fuera-ayuda" />
                <span id="rv-fuera-ayuda" class="rv-sub">0 si ninguno. Si hay, escribe dónde están para darlos de alta en «Captura masiva».</span>
                @if ((fuera() ?? 0) > 0) {
                  <label for="rv-nota">¿Dónde están?</label>
                  <input pInputText id="rv-nota" name="nota" autocomplete="off" maxlength="500" [ngModel]="nota()" (ngModelChange)="nota.set($event)" />
                }
                @if (errorAccion(); as e) { <p class="rv-bad" role="alert">{{ e }}</p> }
                <button pButton type="submit" [disabled]="ocupado()" [loading]="ocupado()"><span class="p-button-label">Terminar la revisión</span></button>
              </form>
            } @else if (errorAccion(); as e) {
              <p class="rv-bad" role="alert">{{ e }}</p>
            }
          }
        }
      </app-load-state>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .rv { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-4); border: 1px solid var(--border-color); border-radius: var(--r-lg); }
    .rv-head { display: flex; justify-content: space-between; gap: var(--sp-3); align-items: flex-start; flex-wrap: wrap; }
    .rv-head h2 { font-size: var(--fs-lg); font-weight: 700; margin: 0; }
    .rv-sub { font-size: var(--fs-xs); color: var(--text-muted); margin: 0; }
    .rv-aviso { margin: 0; font-size: var(--fs-sm); color: var(--text-main); }
    .rv-bad { margin: 0; font-size: var(--fs-sm); color: var(--bad-fg); }
    .rv-resumen { display: flex; flex-direction: column; gap: var(--sp-2); align-items: flex-start; }
    .rv-frase { margin: 0; font-size: var(--fs-body); font-weight: 700; color: var(--text-main); }
    .rv-empezar { align-self: flex-start; }
    .rv-avance { display: flex; flex-direction: column; gap: var(--sp-1); }
    progress { inline-size: 100%; block-size: .5rem; accent-color: var(--action); }
    .rv-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .rv-rack { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); scroll-margin-top: var(--sp-6); }
    .rv-rack.es-siguiente { border-color: var(--action); box-shadow: 0 0 0 1px var(--action); }
    .rv-rack-head { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: baseline; }
    .rv-code { font-family: var(--font-mono); font-size: var(--fs-lg); font-weight: 700; color: var(--text-main); }
    .rv-sigue { font-size: var(--fs-xs); font-weight: 700; color: var(--text-main); border: 1px solid var(--action); border-radius: var(--r-pill); padding: 0 var(--sp-2); }
    .rv-estado { margin: 0; font-size: var(--fs-sm); color: var(--text-main); display: flex; gap: var(--sp-1); align-items: baseline; flex-wrap: wrap; }
    .rv-acciones { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .rv-acciones button { min-block-size: 2.75rem; }
    .rv-niveles { border: 1px solid var(--border-color); border-radius: var(--r-md); padding: var(--sp-3); margin: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .rv-niveles legend { font-size: var(--fs-sm); font-weight: 700; padding: 0 var(--sp-1); }
    .rv-check { display: flex; gap: var(--sp-2); align-items: center; min-block-size: 2.75rem; font-size: var(--fs-sm); }
    .rv-check input { inline-size: 1.25rem; block-size: 1.25rem; accent-color: var(--action); }
    .rv-confirma { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3); border: 1px solid var(--bad-fg); border-radius: var(--r-md); }
    .rv-confirma p { margin: 0; font-size: var(--fs-sm); }
    .rv-baja { align-self: flex-start; }
    .rv-fin { display: flex; flex-direction: column; gap: var(--sp-2); padding-top: var(--sp-3); border-top: 1px solid var(--border-color); }
    .rv-fin h3 { margin: 0; font-size: var(--fs-body); font-weight: 700; }
    .rv-fin label { font-size: var(--fs-sm); color: var(--text-main); }
    .rv-fuera { max-inline-size: 8rem; }
    .rv-fin button { align-self: flex-start; }
  `],
})
export class UbicacionesRevisionMapaComponent implements OnInit {
  private readonly api = inject(AlmacenUbicacionesCatalogoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly warehouseId = input.required<string>();
  /** Marcar anaqueles: gestionar ubicaciones o supervisar inventario. */
  readonly puedeRevisar = input<boolean>(false);
  /** Quitar del mapa un anaquel que no existe: sólo gestionar ubicaciones. */
  readonly puedeDarDeBaja = input<boolean>(false);
  readonly cerrar = output<void>();
  /** Abrir «Imprimir etiquetas» del mapa. */
  readonly imprimir = output<void>();
  /** Algo del catálogo cambió (se dio de baja un anaquel): el mapa vuelve a leer. */
  readonly cambioElMapa = output<void>();

  readonly datos = signal<MapReviewResponse | null>(null);
  readonly cargando = signal(false);
  readonly errorCarga = signal<string | null>(null);
  readonly ocupado = signal(false);
  readonly errorAccion = signal<string | null>(null);
  readonly errorDe = signal<{ rack: string; texto: string } | null>(null);
  readonly zona = signal<LocationZone>('T');
  readonly eligiendoNiveles = signal<string | null>(null);
  readonly marcados = signal<number[]>([]);
  readonly porDarDeBaja = signal<string | null>(null);
  readonly fuera = signal<number | null>(0);
  readonly nota = signal('');

  private readonly anaqueles = computed(() => {
    const d = this.datos();
    return d?.medido ? d.anaqueles : [];
  });
  readonly av = computed(() => avance(this.anaqueles()));
  readonly deLaZona = computed(() => this.anaqueles().filter((a) => a.zona === this.zona()));
  readonly siguiente = computed(() => siguientePendiente(this.anaqueles(), this.zona()));
  readonly porImprimir = computed(() => etiquetasPorImprimir(this.anaqueles()));
  readonly listaPorImprimir = computed(() => enLista(this.porImprimir().flatMap((x) => x.codigos)));
  /** Lo primero que se ve: cuánto va, cuánto falta y lo que ya se encontró. */
  readonly kpis = computed<MetricStripItem[]>(() => {
    const a = this.av();
    const v = this.anaqueles().map((x) => x.veredicto?.verdict);
    const faltan = v.filter((x) => x === 'faltan_etiquetas').length;
    const noExisten = v.filter((x) => x === 'no_existe').length;
    return [
      { label: 'Anaqueles revisados', value: a.revisados, sub: 'de ' + a.total + ' en el mapa' },
      { label: 'Por revisar', value: a.total - a.revisados, sub: a.total - a.revisados ? 'sigue el marcado' : 'ya puedes terminar' },
      { label: 'Con etiquetas por imprimir', value: faltan, tone: faltan ? 'warn' : undefined },
      { label: 'No existen', value: noExisten, tone: noExisten ? 'bad' : undefined },
    ];
  });

  readonly zonaOpts = computed<SegOption[]>(() => {
    const a = this.av();
    const opt = (z: LocationZone, nombre: string): SegOption => ({ value: z, label: `${nombre} · ${a.pendientesPorZona[z] ? a.pendientesPorZona[z] + ' por revisar' : 'lista'}` });
    return [a.totalPorZona.T ? opt('T', 'Tienda') : null, a.totalPorZona.B ? opt('B', 'Bodega') : null].filter((x): x is SegOption => !!x);
  });

  ngOnInit(): void { this.cargar(); }

  cargar(): void {
    this.cargando.set(true);
    this.errorCarga.set(null);
    this.api.mapReview(this.warehouseId()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.cargando.set(false); this.aplicar(d, true); },
      error: (e: HttpErrorResponse) => { this.cargando.set(false); this.errorCarga.set(mensaje(e, 'No se pudo leer la revisión del mapa.')); },
    });
  }

  private aplicar(d: MapReviewResponse, elegirZona: boolean): void {
    this.datos.set(d);
    if (elegirZona && d.medido) this.zona.set(zonaInicial(avance(d.anaqueles)));
  }

  empezar(): void {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.errorAccion.set(null);
    this.api.startMapReview(this.warehouseId()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.ocupado.set(false); this.fuera.set(0); this.nota.set(''); this.aplicar(d, true); this.irAlSiguiente(); },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.errorAccion.set(mensaje(e, 'No se pudo empezar la revisión.')); },
    });
  }

  elegirNiveles(a: MapReviewRack): void {
    this.eligiendoNiveles.set(a.code);
    this.marcados.set(a.veredicto?.verdict === 'faltan_etiquetas' ? [...a.veredicto.niveles_sin_etiqueta] : []);
  }

  alternar(n: number): void {
    this.marcados.update((m) => (m.includes(n) ? m.filter((x) => x !== n) : [...m, n].sort((x, y) => x - y)));
  }

  guardar(a: MapReviewRack, body: MapReviewVerdictBody): void {
    const d = this.datos();
    if (!d?.medido || !d.revision || this.ocupado()) return;
    // Idempotencia visual: se apaga en el mismo toque, antes de la respuesta.
    this.ocupado.set(true);
    this.errorDe.set(null);
    this.api.setRackVerdict(d.revision.id, a.code, body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (rack) => {
        this.ocupado.set(false);
        this.eligiendoNiveles.set(null);
        this.reemplazar(rack);
        this.irAlSiguiente();
      },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.errorDe.set({ rack: a.code, texto: mensaje(e, `No se guardó ${a.code}.`) }); },
    });
  }

  darDeBaja(a: MapReviewRack): void {
    const d = this.datos();
    if (!d?.medido || !d.revision || this.ocupado()) return;
    this.ocupado.set(true);
    this.errorDe.set(null);
    this.api.deactivateRack(d.revision.id, a.code).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.ocupado.set(false); this.porDarDeBaja.set(null); this.cambioElMapa.emit(); this.cargar(); },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.porDarDeBaja.set(null); this.errorDe.set({ rack: a.code, texto: mensaje(e, `No se quitó ${a.code} del mapa.`) }); },
    });
  }

  terminar(): void {
    const d = this.datos();
    if (!d?.medido || !d.revision || this.ocupado()) return;
    const err = errorAlTerminar(this.fuera(), this.nota());
    if (err) { this.errorAccion.set(err); return; }
    this.ocupado.set(true);
    this.errorAccion.set(null);
    this.api.finishMapReview(d.revision.id, { fuera_del_mapa: this.fuera() ?? 0, nota: this.nota().trim() || null }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.ocupado.set(false); this.aplicar(r, false); },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.errorAccion.set(mensaje(e, 'No se pudo terminar la revisión.')); },
    });
  }

  private reemplazar(rack: MapReviewRack): void {
    const d = this.datos();
    if (!d?.medido) return;
    this.datos.set({ ...d, anaqueles: d.anaqueles.map((x) => (x.code === rack.code ? rack : x)) });
  }

  /** Lleva la vista al siguiente anaquel por revisar: la persona no busca dónde se quedó. */
  private irAlSiguiente(): void {
    const s = this.siguiente();
    if (!s) return;
    queueMicrotask(() => {
      const el = this.host.nativeElement.querySelector<HTMLElement>(`#rv-${s}`);
      if (!el) return;
      const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      try { el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }); } catch { el.scrollIntoView(); }
      el.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    });
  }

  aNumero(v: string): number | null {
    const t = String(v ?? '').trim();
    if (!t) return null;
    const n = Number(t.replace(/\s/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  codigos(a: MapReviewRack): string { return a.niveles.map((n) => n.code).join(', '); }
  texto(v: Parameters<typeof textoVeredicto>[0], n: number[]): string { return textoVeredicto(v, n); }
  frase(r: Parameters<typeof fraseDelResumen>[0]): string { return fraseDelResumen(r); }
}

function mensaje(e: HttpErrorResponse, porOmision: string): string {
  const m = e.error?.message;
  return typeof m === 'string' && m ? m : porOmision;
}
