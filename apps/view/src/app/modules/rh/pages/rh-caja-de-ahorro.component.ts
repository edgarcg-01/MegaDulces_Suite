import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ToastModule } from 'primeng/toast';
import {
  conceptoDeAhorroEnPalabras, estadoDeSemanaEnPalabras,
  type BandejaDeSemanasHttp, type SemanaDeAhorroHttp, type SemanaEnLaBandejaHttp,
} from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { avisoDeDatoViejo, estaPendiente, pesos, semanaEnPalabras } from '../caja-de-ahorro-formato';

/**
 * `[CAH.1.2]` **Caja de ahorro** — qué semanas faltan por entrar al libro.
 *
 * Tipo de pantalla: **`bandeja`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta que cierra, en una
 * sola oración y sin «y»: **«¿qué semanas de caja de ahorro faltan por registrar?»**.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Qué ve al entrar, y en qué orden.** Primero el cuello real, que **no** es la lista: medido
 *    en prod el 2026-12-11, el recibo dejó de llegar hace 42 días, así que una bandeja corta se
 *    lee como «ya no falta nada» cuando lo que falta es el dato. Por eso arriba va el aviso, y
 *    recién después las semanas, **la más nueva primero** — que es la que se viene a registrar.
 * 2. **Qué NO ve.** Las **435 semanas** de historia (2018→hoy): la ventana es de 26 y se dice
 *    desde cuándo. Tampoco ve el `event_ref`, el identificador del asiento ni el repositorio del
 *    ODS: son palabras de ingeniería (regla 18), y ninguna decide nada aquí.
 * 3. **Accesibilidad.** Cada semana se abre al lado sin perder la lista, y ahí está **persona por
 *    persona** lo que se registraría, con su nombre —nunca su número de empleado solo— y su
 *    importe. Lo que detiene a una semana se dice en palabras, no por color: la fila lleva su
 *    pastilla con texto.
 * 4. **Ligas.** Viene del recibo de nómina de ContPAQi (`contpaqi_nom`), por la vista del ODS;
 *    va al libro de `cashbook`, donde cada peso queda con su cuenta. Lo que se registra acá es lo
 *    que después cuadra el Cuadre 3 vías.
 * 5. **Le toca a esta pantalla.** Sí: el acto de **registrar la semana** vive acá y en ningún otro
 *    lado. Quién puede hacerlo es Tesorería (`HR_CAJA_AHORRO_ASENTAR`); RH, Contabilidad y
 *    Dirección **miran** (`HR_CAJA_AHORRO_VER`). El alta de la persona y su cuota es `[CAH.1.1]`,
 *    otra pantalla.
 *
 * ── ⛔⛔ Lo que esta pantalla NO hace todavía, y por eso no lo promete ───────────────────────
 *
 * **No deshace.** El acto que revierte una semana registrada es `[CAH.1.3]` y no existe. Por eso
 * registrar **se confirma antes** y el texto dice que no se puede deshacer desde aquí: un botón
 * que promete lo contrario sería una afirmación falsa.
 *
 * *Medido en prod el 2026-12-11 (`system_identifier` 7688376744939610156): 435 semanas con dato,
 * 578 personas, **0 conflictos de importe en nueve años**, 0 semanas registradas todavía, y la
 * lista tarda 778 ms.*
 */
