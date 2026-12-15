import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { DatePickerModule } from 'primeng/datepicker';
import type { SurtidorListaPedido, SurtidorListaResponse } from '@megadulces/contracts';
import { PickingService } from '../../reparto/picking.service';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { todayMx } from '../../../core/utils/mx-date';
import { motivoHttp } from '../shared/http-motivo';
import { sumarDiasIso } from '../pedidos-por-dia';
import {
  diasConPendiente, fechaDeIso, fechaLarga, gruposPorTomar, isoDeCelda, isoDeFecha, resumenDelDia, sePuedeTomar,
  sinSurtir, textoDeAccion, textoDeEstado, tomadosDelDia, tuyos,
} from '../surtir-lista.logica';

/**
 * Cada cuánto se vuelve a pedir la lista mientras se ve: la misma cadencia que Preventa (`SUCURSAL_CADA_MS`).
 * Antes cargaba una sola vez al entrar y un pedido recién autorizado no salía hasta tocar «Actualizar».
 * La cabecera del pedido llega de Kepler al ODS en un carril de ~1 s (`ops/k3s/27-ods-live-caja`), así que
 * el atraso lo ponía la pantalla.
 */
export const LISTA_CADA_MS = 30_000;

/**
 * `[GP.ST.1]` La lista del surtidor de Telemarketing: **la pantalla ES la lista** (Desarrollo, 2026-12-09: «un
 * listado de los pedidos que hay por tomar, no como inicia»). Abre con los pedidos de HOY que nadie trae,
 * por vendedora y el más viejo primero; un calendario abre los días anteriores. Lo que quedó sin surtir de
 * otro día no se mezcla, pero se avisa arriba con su fecha (`[MCP.24]`). Lo que surte otra persona va
 * plegado abajo; lo tuyo, arriba de todo.
 * Tocar «Tomar» no llama al servidor aquí: avisa al padre (Surtir), que lo toma y abre el surtido.
 */
