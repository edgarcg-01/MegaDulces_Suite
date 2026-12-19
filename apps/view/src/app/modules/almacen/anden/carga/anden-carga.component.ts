import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ButtonModule } from 'primeng/button';
import { timeout } from 'rxjs';
import type { EmbarquePorRecibir } from '@megadulces/contracts';
import { ReceivingLoadService } from '../../receiving-load.service';
import { motivoHttp, type ErrorHttpLike } from '../../shared/http-motivo';
import { TOPE, esSinRed } from '../anden-offline';
import { diasDesde, hoyMexico } from '../dia-mx';
import { AndenCierreComponent } from './anden-cierre.component';
import { AndenContarComponent } from './anden-contar.component';
import { AndenDiferenciasComponent } from './anden-diferencias.component';
import { RecepcionEtiquetasSocketService } from '../../recepcion-etiquetas-socket.service';
import { CargaEnCursoService } from './carga-en-curso.service';

/** A qué carga se entra: qué sucursal recibe y de dónde viene. */
export interface DestinoDeCarga {
  warehouse: string;
  origin: string;
  origin_name: string;
  /** Se viene de «Incompletos»: si alguien ya la cuenta, se entra directo a contar. */
  seguir?: boolean;
}

/**
 * `[PQ.190]` Recibir una carga de traspaso: cuáles embarques vienen en el camión, contar, ver las diferencias y cerrar.
 *
 * DT29: se dicen por folio y día, los del papel del chofer, sin lo que traen (se cuenta a ciegas). Vienen todos marcados y
 * se desmarca el que no llegó. Si alguien ya está contando, vienen marcados sólo los suyos: quien llega a ayudar entra a la
 * misma carga con un toque.
 */
