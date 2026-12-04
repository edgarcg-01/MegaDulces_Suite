import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TableModule } from 'primeng/table';
import { InputTextModule } from 'primeng/inputtext';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { CarteraSegmentsComponent } from '../cartera-segments.component';
import { coincideMultiToken } from '../../../shared/util';
import { textoBuscable } from './finanzas-limites-sin-capturar.busqueda';
import { AutorizacionPedidosService } from '../autorizacion-pedidos.service';
import { warehouseName } from '@megadulces/contracts';
import { universoSinLimite, veredictoSinLimite } from '@megadulces/contracts';
import type { ClienteSinLimite, Freshness, ResumenSinLimite } from '@megadulces/contracts';

/** Fecha corta para la última compra. Se arma una vez: un `Intl` por fila es caro en listas. */
export const FECHA = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City', day: '2-digit', month: 'short',
});

const RESUMEN_VACIO: ResumenSinLimite = { clientes: 0, pares: 0, pedidos_frenados: 0, de_contado_excluidos: 0 };

/**
 * `[GP.A.3.e]` **Los clientes de crédito a los que les falta el límite en Kepler.**
 *
 * Contesta UNA pregunta: *¿a qué clientes de crédito les falta el límite, y por eso ninguno de sus
 * pedidos puede pasar solo?* No vive dentro de «Por autorizar» a propósito: esa pantalla contesta
 * «¿qué pedidos decido hoy?», y juntarlas haría que contestara dos (conflación).
 *
 * ⛔⛔ **Señala, no captura.** La Suite NO escribe `kdud` (D1-b, de Edgar), así que acá no hay
 * ningún botón de guardar: el límite se pone en Kepler. Ofrecer un campo que no escribe sería
 * afirmar lo que el sistema no hace.
 *
 * ⛔ Los clientes de **contado** no se listan —su límite 0 es correcto— pero **se declaran** en la
 * nota del universo, para que nadie crea que la lista salió corta (ADR-056).
 */