@Component({
  selector: 'app-surtir-lista-tlmk',
  standalone: true,
  imports: [FormsModule, DatePickerModule, LoadStateComponent, MetricStripComponent, FreshnessPillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // El calendario se cierra con Escape (aunque el foco siga en el botón) y al tocar fuera: abierto tapaba la lista.
  host: { '(document:keydown.escape)': 'calAbierto.set(false)', '(document:click)': 'tocoFuera($event)' },
  template: `
    <section class="sl" aria-labelledby="sl-t">
      <!-- Lo que ya traes: arriba de todo y con el único botón de color. El servidor no deja traer dos. -->
      @for (t of mios(); track t.id) {
        <div class="sl-tuyo" role="status">
          <div class="sl-tuyo-t">
            <b>Estás surtiendo {{ t.customer_name || 'el pedido ' + t.folio }}</b>
            <span>{{ t.folio }} · {{ t.lines }} {{ t.lines === 1 ? 'producto' : 'productos' }}@if (t.fecha !== hoy) { · pedido del {{ fecha(t.fecha) }} }</span>
          </div>
          <button type="button" class="sl-seguir" [disabled]="!!ocupadoId()" (click)="tomar.emit(t)">
            @if (ocupadoId() === t.id) { <i class="pi pi-spin pi-spinner" aria-hidden="true"></i> }
            <span>Seguir surtiendo</span>
          </button>
        </div>
      }

      <!-- El día que se ve (hoy por defecto) y sus cifras. -->
      <div class="sl-dia">
        <div class="sl-cal-wrap">
          <button type="button" class="sl-fecha" [class.sl-fecha-on]="calAbierto()" aria-haspopup="dialog"
                  [attr.aria-expanded]="calAbierto()" (click)="calAbierto.set(!calAbierto())">
            <i class="pi pi-calendar" aria-hidden="true"></i><span>{{ fecha(dia()) }}</span>
            <i class="pi sl-car" [class.pi-chevron-down]="!calAbierto()" [class.pi-chevron-up]="calAbierto()" aria-hidden="true"></i>
          </button>
          @if (calAbierto()) {
            <div class="sl-cal" role="dialog" aria-label="Elegir el día de los pedidos">
              <p-datepicker [inline]="true" [ngModel]="diaFecha()" (ngModelChange)="elegirFecha($event)"
                            [minDate]="minFecha()" [maxDate]="maxFecha" [firstDayOfWeek]="1">
                <ng-template #date let-c>
                  <span class="sl-cal-d" [class.sl-cal-pend]="conPendiente().has(isoCelda(c))">{{ c.day }}</span>
                </ng-template>
              </p-datepicker>
              <p class="sl-cal-ley"><i aria-hidden="true"></i>quedaron pedidos sin surtir ese día</p>
              <button type="button" class="sl-tap sl-cal-hoy" (click)="verDia(hoy)">Volver a hoy</button>
            </div>
          }
        </div>
        @if (datos()) {
          <app-metric-strip class="sl-cifras" [items]="cifras()" density="compact" ariaLabel="Pedidos del día que ves" />
        }
      </div>

      @if (dia() !== hoy) {
        <p class="sl-pasado">Estás viendo un día anterior. <button type="button" class="sl-link" (click)="verDia(hoy)">Volver a hoy</button></p>
      } @else if (atraso(); as a) {
        <p class="sl-atras" role="status">
          <i class="pi pi-clock" aria-hidden="true"></i>
          <span>{{ a.texto }}</span>
          <button type="button" class="sl-link sl-link-atras" (click)="verDia(a.fecha)">{{ a.accion }}</button>
        </p>
      }

      <div class="sl-cab">
        <h2 id="sl-t" class="sl-t">Pedidos por tomar</h2>
        @if (!mios().length) {
          <button type="button" class="sl-link" [disabled]="tomandoSiguiente() || !!ocupadoId()" (click)="siguiente.emit()">
            {{ tomandoSiguiente() ? 'Buscando…' : 'Tomar el que más urge' }}
          </button>
        }
        <app-freshness-pill measures="fetch" [since]="cargadoEn()" [staleAfterSec]="300" />
        <button type="button" class="sl-link sl-link-mudo" [disabled]="cargando()" (click)="cargar()">
          <i class="pi pi-refresh" [class.pi-spin]="cargando()" aria-hidden="true"></i> Actualizar
        </button>
      </div>

      <app-load-state [loading]="cargando() && !datos()" [error]="error()" [isEmpty]="!!datos() && !grupos().length"
                      [skeletonRows]="4" emptyIcon="pi-check-circle" errorTitle="No se pudo cargar la lista de pedidos"
                      [emptyTitle]="dia() === hoy ? 'No hay pedidos por tomar hoy' : 'No quedaron pedidos por tomar de ese día'"
                      emptyHint="Cuando Crédito autorice un pedido de Telemarketing, aparece aquí." (retry)="cargar()">
        <div class="sl-tabla">
          <div class="sl-th" aria-hidden="true">
            <span>Cliente</span><span>Folio</span><span class="sl-n">Productos</span><span class="sl-n">Con impuestos</span><span>Hora</span><span></span>
          </div>
          @for (g of grupos(); track g.vendedor) {
            <h3 class="sl-vend">{{ g.vendedor }} <span class="sl-num">· {{ g.pedidos.length }}</span></h3>
            <ul class="sl-lista">
              @for (p of g.pedidos; track p.id) {
                <li class="sl-fila" [attr.data-estado]="p.estado">
                  <span class="sl-cli">
                    <span class="sl-cli-n">{{ p.customer_name || 'Cliente sin nombre' }}@if (nuevos().has(p.id)) { <span class="sl-nuevo">Nuevo</span> }</span>
                    @if (estado(p); as t) { <span class="sl-nota-fila" [class.sl-nota-off]="!puede(p)">{{ t }}</span> }
                  </span>
                  <span class="sl-d sl-fol">{{ p.folio }}</span>
                  <span class="sl-d sl-n">{{ p.lines }}</span>
                  <span class="sl-d sl-n">{{ p.total != null ? dinero(p.total) : '—' }}</span>
                  <span class="sl-d sl-hora" [class.sl-hora-atras]="dia() !== hoy">{{ p.hora || '—' }}</span>
                  <span class="sl-m">
                    {{ p.folio }} · {{ p.lines }} {{ p.lines === 1 ? 'producto' : 'productos' }}@if (p.total != null) { · {{ dinero(p.total) }} con impuestos }@if (p.hora) { · {{ p.hora }} }
                  </span>
                  <span class="sl-acc">
                    @if (puede(p)) {
                      @if (mios().length) {
                        <span class="sl-espera">al terminar el tuyo</span>
                      } @else {
                        <button type="button" class="sl-tomar" [disabled]="!!ocupadoId() || tomandoSiguiente()" (click)="tomar.emit(p)"
                                [attr.aria-label]="accion(p) + ' el pedido de ' + (p.customer_name || p.folio)">
                          @if (ocupadoId() === p.id) { <i class="pi pi-spin pi-spinner" aria-hidden="true"></i><span>Tomando…</span> }
                          @else { <span>{{ accion(p) }}</span> }
                        </button>
                      }
                    }
                  </span>
                </li>
              }
            </ul>
          }
        </div>
      </app-load-state>

      @if (tomados().length) {
        <details class="sl-otros">
          <summary>Ya se están surtiendo · {{ tomados().length }}</summary>
          <ul class="sl-lista">
            @for (p of tomados(); track p.id) {
              <li class="sl-otro"><span><b>{{ p.customer_name || 'Cliente sin nombre' }}</b> · {{ p.folio }}</span><span>{{ estado(p) }}</span></li>
            }
          </ul>
        </details>
      }

      <!-- Lo que llegó solo, dicho al lector de pantalla (la fila lo marca «Nuevo» a la vista). -->
      <p class="sr-only sl-aviso" aria-live="polite">{{ avisoNuevos() }}</p>

      @if (datos()?.atorados?.count; as n) {
        <p class="sl-nota">
          {{ n }} {{ n === 1 ? 'pedido autorizado' : 'pedidos autorizados' }} desde antes del {{ datos()?.desde }} no
          {{ n === 1 ? 'sale' : 'salen' }} aquí: búscalos en el Tablero de pedidos.
        </p>
      }
    </section>
  `,
  styles: [`
    :host { display: block; }
    .sl { display: flex; flex-direction: column; gap: var(--sp-3); }
    .sl-tap { display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-1); min-height: var(--tap-min, 44px);
      padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-sm); background: var(--card-bg);
      color: var(--text-main); font-size: var(--fs-body); font-weight: var(--fw-bold); cursor: pointer; }
    button:focus-visible, summary:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    button:disabled { opacity: .5; cursor: not-allowed; }

    /* Lo tuyo: borde y botón de acción (el único de la pantalla). */
    .sl-tuyo { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; padding: var(--sp-3);
      border: 2px solid var(--action); border-radius: var(--r-md); background: var(--card-bg); }
    .sl-tuyo-t { display: flex; flex-direction: column; gap: 2px; flex: 1 1 14rem; min-width: 0; }
    .sl-tuyo-t span { font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .sl-seguir { display: inline-flex; align-items: center; gap: var(--sp-2); min-height: var(--tap-min, 44px); padding: 0 var(--sp-4);
      border: 0; border-radius: var(--r-sm); background: var(--action); color: var(--action-ink); font-size: var(--fs-body);
      font-weight: var(--fw-bold); cursor: pointer; }
    .sl-seguir:not(:disabled):hover { background: var(--action-hover); }

    /* El día: botón de fecha que abre el calendario, y las cifras de ese día. */
    .sl-dia { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-3) var(--sp-5); padding-bottom: var(--sp-3);
      border-bottom: 1px solid var(--border-color); }
    .sl-cal-wrap { position: relative; }
    .sl-fecha { display: inline-flex; align-items: center; gap: var(--sp-2); min-height: var(--tap-min, 44px); padding: 0 var(--sp-3);
      border: 1px solid var(--border-color); border-radius: var(--r-sm); background: var(--card-bg); color: var(--text-main);
      font-size: var(--fs-body); font-weight: var(--fw-bold); cursor: pointer; }
    .sl-fecha-on { border-color: var(--text-main); box-shadow: inset 0 0 0 1px var(--text-main); }
    .sl-car { font-size: var(--fs-xs); color: var(--text-muted); }
    .sl-cal { position: absolute; z-index: 5; top: calc(100% + 6px); left: 0; padding: var(--sp-2); background: var(--card-bg);
      border: 1px solid var(--border-color); border-radius: var(--r-md); box-shadow: var(--shadow-float); }
    .sl-cal-d { position: relative; font-variant-numeric: tabular-nums; }
    .sl-cal-pend { font-weight: var(--fw-bold); color: var(--warn-soft-fg); }
    .sl-cal-pend::after { content: ''; position: absolute; left: 50%; bottom: -5px; width: 5px; height: 5px; margin-left: -2.5px;
      border-radius: 50%; background: var(--warn-soft-fg); }
    .sl-cal-ley { display: flex; align-items: center; gap: var(--sp-2); margin: var(--sp-2) var(--sp-1) 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .sl-cal-ley i { width: 6px; height: 6px; border-radius: 50%; background: var(--warn-soft-fg); }
    .sl-cal-hoy { width: 100%; margin-top: var(--sp-2); }
    .sl-cifras { flex: 1 1 14rem; min-width: 0; }

    /* Lo atrasado se separa pero a la vista (MCP.24); viendo otro día, cómo volver. */
    .sl-atras, .sl-pasado { display: flex; align-items: center; gap: var(--sp-2); margin: 0; padding: var(--sp-2) var(--sp-3);
      border-radius: var(--r-sm); font-size: var(--fs-sm); }
    .sl-atras { background: var(--warn-soft-bg); color: var(--warn-soft-fg); font-weight: 600; }
    .sl-pasado { background: var(--card-bg); border: 1px solid var(--border-color); color: var(--text-muted); }
    .sl-atras, .sl-pasado { flex-wrap: wrap; }
    .sl-link { margin-left: auto; min-height: var(--tap-min, 44px); padding: 0 var(--sp-2); border: 0; background: transparent;
      color: var(--text-main); font-size: var(--fs-sm); font-weight: var(--fw-bold); cursor: pointer; white-space: nowrap;
      text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--border-color); }
    .sl-link-atras { color: var(--warn-soft-fg); text-decoration-color: currentColor; }
    .sl-link-mudo { margin-left: 0; color: var(--text-muted); font-weight: 500; text-decoration: none; }

    .sl-cab { display: flex; align-items: center; flex-wrap: wrap; gap: 0 var(--sp-2); }
    .sl-t { margin: 0 auto 0 0; font-size: var(--fs-h3); font-weight: var(--fw-bold); }
    .sl-cab .sl-link { margin-left: 0; }

    /* La tabla: renglones con separador (no tarjetas sueltas); en angosto, folio/importe bajan a una línea. */
    .sl-tabla { container-type: inline-size; background: var(--card-bg); border: 1px solid var(--border-color);
      border-radius: var(--r-md); overflow: hidden; }
    .sl-th, .sl-fila { display: grid; grid-template-columns: minmax(0, 1fr) 4.75rem 4.5rem 6.5rem 3.75rem 6.5rem; gap: var(--sp-2);
      align-items: center; padding: 0 var(--sp-4); }
    .sl-th { min-height: 2.25rem; font-size: var(--fs-xs); color: var(--text-muted); text-transform: uppercase; letter-spacing: .05em;
      border-bottom: 1px solid var(--border-color); }
    .sl-n { text-align: right; font-variant-numeric: tabular-nums; }
    .sl-vend { margin: 0; padding: var(--sp-2) var(--sp-4); font-size: var(--fs-xs); font-weight: var(--fw-bold); text-transform: uppercase;
      letter-spacing: .05em; color: var(--text-muted); background: var(--layout-bg); border-bottom: 1px solid var(--border-color); }
    .sl-num { font-variant-numeric: tabular-nums; }
    .sl-lista { list-style: none; margin: 0; padding: 0; }
    .sl-fila { min-height: 3.25rem; padding-block: var(--sp-2); border-bottom: 1px solid var(--border-color); }
    .sl-lista:last-child .sl-fila:last-child { border-bottom: 0; }
    .sl-cli { display: flex; flex-direction: column; min-width: 0; }
    /* El cliente se lee entero (se parte en dos renglones si hace falta): es lo que el surtidor busca. */
    .sl-cli-n { font-weight: var(--fw-bold); overflow-wrap: anywhere; }
    .sl-nota-fila { font-size: var(--fs-xs); color: var(--text-main); }
    /* Llegó mientras la lista estaba abierta: discreto, con texto (no sólo color). */
    .sl-nuevo { display: inline-block; margin-left: var(--sp-2); padding: 0 var(--sp-2); border: 1px solid var(--border-color);
      border-radius: var(--r-sm); font-size: var(--fs-xs); font-weight: var(--fw-bold); color: var(--text-main); vertical-align: middle; }
    .sl-nota-off { color: var(--text-muted); }
    .sl-fol, .sl-hora { font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
    .sl-fol { color: var(--text-muted); }
    .sl-hora-atras { color: var(--warn-soft-fg); font-weight: var(--fw-bold); }
    .sl-m { display: none; }
    .sl-acc { justify-self: end; }
    .sl-tomar { display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-1); min-width: 5.5rem;
      min-height: var(--tap-min, 44px); padding: 0 var(--sp-3); border: 1px solid var(--text-main); border-radius: var(--r-sm);
      background: var(--card-bg); color: var(--text-main); font-size: var(--fs-body); font-weight: var(--fw-bold); cursor: pointer; }
    .sl-tomar:not(:disabled):hover { background: var(--hover-bg); }
    .sl-espera { font-size: var(--fs-sm); color: var(--text-muted); text-align: right; }
    @container (max-width: 40rem) {
      .sl-th { display: none; }
      .sl-fila { grid-template-columns: minmax(0, 1fr) auto; row-gap: 2px; }
      .sl-d { display: none; }
      .sl-m { display: block; grid-column: 1; font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
      .sl-acc { grid-column: 2; grid-row: 1 / span 3; }
    }

    .sl-otros summary { display: flex; align-items: center; min-height: var(--tap-min, 44px); font-size: var(--fs-sm);
      color: var(--text-muted); cursor: pointer; }
    .sl-otro { display: flex; justify-content: space-between; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); padding: var(--sp-2) 0;
      font-size: var(--fs-sm); color: var(--text-muted); border-top: 1px solid var(--border-color); }
    .sl-otro b { color: var(--text-main); }
    .sl-nota { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
  `],
})
export class SurtirListaTlmkComponent {
  private readonly api = inject(PickingService);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly warehouseId = input.required<string>();
  /** El pedido que el padre está tomando (muestra «Tomando…» y frena los demás botones). */
  readonly ocupadoId = input<string | null>(null);
  /** El padre está corriendo «Tomar el que más urge». */
  readonly tomandoSiguiente = input(false);
  /** Súbelo para que la lista se vuelva a pedir (p. ej. al cerrar un surtido). */
  readonly version = input(0);
  readonly tomar = output<SurtidorListaPedido>();
  /** «Tomar el que más urge»: el padre corre «Tomar siguiente». */
  readonly siguiente = output<void>();
  /** Si la lista ya muestra lo que traes (el padre esconde su aviso de «a medias» para no decirlo dos veces). */
  readonly hayTuyo = output<boolean>();

  readonly hoy = todayMx();
  readonly maxFecha = fechaDeIso(this.hoy);
  readonly datos = signal<SurtidorListaResponse | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  /** El día que se ve, `YYYY-MM-DD`: hoy al abrir; el calendario cambia a uno anterior. */
  readonly dia = signal(this.hoy);
  readonly calAbierto = signal(false);

  private readonly filas = computed(() => this.datos()?.data ?? []);
  readonly mios = computed(() => tuyos(this.filas()));
  readonly grupos = computed(() => gruposPorTomar(this.filas(), this.dia()));
  readonly tomados = computed(() => tomadosDelDia(this.filas(), this.dia()));
  readonly resumen = computed(() => resumenDelDia(this.filas(), this.dia()));
  /** Las cifras del día que se ve (la pieza compartida, no una tira hecha a mano). */
  readonly cifras = computed<MetricStripItem[]>(() => {
    const r = this.resumen();
    return [
      { label: 'Por tomar', value: r.porTomar, format: 'number' },
      { label: r.surtiendo === 1 ? 'Ya se surte' : 'Ya se surten', value: r.surtiendo, format: 'number', tone: 'muted' },
    ];
  });
  /** Cuándo llegó la lista: la edad que se puede afirmar (la del dato de Kepler no se mide aquí). */
  readonly cargadoEn = signal<Date | null>(null);
  private readonly pendientes = computed(() => diasConPendiente(this.filas(), this.hoy));
  readonly conPendiente = computed(() => new Set(this.pendientes().map((d) => d.fecha)));
  readonly diaFecha = computed(() => fechaDeIso(this.dia()));
  /** El primer día que trae la lista (la ventana del servidor); lo de antes lo dice la nota de atorados. */
  readonly minFecha = computed(() => fechaDeIso(this.datos()?.desde || sumarDiasIso(this.hoy, -7)));

  /** El aviso de lo que quedó sin surtir en días anteriores: cuántos, de cuándo y a qué día lleva. */
  readonly atraso = computed(() => {
    const dias = this.pendientes();
    if (!dias.length) return null;
    const n = dias.reduce((s, d) => s + d.n, 0);
    const cuantos = n === 1 ? '1 pedido quedó' : `${n} pedidos quedaron`;
    const ayer = sumarDiasIso(this.hoy, -1);
    const cuando = dias.length > 1 ? `en ${dias.length} días anteriores` : dias[0].fecha === ayer ? 'ayer' : `el ${fechaLarga(dias[0].fecha, this.hoy)}`;
    return { fecha: dias[0].fecha, texto: `${cuantos} sin surtir ${cuando}`, accion: dias.length > 1 ? 'Ver el más reciente' : 'Ver ese día' };
  });

  /** Pedidos por tomar que llegaron con la lista ya abierta (no los de la primera carga). */
  readonly nuevos = signal<ReadonlySet<string>>(new Set());
  /** Lo que se le dice al lector de pantalla cuando llega algo; vacío si no llegó nada. */
  readonly avisoNuevos = signal('');

  readonly puede = sePuedeTomar;
  readonly estado = textoDeEstado;
  readonly accion = textoDeAccion;
  readonly isoCelda = isoDeCelda;

  constructor() {
    // Otro almacén es otra lista: lo que trae no «llegó», así que se compara desde cero (antes de pedirla).
    let almacenPrevio: string | null = null;
    effect(() => {
      const w = this.warehouseId();
      this.version();
      untracked(() => {
        if (almacenPrevio !== null && w !== almacenPrevio) {
          this.datos.set(null);
          this.nuevos.set(new Set());
          this.avisoNuevos.set('');
        }
        almacenPrevio = w;
        if (w) this.cargar();
      });
    });
    effect(() => this.hayTuyo.emit(this.mios().length > 0));

    // Se recarga sola mientras se ve. La lista sólo existe con Surtir en «listo» (al surtir se destruye), así
    // que el reloj no corre durante un surtido. Con la pestaña oculta o sin señal no pide; al volver, pide ya.
    const reloj = setInterval(() => this.recargarSiSeVe(), LISTA_CADA_MS);
    const alVolver = () => this.recargarSiSeVe();
    document.addEventListener('visibilitychange', alVolver);
    this.destroyRef.onDestroy(() => {
      clearInterval(reloj);
      document.removeEventListener('visibilitychange', alVolver);
    });
  }

  private recargarSiSeVe(): void {
    if (document.visibilityState !== 'visible' || !navigator.onLine || this.cargando()) return;
    this.cargar(true);
  }

  fecha(f: string): string {
    return fechaLarga(f, this.hoy);
  }

  /** Un toque fuera del botón y del calendario lo cierra. */
  tocoFuera(e: Event): void {
    if (!this.calAbierto()) return;
    const t = e.target as Node | null;
    const wrap = this.el.nativeElement.querySelector('.sl-cal-wrap');
    if (t && wrap && !wrap.contains(t) && t.isConnected) this.calAbierto.set(false);
  }

  verDia(f: string): void {
    this.dia.set(f);
    this.calAbierto.set(false);
  }

  elegirFecha(f: Date | null): void {
    if (f instanceof Date) this.verDia(isoDeFecha(f));
  }

  /**
   * Pide la lista. `solo` = la recarga del reloj: si falla y ya había lista, la lista se queda (no se cambia por
   * el error) y la pastilla de frescura sigue contando desde la última carga buena, que es lo que se puede afirmar.
   */
  cargar(solo = false): void {
    const w = this.warehouseId();
    if (!w) return;
    this.cargando.set(true);
    this.api.listaSurtidor(w, 'TELEMARK').pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.marcarNuevos(this.datos(), r);
        this.datos.set(r);
        this.cargadoEn.set(new Date());
        this.error.set(null);
        this.cargando.set(false);
      },
      error: (e) => {
        if (!(solo && this.datos())) this.error.set(motivoHttp(e, 'cargar la lista de pedidos'));
        this.cargando.set(false);
      },
    });
  }

  /** Los por tomar que no venían en la carga anterior se marcan «Nuevo» y se anuncian. La primera carga no marca nada. */
  private marcarNuevos(antes: SurtidorListaResponse | null, ahora: SurtidorListaResponse): void {
    const vigentes = new Set(ahora.data.filter(sinSurtir).map((p) => p.id));
    const seguian = [...this.nuevos()].filter((id) => vigentes.has(id));
    if (!antes) {
      this.nuevos.set(new Set(seguian));
      return;
    }
    const previos = new Set(antes.data.map((p) => p.id));
    const llegaron = ahora.data.filter((p) => sinSurtir(p) && !previos.has(p.id));
    this.nuevos.set(new Set([...seguian, ...llegaron.map((p) => p.id)]));
    if (!llegaron.length) return;
    const uno = llegaron[0];
    this.avisoNuevos.set(
      llegaron.length === 1
        ? `Llegó un pedido nuevo: ${uno.customer_name || uno.folio}.`
        : `Llegaron ${llegaron.length} pedidos nuevos.`,
    );
  }

  dinero(n: number): string {
    return Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  }
}