@Component({
  selector: 'app-anden-carga',
  standalone: true,
  imports: [AndenCierreComponent, AndenContarComponent, AndenDiferenciasComponent, ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (carga.carga()) {
      @if (carga.cierre(); as x) {
        <app-anden-cierre [cierre]="x" (salir)="salir()" />
      } @else if (!carga.cerrada() && carga.resultado(); as r) {
        <app-anden-diferencias [resultado]="r" />
      } @else {
        <app-anden-contar [regreso]="regreso()" (salir)="salir()" />
      }
    } @else {
      <div class="ae">
        <button type="button" class="ae-bt" (click)="volver.emit()">← {{ regreso() }}</button>
        <h2 class="ae-de">De {{ destino().origin_name }}</h2>
        @if (cargando()) {
          <p class="ae-tx" role="status">Buscando los embarques…</p>
        } @else if (!embarques().length) {
          <p class="ae-tx" role="alert">{{ error() || 'Ya no hay embarques por recibir de ahí.' }}</p>
          <button type="button" class="ae-bt" (click)="buscar()">Reintentar</button>
        } @else {
          <fieldset class="ae-fs" [disabled]="abriendo()">
            <legend class="ae-q">¿Cuáles vienen en el camión?</legend>
            @for (e of embarques(); track e.ref) {
              <label class="ae-row">
                <input type="checkbox" [checked]="marcados().has(e.ref)" (change)="alternar(e.ref)" />
                <span class="ae-fol">Embarque {{ e.shipment }}</span>
                <span class="ae-dia">salió {{ dia(e.day) }}</span>
                @if (e.counting) { <span class="ae-chip">ya se está contando</span> }
              </label>
            }
          </fieldset>
          <div class="ae-pie">
            @if (error(); as m) { <p class="ae-tx ae-mal" role="alert">{{ m }}</p> }
            <div class="ae-fila">
              @if (embarques().length > 2) {
                <button type="button" class="ae-bt" [disabled]="abriendo()" (click)="todos()">{{ marcados().size ? 'Desmarcar todos' : 'Marcar todos' }}</button>
              }
              <button pButton type="button" class="ae-go" [disabled]="!marcados().size || abriendo()" (click)="abrir()">{{ boton() }}</button>
            </div>
          </div>
        }
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .ae { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-2); }
    .ae p { margin: 0; }
    .ae-de { margin: 0; font-size: var(--fs-h2); font-weight: var(--fw-bold); line-height: 1.2; text-wrap: balance; }
    .ae-tx { font-size: var(--fs-sm); line-height: 1.45; color: var(--text-muted); }
    .ae-mal { color: var(--bad-soft-fg); }
    .ae-bt {
      min-height: 44px; padding: 0 var(--sp-3); cursor: pointer;
      background: var(--card-bg); color: var(--text-main); border: 1px solid var(--border-color); border-radius: var(--r-md);
      font: inherit; font-size: var(--fs-sm); font-weight: var(--fw-bold);
    }
    .ae-bt:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ae-fs { width: 100%; min-width: 0; margin: 0; padding: 0; border: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .ae-q { padding: 0; margin-bottom: var(--sp-2); font-size: var(--fs-h3); font-weight: var(--fw-medium); }
    .ae-row {
      display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 2px var(--sp-3);
      min-height: 52px; padding: var(--sp-2) var(--sp-3); box-sizing: border-box; cursor: pointer;
      background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md);
    }
    .ae-row:has(input:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    .ae-row input { width: 1.5rem; height: 1.5rem; margin: 0; accent-color: var(--action); cursor: pointer; }
    .ae-fol { font-size: var(--fs-body); font-weight: var(--fw-bold); font-variant-numeric: tabular-nums; }
    .ae-dia { font-size: var(--fs-sm); color: var(--text-muted); text-align: right; }
    .ae-chip { grid-column: 2 / 4; font-size: var(--fs-xs); color: var(--text-muted); }
    /* Con veinte embarques la lista pasa de una pantalla: el botón se queda al alcance del pulgar. */
    .ae-pie {
      position: sticky; bottom: 0; z-index: 1; width: 100%; box-sizing: border-box;
      display: flex; flex-direction: column; gap: var(--sp-2);
      padding: var(--sp-2) 0 calc(var(--sp-2) + env(safe-area-inset-bottom)); background: var(--layout-bg);
    }
    .ae-fila { display: flex; gap: var(--sp-2); }
    .ae-go { flex: 1; min-height: 52px; justify-content: center; font-weight: var(--fw-bold); }
  `],
})
export class AndenCargaComponent implements OnInit {
  private readonly api = inject(ReceivingLoadService);
  private readonly destroyRef = inject(DestroyRef);
  readonly carga = inject(CargaEnCursoService);

  readonly destino = input.required<DestinoDeCarga>();
  /** A dónde lleva el botón de regreso: la sucursal de la que se vino, o la lista de sucursales. */
  readonly regreso = input('Sucursales');
  readonly volver = output<void>();

  readonly embarques = signal<EmbarquePorRecibir[]>([]);
  readonly marcados = signal<ReadonlySet<string>>(new Set());
  readonly cargando = signal(false);
  readonly abriendo = signal(false);
  readonly error = signal<string | null>(null);

  readonly boton = computed(() => {
    const n = this.marcados().size;
    if (this.abriendo()) return 'Abriendo…';
    return n ? `Contar ${n} ${n === 1 ? 'embarque' : 'embarques'}` : 'Marca los que vienen';
  });

  private readonly hoy = hoyMexico();

  constructor() {
    // `[PQ.199]` La PC se anuncia como impresora: lo que se cierre en el teléfono de la misma persona sale aquí (DR16).
    // El teléfono no abre el canal aquí: sólo lo necesita si hay cajas por etiquetar (lo abre «Diferencias»).
    if (!this.carga.imprimeAqui) return;
    const canal = inject(RecepcionEtiquetasSocketService);
    canal.conectar(true);
    const sub = canal.etiquetas$.subscribe((e) => this.carga.imprimirEtiquetas([e]));
    this.destroyRef.onDestroy(() => { sub.unsubscribe(); canal.desconectar(); });
  }

  ngOnInit(): void {
    if (this.carga.carga()) this.carga.retomar();
    else this.buscar(this.destino().seguir);
  }

  buscar(seguir = false): void {
    const d = this.destino();
    this.cargando.set(true);
    this.error.set(null);
    this.api.embarques(d.warehouse, d.origin).pipe(timeout(TOPE.lectura), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        const van = r.shipments.filter((e) => e.counting);
        this.embarques.set(r.shipments);
        this.marcados.set(new Set((van.length ? van : r.shipments).map((e) => e.ref)));
        this.cargando.set(false);
        if (seguir && van.length) this.abrir();
      },
      error: (e) => {
        this.embarques.set([]);
        this.cargando.set(false);
        this.error.set(this.motivo(e, 'leer los embarques'));
      },
    });
  }

  alternar(ref: string): void {
    this.marcados.update((m) => {
      const s = new Set(m);
      if (!s.delete(ref)) s.add(ref);
      return s;
    });
  }

  todos(): void {
    this.marcados.set(new Set(this.marcados().size ? [] : this.embarques().map((e) => e.ref)));
  }

  abrir(): void {
    if (this.abriendo() || !this.marcados().size) return;
    const d = this.destino();
    this.abriendo.set(true);
    this.error.set(null);
    this.api.abrir({ warehouse: d.warehouse, origin: d.origin, shipments: [...this.marcados()] })
      .pipe(timeout(TOPE.escritura), takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (c) => {
          this.abriendo.set(false);
          this.carga.entrar(c);
        },
        error: (e) => {
          this.abriendo.set(false);
          if ((e as { error?: { error?: string } })?.error?.error === 'embarque_no_pendiente') {
            this.sinLosQueYaNo();
            return;
          }
          this.error.set(this.motivo(e, 'abrir la carga'));
        },
      });
  }

  /** Alguno se recibió en otro equipo: se quita ése, se dice cuál y lo demás se queda marcado como estaba. */
  private sinLosQueYaNo(): void {
    const d = this.destino();
    const antes = this.embarques();
    const marcados = this.marcados();
    this.abriendo.set(true);
    this.api.embarques(d.warehouse, d.origin).pipe(timeout(TOPE.lectura), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        const hay = new Set(r.shipments.map((e) => e.ref));
        const ya = antes.filter((e) => marcados.has(e.ref) && !hay.has(e.ref)).map((e) => e.shipment);
        this.abriendo.set(false);
        this.embarques.set(r.shipments);
        this.marcados.set(new Set([...marcados].filter((x) => hay.has(x))));
        this.error.set(
          !ya.length ? 'La lista cambió. Revísala.'
            : ya.length === 1 ? `El embarque ${ya[0]} ya no está por recibir.`
              : `Los embarques ${ya.slice(0, -1).join(', ')} y ${ya.at(-1)} ya no están por recibir.`,
        );
      },
      error: (e) => {
        this.abriendo.set(false);
        this.error.set(this.motivo(e, 'leer los embarques'));
      },
    });
  }

  salir(): void {
    this.carga.salir();
    this.volver.emit();
  }

  /** «hoy», «ayer», «lun 14 dic». */
  dia(day: string): string {
    const n = diasDesde(day, this.hoy);
    if (n === 0) return 'hoy';
    if (n === 1) return 'ayer';
    return new Date(`${day}T12:00:00Z`)
      .toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
      .replace(/,/g, '');
  }

  private motivo(e: unknown, accion: string): string {
    return esSinRed(e) ? 'Sin conexión. Para abrir una carga hace falta señal.' : motivoHttp(e as ErrorHttpLike, accion);
  }
}