@Component({
  selector: 'app-finanzas-limites-sin-capturar',
  standalone: true,
  imports: [RouterLink, TableModule, InputTextModule, LoadStateComponent, MetricStripComponent, FreshnessPillComponent, ContextHelpComponent, CarteraSegmentsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="surf-page">
      <header class="surf-page-head">
        <h1>Sin límite</h1>
        <app-context-help topic="por-autorizar" />
        @if (freshness(); as f) {
          <app-freshness-pill measures="data" [freshness]="f" [since]="f.data_as_of" label="Datos del ERP" />
        }
      </header>

      <app-cartera-segments />

      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="!cargando() && !error() && filas().length === 0"
                      emptyIcon="pi-check-circle"
                      emptyTitle="Todos tienen su límite capturado"
                      emptyHint="Ningún cliente de crédito con pedidos de los últimos 30 días quedó sin límite en Kepler."
                      (retry)="cargar()">
        <app-metric-strip [items]="cifras()" [instant]="true" ariaLabel="Clientes sin límite de crédito" />

        <div class="lsc-veredicto">
          <p class="lsc-titular">{{ veredicto() }}</p>
          @if (universo()) { <p class="lsc-universo">{{ universo() }}</p> }
          <p class="lsc-comollega">
            El límite se captura en Kepler: la Suite no escribe el padrón de clientes.
          </p>
        </div>

        <label class="lsc-buscar">
          <span class="lsc-buscar-et">Buscar</span>
          <input pInputText type="search" [value]="busqueda()" (input)="busca($event)"
                 placeholder="nombre o clave del cliente" enterkeyhint="search" autocomplete="off"
                 aria-label="Buscar por nombre o clave del cliente" />
        </label>

        <p-table [value]="visibles()" dataKey="lsc_id" [scrollable]="true" scrollHeight="flex"
                 class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first"
                 [tableStyle]="{ 'min-width': '52rem' }">
          <ng-template #header>
            <tr>
              <th scope="col">Cliente</th>
              <th scope="col">Sucursal</th>
              <th scope="col" class="comm-num">Plazo</th>
              <th scope="col" class="comm-num">Pedidos 30 d</th>
              <th scope="col">Último</th>
              <th scope="col">Sus pedidos</th>
            </tr>
          </ng-template>
          <ng-template #body let-f>
            <tr [pSelectableRow]="f">
              <td>
                <span class="lsc-nombre">{{ f.nombre ?? 'Sin nombre en la ficha' }}</span>
                <span class="lsc-clave">{{ f.cliente }}</span>
              </td>
              <td>{{ sucursal(f.sucursal) }}</td>
              <td class="comm-num">{{ f.plazo_dias }} d</td>
              <td class="comm-num">{{ f.pedidos_30d }}</td>
              <td>{{ cuando(f.ultimo_pedido) }}</td>
              <td>
                <a class="lsc-liga" [routerLink]="['/finanzas/cartera/por-autorizar']"
                   [queryParams]="{ sucursal: f.sucursal }"
                   [attr.aria-label]="'Ver los pedidos detenidos de ' + (f.nombre ?? f.cliente)">Ver detenidos</a>
              </td>
            </tr>
          </ng-template>
        </p-table>

        @if (busqueda() && visibles().length === 0) {
          <p class="lsc-sinhit">Ningún cliente de la lista coincide con «{{ busqueda() }}».</p>
        }
      </app-load-state>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .lsc-veredicto { margin-bottom: var(--sp-4); }
    .lsc-titular { font-size: var(--fs-lg); font-weight: 600; color: var(--text-main); margin: 0; }
    .lsc-universo { font-size: var(--fs-sm); color: var(--text-muted); margin: var(--sp-1) 0 0; }
    .lsc-comollega { font-size: var(--fs-sm); color: var(--text-faint); margin: var(--sp-1) 0 0; }
    .lsc-buscar { display: flex; align-items: center; gap: var(--sp-2); margin-bottom: var(--sp-3); }
    .lsc-buscar-et { font-size: var(--fs-sm); color: var(--text-muted); }
    .lsc-buscar input { min-width: 18rem; }
    .lsc-nombre { display: block; color: var(--text-main); }
    .lsc-clave { display: block; font-size: var(--fs-sm); color: var(--text-faint); font-variant-numeric: tabular-nums; }
    .lsc-liga { color: var(--action); text-decoration: none; }
    .lsc-liga:hover { text-decoration: underline; }
    .lsc-sinhit { font-size: var(--fs-sm); color: var(--text-muted); margin-top: var(--sp-3); }
  `],
})
export class FinanzasLimitesSinCapturarComponent implements OnInit {
  private readonly api = inject(AutorizacionPedidosService);
  private readonly destroyRef = inject(DestroyRef);

  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly filas = signal<Array<ClienteSinLimite & { lsc_id: string }>>([]);
  readonly resumen = signal<ResumenSinLimite>(RESUMEN_VACIO);
  readonly busqueda = signal('');
  readonly freshness = signal<Freshness | null>(null);

  /** Q.1 answer-first: el veredicto en cifras, antes de la lista. */
  readonly cifras = computed<MetricStripItem[]>(() => {
    const r = this.resumen();
    return [
      { label: 'Clientes sin límite', value: r.clientes, format: 'number' },
      { label: 'Pedidos que no pasan solos', value: r.pedidos_frenados, format: 'number' },
    ];
  });

  readonly veredicto = computed(() => veredictoSinLimite(this.resumen()));
  readonly universo = computed(() => universoSinLimite(this.resumen()));

  /**
   * ⛔ El filtro es el canónico del repo (`coincideMultiToken`, `[BU.6]`), no un `.includes()` propio:
   * multi-token en cualquier orden y sin exigir acentos. Como pide su documentación, **quien llama
   * arma el texto buscable con todas las formas del dato** — por eso van la clave, el nombre del
   * cliente y la sucursal en sus DOS escrituras (código y nombre): quien busca «pedro huerta» no
   * sabe que la sucursal es la «07».
   */
  readonly visibles = computed(() => {
    const q = this.busqueda();
    const xs = this.filas();
    if (!q.trim()) return xs;
    return xs.filter((f) => coincideMultiToken(textoBuscable(f), q));
  });

  ngOnInit(): void { this.cargar(); }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.limitesSinCapturar().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.resumen.set(r?.resumen ?? RESUMEN_VACIO);
        this.freshness.set(r?.freshness ?? null);
        this.filas.set((r?.filas ?? []).map((f) => ({ ...f, lsc_id: `${f.sucursal}|${f.cliente}` })));
        this.cargando.set(false);
      },
      error: () => {
        this.error.set('No se pudo leer la lista de límites. Reintentá.');
        this.cargando.set(false);
      },
    });
  }

  busca(e: Event): void { this.busqueda.set((e.target as HTMLInputElement).value ?? ''); }

  /** ⛔ La sucursal se NOMBRA, nunca se numera (PM, 2026-10-22). */
  protected sucursal(code: string): string { return warehouseName(code); }

  protected cuando(iso: string | null): string {
    if (!iso) return 'sin dato';
    const d = new Date(`${iso}T12:00:00`);
    return Number.isNaN(d.getTime()) ? 'sin dato' : FECHA.format(d);
  }
}