@Component({
  selector: 'app-rh-caja-de-ahorro',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [ConfirmationService, MessageService],
  imports: [
    ButtonModule, TableModule, TagModule, ConfirmDialogModule, ToastModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SidePeekComponent,
  ],
  template: `
    <section class="surf-page ca-page">
      <header class="surf-page-head">
        <div>
          <h1>Caja de ahorro</h1>
          <p class="ca-sub">Qué semanas faltan por entrar al libro.</p>
        </div>
        <app-freshness-pill measures="data" [since]="bandeja()?.datoRecibidoEl ?? null"
                            label="Recibo de nómina" [staleAfterSec]="604800" />
      </header>

      @if (aviso(); as a) {
        <p class="ca-aviso" role="status">
          <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
          <span>{{ a }}</span>
        </p>
      }

      <app-metric-strip [items]="kpis()" ariaLabel="Semanas de caja de ahorro" />

      <app-load-state [loading]="res.isLoading() && !bandeja()" [error]="error()"
                      [isEmpty]="!!bandeja() && !semanas().length" emptyIcon="pi-inbox"
                      emptyTitle="No hay semanas con dato"
                      [emptyHint]="pistaDelVacio()" (retry)="res.reload()">
        <div class="dt-scope">
        <p-table [value]="semanas()" dataKey="semana" [scrollable]="true" scrollHeight="flex"
                 class="surf-table surf-table--plain surf-table--sticky dt-stack"
                 [tableStyle]="{ 'min-width': '38rem' }">
          <ng-template #header>
            <tr>
              <th scope="col">Semana</th>
              <th scope="col">Personas</th>
              <th scope="col" class="comm-num">Ahorro</th>
              <th scope="col" class="comm-num">Préstamo</th>
              <th scope="col">Estado</th>
              <th scope="col" class="ca-acc"><span class="sr-only">Abrir</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-s>
            <tr class="ca-fila" tabindex="0" (click)="abrir(s)"
                (keydown.enter)="abrir(s)" (keydown.space)="abrir(s)">
              <td role="cell" class="dt-id">
                <span class="ca-semana">{{ enPalabras(s.semana) }}</span>
              </td>
              <td data-label="Personas" role="cell">{{ s.personas }}</td>
              <td data-label="Ahorro" role="cell" class="comm-num">{{ dinero(s.ahorro) }}</td>
              <td data-label="Préstamo" role="cell" class="comm-num">{{ dinero(s.prestamo) }}</td>
              <td data-label="Estado" role="cell">
                <p-tag [value]="estado(s)" [severity]="severidad(s)" />
              </td>
              <td class="ca-acc dt-actions" role="cell">
                <button pButton type="button" size="small" [text]="true"
                        (click)="abrir(s); $event.stopPropagation()">Ver</button>
              </td>
            </tr>
          </ng-template>
        </p-table>
        </div>
        <p class="ca-nota">Se muestran las semanas desde el {{ enPalabras(bandeja()?.desde ?? '') }}. Los importes son sin impuestos: un descuento de nómina no los lleva.</p>
      </app-load-state>

      <app-side-peek [open]="!!abierta()" (openChange)="cerrar($event)"
                     [title]="abierta() ? enPalabras(abierta()!.semana) : ''"
                     [subtitle]="subtitulo()" [width]="620">
        @if (abierta()) {
          <app-load-state [loading]="detalleRes.isLoading()" [error]="errorDetalle()"
                          [isEmpty]="!!detalle() && !detalle()!.asientos.length && !detalle()!.conflictos.length"
                          emptyIcon="pi-inbox" emptyTitle="Esta semana no tiene renglones"
                          emptyHint="Nadie ahorró ni pagó préstamo en esta semana, o el recibo todavía no llega."
                          (retry)="detalleRes.reload()">
            @if (detalle(); as d) {
              @if (d.conflictos.length) {
                <section class="ca-conflictos">
                  <h3>Lo que detiene esta semana</h3>
                  <ul>
                    @for (c of d.conflictos; track c.employeeCode + c.concepto) {
                      <li>
                        <span class="ca-c-quien">{{ c.employeeCode }}</span>
                        <span class="ca-c-motivo">{{ c.motivo }}</span>
                      </li>
                    }
                  </ul>
                  <p class="ca-c-pie">Mientras esto siga así, la semana no entra al libro.</p>
                </section>
              }

              @if (d.asientos.length) {
                <section class="ca-detalle">
                  <h3>Lo que se registraría</h3>
                  <table class="ca-tabla">
                    <thead>
                      <tr>
                        <th scope="col">Persona</th>
                        <th scope="col">Concepto</th>
                        <th scope="col" class="comm-num">Importe sin impuestos</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (a of d.asientos; track a.employeeCode + a.concepto) {
                        <tr>
                          <td>{{ a.nombre || a.employeeCode }}</td>
                          <td>{{ concepto(a.concepto) }}</td>
                          <td class="comm-num">{{ dinero(a.centavos) }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                  <p class="ca-universo">
                    {{ d.asientos.length }} de {{ d.renglonesLeidos }} renglones del recibo.
                    @if (d.copiasDescartadas) {
                      {{ d.copiasDescartadas }} eran copia del mismo recibo y no se contaron dos veces.
                    }
                  </p>
                </section>
              }

              @if (puedeAsentar) {
                <div class="ca-acciones">
                  <button pButton type="button" [disabled]="!d.puedeAsentarse || registrando()"
                          [loading]="registrando()" (click)="confirmar(d)">Registrar la semana</button>
                  @if (!d.puedeAsentarse) {
                    <span class="ca-porque">{{ porQueNo(d) }}</span>
                  }
                </div>
              }
            }
          </app-load-state>
        }
      </app-side-peek>

      <p-toast position="bottom-right" />
      <p-confirmDialog />
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .dt-scope { min-width: 0; }
    .ca-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .ca-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ca-aviso { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0;
                padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md);
                background: var(--warn-bg); color: var(--warn-fg); font-size: var(--fs-sm); }
    .ca-fila { cursor: pointer; }
    .ca-fila:focus-visible { outline: 2px solid var(--action); outline-offset: -2px; }
    .ca-semana { font-weight: var(--fw-medium); color: var(--fg-1); }
    .ca-nota { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .ca-conflictos { margin: 0 0 var(--sp-5); }
    .ca-conflictos h3, .ca-detalle h3 { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); }
    .ca-conflictos ul { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-2); }
    .ca-conflictos li { display: flex; flex-direction: column; gap: 2px; font-size: var(--fs-sm); }
    .ca-c-quien { font-weight: var(--fw-medium); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .ca-c-motivo { color: var(--bad-fg); }
    .ca-c-pie { margin: var(--sp-3) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .ca-tabla { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .ca-tabla th { text-align: left; font-weight: var(--fw-medium); color: var(--text-muted);
                   padding: var(--sp-1) var(--sp-2); border-bottom: 1px solid var(--border-color); }
    .ca-tabla td { padding: var(--sp-1) var(--sp-2); border-bottom: 1px solid var(--border-color); }
    .ca-tabla .comm-num { text-align: right; font-variant-numeric: tabular-nums; }
    .ca-universo { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .ca-acciones { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center;
                   margin: var(--sp-5) 0 0; padding-top: var(--sp-3); border-top: 1px solid var(--border-color); }
    .ca-porque { font-size: var(--fs-sm); color: var(--text-muted); }
    @media (pointer: coarse) { .ca-fila td { min-height: 44px; } }
  `],
})
export class RhCajaDeAhorroComponent {
  private readonly svc = inject(CajaDeAhorroService);
  private readonly confirmacion = inject(ConfirmationService);
  private readonly avisos = inject(MessageService);
  private readonly perms = inject(PermissionsService);

