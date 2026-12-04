import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ButtonModule } from 'primeng/button';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ConfirmationService, MessageService } from 'primeng/api';
import { InputTextModule } from 'primeng/inputtext';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { coincideMultiToken } from '../../../shared/util';
import { GastosPorPagarService } from '../gastos-por-pagar.service';
import { warehouseName } from '@megadulces/contracts';
import type { GastoPorPagar, GastosPorPagar, PagoDeGastoResultado } from '@megadulces/contracts';

/** El dinero llega como `numeric` de Postgres: `Number()` antes de formatear, o sale sin `$`. */
const PESOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2 });
const FECHA = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: 'short' });

const VACIO: GastosPorPagar = {
  dias: 90, desde: '', hasta: '', gastos: [], total: 0, ritmo: [], datos_al: null,
  universo: { gastos_vivos: 0, sucursales: [], sin_gastos: [], nota: '' },
};

/** Lo que la pantalla dice de cada veredicto de `pagable`, en llano. */
const PAGABLE: Record<GastoPorPagar['pagable'], { texto: string; severity: 'success' | 'info' | 'secondary' }> = {
  si: { texto: 'La Suite lo paga', severity: 'success' },
  apagada: { texto: 'De caja, falta encender', severity: 'info' },
  no_es_de_efectivo: { texto: 'Se paga por banco', severity: 'secondary' },
  sin_historial: { texto: 'Sin historial', severity: 'secondary' },
};

/**
 * ⭐ `[PGP.253]` **Gastos por pagar**: lo que Kepler ya aplicó como gasto y nadie pagó todavía.
 *
 * **La pregunta que contesta, una sola:** *¿qué gastos quedaron aplicados en Kepler sin que saliera
 * el dinero, y desde cuándo?*
 *
 * Nace de un hueco medido el 2026-12-04: «Mis gastos» cierra el vale cuando Kepler aplica el gasto
 * y la reposición de Caja General empieza cuando existe el pago `X-D-26`. En medio, **380 gastos
 * por ≈ $1.51 M**, 170 de ellos con más de 30 días, que no salían en ninguna pantalla.
 *
 * **Jerarquía (Q.5):** primario = cuántos esperan y cuánto · secundario = la fila más vieja con su
 * edad · terciario = el folio, el acreedor y el historial.
 *
 * ⭐ `[PGP.254]` **El botón de pagar aparece SÓLO donde la Suite puede pagar** (`pagable: 'si'`): con el
 * dial apagado —hoy, en las nueve sucursales— ninguna fila lo trae, y la columna dice por qué en vez de
 * ofrecer un botón que iba a fallar. Un botón que siempre rechaza enseña a no creerle a la pantalla.
 */
