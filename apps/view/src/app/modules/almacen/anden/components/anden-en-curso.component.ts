import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { AndenValeEnCurso } from '../../receiving-session.service';
import { SucursalPipe } from '../../../../shared/pipes/sucursal.pipe';
import { diasDesde, hoyMexico } from '../dia-mx';

/** Una carga de traspaso a medio contar. */
export interface CargaIncompleta {
  warehouse: string;
  origin: string;
  origin_name: string;
  embarques: number;
  created_at: string;
  /** Sus vales, para saber qué de lo leído en este equipo es de esta carga. */
  session_ids: string[];
}

/** `[PQ.190]` Una lectura que este equipo todavía no manda, o que espera a la persona, y de qué vales es. */
export interface LecturaPendiente {
  ids: string[];
  porResolver: boolean;
}

/**
 * Andén · **los vales que quedaron a medias** (`[WMS-REC.17]`).
 *
 * Existe para poder **cambiar de camión**: llega un segundo camión mientras se fecha el
 * primero, el bodeguero lo atiende y después vuelve al primero. Antes eso no tenía camino:
 * un vale abierto sale del menú de pendientes (ya tiene sesión), y sólo el borrador local del
 * mismo equipo lo recordaba — y sólo el último.
 *
 * Va ARRIBA del menú de sucursales porque es trabajo ya empezado: terminarlo es más barato
 * que abrir otro. Si no hay nada a medias, no ocupa ni un renglón.
 *
 * **Lo que falta se dice en renglones por fechar**, no en piezas: es lo que el bodeguero ve
 * dentro del vale, y un "faltan 2" se reconoce de un vistazo.
 *
 * **`[PQ.190]` Los vales de una carga de traspaso son UN renglón**: se cuentan juntos y a ciegas, así
 * que ni se abren por separado ni se dice cuánto les falta.
 */