  /** Quién puede registrar. Quien no la tiene **no ve el botón**, no lo ve deshabilitado. */
  readonly puedeAsentar = this.perms.has(Permission.HR_CAJA_AHORRO_ASENTAR);

  readonly res = rxResource({ stream: () => this.svc.bandeja() });
  readonly bandeja = computed<BandejaDeSemanasHttp | null>(() => this.res.value() ?? null);
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar las semanas de caja de ahorro') : null;
  });

  readonly abierta = signal<SemanaEnLaBandejaHttp | null>(null);
  readonly registrando = signal(false);

  readonly detalleRes = rxResource({
    params: () => this.abierta()?.semana ?? undefined,
    stream: ({ params }) => this.svc.semana(params as string),
  });
  readonly detalle = computed<SemanaDeAhorroHttp | null>(() => this.detalleRes.value() ?? null);
  readonly errorDetalle = computed(() => {
    const e = this.detalleRes.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar el detalle de la semana') : null;
  });

  /** La más nueva primero: es la que se viene a registrar. El servidor ya las ordena así. */
  readonly semanas = computed(() => this.bandeja()?.semanas ?? []);

  readonly aviso = computed(() => avisoDeDatoViejo(this.bandeja()));

  readonly kpis = computed<MetricStripItem[]>(() => {
    const s = this.semanas();
    if (!this.bandeja()) return [];
    const pendientes = s.filter(estaPendiente);
    const detenidas = s.filter((x) => x.estado === 'detenida').length;
    let falta = 0n;
    for (const p of pendientes) {
      try { falta += BigInt(p.ahorro) + BigInt(p.prestamo); } catch { /* un importe ilegible no se suma */ }
    }
    return [
      { label: 'Por registrar', value: pendientes.length, format: 'number',
        sub: pendientes.length === 1 ? 'semana' : 'semanas' },
      { label: 'Detenidas', value: detenidas, format: 'number',
        tone: detenidas ? 'bad' : 'default', sub: 'hay que mirarlas antes' },
      { label: 'Falta registrar', value: pesos(falta.toString()), sub: 'sin impuestos · de lo que ya llegó' },
    ];
  });

  /** ⛔ Un vacío no se explica igual si el dato dejó de llegar que si nadie ahorró. */
  readonly pistaDelVacio = computed(() => {
    const b = this.bandeja();
    if (b && !b.ultimaSemanaConDato) return 'El recibo de nómina todavía no trae caja de ahorro.';
    return 'Ninguna semana de esta ventana tiene renglones de caja de ahorro.';
  });

  readonly subtitulo = computed(() => {
    const d = this.detalle();
    if (!d) return null;
    const n = new Set(d.asientos.map((a) => a.employeeCode)).size;
    return `${n} ${n === 1 ? 'persona' : 'personas'}`;
  });

  enPalabras(s: string): string { return semanaEnPalabras(s); }
  dinero(c: string): string { return pesos(c); }
  concepto(c: string): string { return conceptoDeAhorroEnPalabras(c); }
  estado(s: SemanaEnLaBandejaHttp): string { return estadoDeSemanaEnPalabras(s.estado); }

  /** El estado se dice con palabra **y** color; nunca sólo con color. */
  severidad(s: SemanaEnLaBandejaHttp): 'success' | 'danger' | 'warn' | 'info' {
    switch (s.estado) {
      case 'detenida': return 'danger';
      case 'asentada': return 'success';
      case 'parcial': return 'warn';
      default: return 'info';
    }
  }

  /** Por qué el botón está apagado, en palabras: un botón apagado sin razón es un callejón. */
  porQueNo(d: SemanaDeAhorroHttp): string {
    if (d.conflictos.length) return 'Primero hay que resolver lo que la detiene.';
    if (!d.asientos.length) return 'No hay nada que registrar en esta semana.';
    return 'Ya está registrada.';
  }

  abrir(s: SemanaEnLaBandejaHttp): void { this.abierta.set(s); }

  cerrar(abierto: boolean): void { if (!abierto) this.abierta.set(null); }

  /**
   * ⛔ Se confirma **antes**, y el texto dice lo que de verdad pasa: `[CAH.1.3]`, el acto que
   * revierte una semana, todavía no existe, así que desde aquí no se puede deshacer.
   */
  confirmar(d: SemanaDeAhorroHttp): void {
    const n = d.asientos.length;
    this.confirmacion.confirm({
      header: 'Registrar la semana',
      message: `Van al libro ${n} ${n === 1 ? 'movimiento' : 'movimientos'} por ` +
        `${pesos((BigInt(d.totales.ahorro) + BigInt(d.totales.prestamo)).toString())}. ` +
        'No se puede deshacer desde aquí.',
      acceptLabel: 'Registrar',
      rejectLabel: 'Cancelar',
      accept: () => this.registrar(d.semana),
    });
  }

  private registrar(semana: string): void {
    if (this.registrando()) return;          // el doble clic no repite
    this.registrando.set(true);
    this.svc.registrar(semana).subscribe({
      next: (r) => {
        this.registrando.set(false);
        this.avisos.add({
          severity: 'success', summary: 'Semana registrada',
          detail: r.yaEstaban
            ? `${r.asentados} movimientos; ${r.yaEstaban} ya estaban en el libro.`
            : `${r.asentados} movimientos en el libro.`,
        });
        this.detalleRes.reload();
        this.res.reload();
      },
      error: (e: HttpErrorResponse) => {
        this.registrando.set(false);
        this.avisos.add({
          severity: 'error', summary: 'No se registró',
          detail: motivoHttp(e, 'registrar la semana'),
        });
      },
    });
  }
}