@Component({
  selector: 'app-finanzas-gastos-por-pagar',
  standalone: true,
  imports: [RouterLink, TableModule, TagModule, ButtonModule, ToastModule, ConfirmDialogModule, InputTextModule, LoadStateComponent, MetricStripComponent, FreshnessPillComponent, ContextHelpComponent],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast />
    <p-confirmdialog key="gastos-por-pagar" [style]="{ width: 'min(34rem, 100vw)' }" />
    <section class="surf-page">
      <header class="surf-page-head">
        <h1>Gastos por pagar</h1>
        <app-context-help topic="gastos-por-pagar" />
        @if (datos().datos_al; as al) {
          <app-freshness-pill measures="data" [since]="al" label="Datos de Kepler" [staleAfterSec]="3600" />
        }
      </header>

      <app-load-state [loading]="cargando()" [error]="error()"
                      [isEmpty]="!cargando() && !error() && datos().gastos.length === 0"
                      emptyIcon="pi-check-circle"
                      emptyTitle="Ningún gasto espera su pago"
                      emptyHint="Todos los gastos aplicados en Kepler en la ventana ya tienen un documento que los salda."
                      (retry)="cargar()" class="dt-scope">
        <app-metric-strip [items]="cifras()" [instant]="true" ariaLabel="Gastos aplicados sin pago" />

        <div class="gpp-veredicto">
          <p class="gpp-titular">{{ titular() }}</p>
          <p class="gpp-universo">{{ universo() }}</p>
          <p class="gpp-comollega">
            El gasto lo aplica Kepler; el dinero sale con su pago. Cuando el pago existe, aparece en
            <a class="gpp-liga" routerLink="/finanzas/caja-general">Caja General › Reposición</a>.
          </p>
        </div>

        <label class="gpp-buscar">
          <span class="gpp-buscar-et">Buscar</span>
          <input pInputText type="search" [value]="busqueda()" (input)="busca($event)"
                 placeholder="acreedor, folio o sucursal" enterkeyhint="search" autocomplete="off"
                 aria-label="Buscar por acreedor, folio o sucursal" />
        </label>

        <p-table [value]="visibles()" dataKey="ref" [scrollable]="true" scrollHeight="flex"
                 class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first dt-stack"
                 [tableStyle]="{ 'min-width': '58rem' }">
          <ng-template #header>
            <tr>
              <th scope="col">Acreedor</th>
              <th scope="col">Sucursal</th>
              <th scope="col">Gasto</th>
              <th scope="col" class="comm-num">Esperando</th>
              <th scope="col" class="comm-num">Importe con impuestos</th>
              <th scope="col">Quién lo puede pagar</th>
              <th scope="col"><span class="surf-sr-only">Acción</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-g>
            <tr [pSelectableRow]="g">
              <td role="cell" data-label="Acreedor">
                <span class="gpp-nombre">{{ g.acreedor ?? 'Sin nombre en el documento' }}</span>
                <span class="gpp-sub">{{ g.acreedor_clave ?? 'sin clave' }} ·
                  {{ g.origen === 'vale_de_la_suite' ? 'vale ' + g.solicitud_folio : 'capturado en Kepler' }}</span>
              </td>
              <td role="cell" data-label="Sucursal">{{ sucursal(g.sucursal) }}</td>
              <td role="cell" data-label="Gasto">
                <span class="gpp-folio">{{ g.folio }}</span>
                <span class="gpp-sub">{{ cuando(g.fecha) }}</span>
              </td>
              <td class="comm-num" role="cell" data-label="Esperando">
                <span [class.gpp-tarde]="g.tarde">{{ g.dias }} d</span>
              </td>
              <td class="comm-num" role="cell" data-label="Importe con impuestos">{{ pesos(g.importe) }}</td>
              <td role="cell" data-label="Quien lo puede pagar">
                <p-tag [value]="etiqueta(g).texto" [severity]="etiqueta(g).severity" />
                @if (g.pagable === 'apagada' || g.pagable === 'si') {
                  <span class="gpp-sub">{{ g.historial.efectivo }} de {{ g.historial.pagos }} pagos, de caja</span>
                }
              </td>
              <td role="cell" data-label="Accion">
                @if (g.pagable === 'si') {
                  <p-button label="Pagar de caja" size="small" [text]="true"
                            [loading]="pagando() === g.ref" [disabled]="pagando() !== null"
                            (onClick)="pedirPago(g)" />
                }
              </td>
            </tr>
          </ng-template>
        </p-table>

        @if (busqueda() && visibles().length === 0) {
          <p class="gpp-sinhit">Ningún gasto de la lista coincide con «{{ busqueda() }}».</p>
        }

        <h2 class="gpp-h2">Cuánto tarda cada sucursal</h2>
        <p-table [value]="datos().ritmo" dataKey="sucursal"
                 class="surf-table surf-table--plain" [tableStyle]="{ 'min-width': '38rem' }">
          <ng-template #header>
            <tr>
              <th scope="col">Sucursal</th>
              <th scope="col" class="comm-num">Suele pagar en</th>
              <th scope="col" class="comm-num">Esperando</th>
              <th scope="col" class="comm-num">Monto con impuestos</th>
            </tr>
          </ng-template>
          <ng-template #body let-r>
            <tr>
              <td>{{ sucursal(r.sucursal) }}</td>
              <td class="comm-num">
                {{ r.mediana_dias === null ? 'NO MEDIDO' : r.mediana_dias + ' d' }}
                <span class="gpp-sub">{{ r.pagados }} pagados</span>
              </td>
              <td class="comm-num">{{ r.pendientes }}</td>
              <td class="comm-num">{{ pesos(r.monto_pendiente) }}</td>
            </tr>
          </ng-template>
        </p-table>
      </app-load-state>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .gpp-veredicto { margin-bottom: var(--sp-4); }
    .gpp-titular { font-size: var(--fs-lg); font-weight: 600; color: var(--text-main); margin: 0; }
    .gpp-universo { font-size: var(--fs-sm); color: var(--text-muted); margin: var(--sp-1) 0 0; }
    .gpp-comollega { font-size: var(--fs-sm); color: var(--text-faint); margin: var(--sp-1) 0 0; }
    .gpp-buscar { display: flex; align-items: center; gap: var(--sp-2); margin-bottom: var(--sp-3); }
    .gpp-buscar-et { font-size: var(--fs-sm); color: var(--text-muted); }
    .gpp-buscar input { min-width: 18rem; }
    .gpp-nombre { display: block; color: var(--text-main); }
    .gpp-folio { display: block; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .gpp-sub { display: block; font-size: var(--fs-sm); color: var(--text-faint); font-variant-numeric: tabular-nums; }
    .gpp-tarde { font-weight: 600; color: var(--bad-fg); }
    .gpp-liga { color: var(--action); text-decoration: none; }
    .gpp-liga:hover { text-decoration: underline; }
    .gpp-sinhit { font-size: var(--fs-sm); color: var(--text-muted); margin-top: var(--sp-3); }
    .gpp-h2 { font-size: var(--fs-md); font-weight: 600; color: var(--text-main); margin: var(--sp-6) 0 var(--sp-2); }
  `],
})
export class FinanzasGastosPorPagarComponent implements OnInit {
  private readonly api = inject(GastosPorPagarService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);

  /** `ref` del gasto que se está pagando: apaga TODOS los botones, no sólo el suyo (un pago a la vez). */
  readonly pagando = signal<string | null>(null);

  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly datos = signal<GastosPorPagar>(VACIO);
  readonly busqueda = signal('');

  /** Q.1 answer-first: cuántos esperan, cuánto, y cuántos ya pasaron el ritmo de su sucursal. */
  readonly cifras = computed<MetricStripItem[]>(() => {
    const d = this.datos();
    return [
      { label: 'Gastos esperando su pago', value: d.gastos.length, format: 'number' },
      { label: 'Monto con impuestos', value: d.total, format: 'currency' },
      { label: 'Más de 30 días', value: d.gastos.filter((g) => g.dias > 30).length, format: 'number' },
    ];
  });

  readonly titular = computed(() => {
    const d = this.datos();
    if (!d.gastos.length) return 'Ningún gasto espera su pago.';
    const viejos = d.gastos.filter((g) => g.dias > 30).length;
    const cola = `${d.gastos.length} ${d.gastos.length === 1 ? 'gasto está aplicado' : 'gastos están aplicados'} en Kepler sin que salga el dinero, por ${PESOS.format(Number(d.total))} con impuestos.`;
    return viejos ? `${cola} ${viejos} ${viejos === 1 ? 'lleva' : 'llevan'} más de 30 días.` : cola;
  });

  readonly universo = computed(() => {
    const d = this.datos();
    const sin = d.universo.sin_gastos.length
      ? ` Sin un solo gasto en la ventana: ${d.universo.sin_gastos.map((s) => warehouseName(s)).join(', ')}.`
      : '';
    const edad = d.datos_al ? ` Dato de Kepler al ${this.cuandoHora(d.datos_al)}.` : ' Edad del dato de Kepler: NO MEDIDA.';
    return `De ${d.universo.gastos_vivos} gastos vivos de los últimos ${d.dias} días. Los cancelados en Kepler no entran.${sin}${edad}`;
  });

  /**
   * ⛔ El filtro es el canónico del repo (`coincideMultiToken`, `[BU.6]`): multi-token, en cualquier
   * orden y sin exigir acentos. El texto buscable lleva la sucursal en sus DOS escrituras —código y
   * nombre—, porque quien busca «yurécuaro» no sabe que es la «04».
   */
  readonly visibles = computed(() => {
    const q = this.busqueda();
    const xs = this.datos().gastos;
    if (!q.trim()) return xs;
    return xs.filter((g) => coincideMultiToken(
      [g.acreedor, g.acreedor_clave, g.folio, g.solicitud_folio, g.sucursal, warehouseName(g.sucursal)]
        .filter(Boolean).join(' '),
      q,
    ));
  });

  ngOnInit(): void { this.cargar(); }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.cola().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.datos.set(r ?? VACIO); this.cargando.set(false); },
      error: () => {
        this.error.set('No se pudo leer la cola de gastos por pagar. Reintentá.');
        this.cargando.set(false);
      },
    });
  }

  busca(e: Event): void { this.busqueda.set((e.target as HTMLInputElement).value ?? ''); }

  /**
   * `[PGP.254]` Pagar escribe en el ERP y **no se deshace**: se pregunta antes, con el importe y el
   * acreedor en la pregunta, no sólo el folio.
   */
  protected pedirPago(g: GastoPorPagar): void {
    if (this.pagando()) return;
    this.confirmar.confirm({
      key: 'gastos-por-pagar',
      header: `Pagar ${this.pesos(g.importe)} de la caja de ${this.sucursal(g.sucursal)}`,
      message: `Se escribe en Kepler el pago del gasto ${g.folio} a ${g.acreedor ?? g.acreedor_clave}, con fecha ${this.cuando(g.fecha)} (el día del gasto). En Kepler no se puede deshacer.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Sí, pagarlo', rejectLabel: 'Cancelar',
      defaultFocus: 'reject',
      acceptButtonStyleClass: 'p-button-sm', rejectButtonStyleClass: 'p-button-text p-button-sm',
      accept: () => this.pagar(g),
    });
  }

  private pagar(g: GastoPorPagar): void {
    this.pagando.set(g.ref);
    this.api.pagar(g.ref, this.datos().dias).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r: PagoDeGastoResultado) => {
        this.pagando.set(null);
        if (r.estado === 'escrito') {
          this.toast.add({ severity: 'success', life: 9000, summary: `Pagado: X-D-26 ${r.folios.join(', ')}`, detail: `${this.pesos(r.importe)} del gasto ${r.gasto}.` });
          this.cargar();
        } else {
          this.toast.add({ severity: 'warn', life: 12000, summary: 'No se escribió el pago', detail: r.motivo });
        }
      },
      error: () => {
        this.pagando.set(null);
        this.toast.add({ severity: 'error', life: 9000, summary: 'No se pudo pedir el pago', detail: 'Reintentá; si sigue, revisalo en Kepler antes de volver a intentar.' });
      },
    });
  }

  /** ⛔ La sucursal se NOMBRA, nunca se numera (PM, 2026-10-22). */
  protected sucursal(code: string): string { return warehouseName(code); }
  protected pesos(v: number | string): string { return PESOS.format(Number(v) || 0); }
  protected etiqueta(g: GastoPorPagar): { texto: string; severity: 'success' | 'info' | 'secondary' } {
    return PAGABLE[g.pagable];
  }

  protected cuando(dia: string): string {
    const d = new Date(`${dia}T12:00:00`);
    return Number.isNaN(d.getTime()) ? 'sin fecha' : FECHA.format(d);
  }

  protected cuandoHora(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? 'sin dato' : FECHA.format(d);
  }
}