@Component({
  selector: 'app-anden-en-curso',
  standalone: true,
  imports: [DecimalPipe, SucursalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (vales().length) {
      <section class="ec" aria-label="Vales incompletos">
        <div class="ec-cab">
          <span>Incompletos</span>
          <span>{{ cargas().length + sueltos().length | number }} sin terminar · toca uno para seguir</span>
        </div>
        <ul class="ec-lista">
          @for (c of cargas(); track c.warehouse + '/' + c.origin) {
            <li>
              <button type="button" class="ec-row" [disabled]="abriendo()" (click)="retomarCarga.emit(c)">
                <span class="ec-carga">De {{ c.origin_name }}</span>
                <span class="ec-chip ec-tr">Traspaso</span>
                <span class="ec-det">{{ c.embarques | number }} {{ c.embarques === 1 ? 'embarque abierto' : 'embarques abiertos' }} · {{ c.warehouse | sucursal }}</span>
                <span class="ec-quien">
                  @if (faltaDe(c); as f) { <span class="ec-envio">{{ f }}</span> · }
                  {{ desde(c.created_at) }}
                </span>
              </button>
            </li>
          }
          @for (v of sueltos(); track v.id) {
            <li>
              <button type="button" class="ec-row" [disabled]="abriendo()" (click)="retomar.emit(v)">
                <span class="ec-fol">{{ v.folio }}</span>
                <span class="ec-chip" [class.ec-tr]="v.origin.kind === 'transfer'">{{ v.origin.label }}</span>
                <span class="ec-det">
                  {{ v.origin.name || v.documento || 'Vale manual' }}
                  @if (v.warehouse_name) { · {{ v.warehouse_name }} } @else if (v.warehouse_code) { · {{ v.warehouse_code | sucursal }} }
                </span>
                <span class="ec-pend" [class.ec-ok]="!v.por_fechar">
                  @if (v.por_fechar) { faltan {{ v.por_fechar | number }} } @else { todo fechado }
                </span>
                <span class="ec-quien">
                  @if (porEnviar().has(v.id)) { <span class="ec-envio">por mandar</span> · }
                  {{ desde(v.created_at) }}@if (v.abierto_por) { · lo abrió {{ v.abierto_por }} }
                </span>
              </button>
            </li>
          }
        </ul>
      </section>
    } @else if (error()) {
      <!-- Si la lista no se pudo leer se dice: callarlo haría creer que no hay nada a medias. -->
      <p class="ec-mal">No se pudieron leer los vales incompletos: {{ error() }}</p>
    }
  `,
  styles: [`
    :host { display: block; }
    .ec { display: flex; flex-direction: column; gap: var(--sp-1); margin-bottom: var(--sp-3); }
    .ec-cab {
      display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-2); padding: 0 2px;
      font-size: var(--fs-micro); color: var(--text-faint);
    }
    .ec-cab span:first-child { font-weight: var(--fw-bold); letter-spacing: .09em; text-transform: uppercase; }
    .ec-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .ec-row {
      display: grid; grid-template-columns: auto 1fr auto; gap: 3px var(--sp-2); align-items: center;
      width: 100%; padding: var(--sp-2) var(--sp-3); text-align: left; cursor: pointer;
      background: var(--card-bg); color: var(--text-main);
      border: 1px solid var(--border-color); border-left: 3px solid var(--action);
      border-radius: var(--r-md); font: inherit;
    }
    .ec-row:hover { border-color: var(--action); }
    .ec-row:disabled { opacity: .6; cursor: progress; }
    .ec-fol { grid-column: 1; font-size: var(--fs-body); font-weight: var(--fw-black);
      font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
    .ec-carga { grid-column: 1 / 3; font-size: var(--fs-body); font-weight: var(--fw-bold); line-height: 1.3; }
    .ec-carga + .ec-chip { grid-column: 3; justify-self: end; }
    .ec-chip {
      grid-column: 2; justify-self: start;
      font-size: var(--fs-micro); font-weight: var(--fw-bold); letter-spacing: .07em; text-transform: uppercase;
      padding: 2px 7px; border-radius: var(--r-pill);
      background: var(--surface-ground); color: var(--text-muted); border: 1px solid var(--border-color);
    }
    /* Mismo criterio que el chip del encabezado del vale: traspaso = ámbar, proveedor = neutro. */
    .ec-tr { background: var(--warn-soft-bg); color: var(--warn-soft-fg); border-color: transparent; }
    .ec-det { grid-column: 1 / 3; min-width: 0; font-size: var(--fs-xs); color: var(--text-muted);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ec-carga ~ .ec-det { white-space: normal; }
    .ec-pend { grid-column: 3; grid-row: 1; justify-self: end; font-size: var(--fs-xs); font-weight: var(--fw-bold);
      color: var(--warn-soft-fg); font-variant-numeric: tabular-nums; }
    .ec-ok { color: var(--ok-soft-fg); }
    .ec-quien { grid-column: 3; grid-row: 2; justify-self: end; font-size: var(--fs-micro); color: var(--text-faint); }
    /* [WMS-REC.20] Hecho sin conexión y todavía en este equipo. */
    .ec-envio { font-weight: var(--fw-bold); color: var(--warn-soft-fg); }
    .ec-mal {
      margin: 0 0 var(--sp-3); padding: var(--sp-2) var(--sp-3); border-radius: var(--r-sm);
      background: var(--bad-soft-bg, var(--surface-ground)); color: var(--bad-fg);
      font-size: var(--fs-xs); line-height: 1.45;
    }
  `],
})
export class AndenEnCursoComponent {
  readonly vales = input.required<AndenValeEnCurso[]>();
  readonly abriendo = input(false);
  readonly error = input<string | null>(null);
  /** `[WMS-REC.20]` Los vales con algo hecho sin conexión que todavía no se manda. */
  readonly porEnviar = input<ReadonlySet<string>>(new Set());
  /** `[PQ.190]` Lo leído en cargas que sigue en este equipo. */
  readonly lecturas = input<LecturaPendiente[]>([]);

  readonly retomar = output<AndenValeEnCurso>();
  readonly retomarCarga = output<CargaIncompleta>();

  readonly sueltos = computed(() => this.vales().filter((v) => !v.load));
  /** `[PQ.190]` Una por sucursal que recibe y origen, abierta desde el vale más viejo. */
  readonly cargas = computed<CargaIncompleta[]>(() => {
    const m = new Map<string, CargaIncompleta>();
    for (const v of this.vales()) {
      if (!v.load) continue;
      const k = `${v.load.warehouse}/${v.load.origin}`;
      const c = m.get(k);
      if (!c) m.set(k, { ...v.load, origin_name: v.origin.name || v.load.origin, embarques: 1, created_at: v.created_at, session_ids: [v.id] });
      else {
        c.embarques++;
        c.session_ids.push(v.id);
        if (v.created_at < c.created_at) c.created_at = v.created_at;
      }
    }
    return [...m.values()];
  });

  private readonly hoy = hoyMexico();

  /** «2 por mandar, 1 por resolver»: cajas que se leyeron y todavía no cuentan. */
  faltaDe(c: CargaIncompleta): string {
    const suyas = this.lecturas().filter((l) => l.ids.some((id) => c.session_ids.includes(id)));
    const resolver = suyas.filter((l) => l.porResolver).length;
    const mandar = suyas.length - resolver;
    return [mandar ? `${mandar} por mandar` : '', resolver ? `${resolver} por resolver` : ''].filter(Boolean).join(', ');
  }

  /**
   * `[WMS-REC.18]` Desde cuándo está abierto. Un incompleto de hace días es el que hay que ver
   * primero: el camión ya se fue y la mercancía sigue sin caducidad.
   */
  desde(createdAt: string): string {
    const d = diasDesde(createdAt, this.hoy);
    if (d === null || d <= 0) return 'abierto hoy';
    if (d === 1) return 'abierto ayer';
    return `abierto hace ${d} días`;
  }
}
