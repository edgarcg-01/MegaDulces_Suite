import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { rxResource } from '@angular/core/rxjs-interop';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import type { CasillaDivergente, ClienteDivergente } from '@megadulces/contracts';
import { coincideBusqueda } from '@megadulces/ui-web';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { AltaClientesService } from '../alta-clientes.service';

type Vista = 'identidad' | 'contacto' | 'legado';

/**
 * `[ALC.7.3]` **Fichas que no coinciden** — qué dice cada sucursal de un mismo cliente.
 *
 * Tipo de pantalla: **`bandeja`** (`docs/TIPOS_DE_PANTALLA.md`). La persona entra preguntando «¿qué
 * me toca arreglar?», no «¿qué hay?».
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Qué ve al entrar, y en qué orden.** Primero el cuello: cuántos clientes tienen **RFC o
 *    nombre distinto según la sucursal**, que es no saber quién es el cliente. Después los que
 *    sólo difieren en contacto. En la tabla, arriba el que más casillas tiene distintas. Y en cada
 *    renglón, **derivado**: qué sucursal es la que se sale, porque el patrón medido es «ocho dicen
 *    lo mismo, una dice otra cosa» — eso es lo accionable, no la lista de valores.
 * 2. **Qué NO ve.** Las **169 claves viejas** (de dos y tres dígitos, y las de ceros): son 645 de
 *    los 859 renglones, tres de cada cuatro, y ya no se usan para vender. No se esconden: tienen
 *    su cifra y su filtro. Tampoco ve las casillas que SÍ coinciden, ni el nombre de la columna de
 *    Kepler: se dice su rótulo («RFC», «Código postal»).
 * 3. **Accesibilidad.** Buscable por nombre y por clave. Cada cliente se abre al lado sin perder la
 *    lista, y ahí cada casilla muestra **todos** los valores con las sucursales que los dicen, por
 *    nombre. Lo que está aparte se marca con palabra e icono, nunca sólo con color.
 * 4. **Ligas.** El dato viene del maestro de clientes de Kepler. La corrección sale de aquí hacia
 *    Kepler, en la sucursal que se salió. Hermana de «Repetidos en Kepler» (`[ALC.6.2]`), que es
 *    otro hecho: allá son **dos claves que podrían ser un cliente**; acá, **una clave que podría
 *    ser dos clientes**.
 * 5. **Le toca a esta pantalla.** Sí, y a Crédito y Cobranza: decidir cuál de dos nombres o dos RFC
 *    es el bueno es un dictamen, y `[ALC.6]` midió que de 38 RFC repetidos **17 son clientes
 *    legítimamente distintos**. Por eso nada se unifica solo (D12, Edgar 2026-12-03).
 *
 * ── ⛔⛔ Lo que esta pantalla NO puede hacer todavía, y por eso no lo promete ────────────────
 *
 * **No corrige.** El camino de escritura del CAMBIO de una ficha es `[ALC.7.2]` y no existe: medido
 * el 2026-12-09, no hay una sola línea que haga `UPDATE` sobre el maestro. Así que la pantalla
 * **declara y dice dónde ir**, como pide el vocabulario para lo que la app aún no hace. Cuando
 * `[ALC.7.2]` exista, el botón de corregir sustituye a esa instrucción; mientras, no hay botón que
 * mienta.
 *
 * *Medido en prod el 2026-12-09: 859 renglones en 320 claves — 106 de identidad, 45 de contacto y
 * 169 de claves viejas. La consulta tarda 1.1 s. La vista llevaba desde el 2026-12-03 sin un solo
 * consumidor.*
 */
@Component({
  selector: 'app-comercial-fichas-que-no-coinciden',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule, ButtonModule, InputTextModule, TableModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent,
    SegmentedComponent, SidePeekComponent, SucursalPipe,
  ],
  template: `
    <section class="surf-page fc-page">
      <header class="surf-page-head">
        <div>
          <h1>Fichas que no coinciden</h1>
          <p class="fc-sub">Qué dice cada sucursal de un mismo cliente.</p>
        </div>
        <app-freshness-pill measures="data" [since]="bandeja()?.kepler_as_of ?? null"
                            label="Maestro de Kepler" [staleAfterSec]="3600" />
      </header>

      <app-metric-strip [items]="kpis()" [selected]="vista()" (drill)="vista.set($any($event))"
                        ariaLabel="Clientes cuya ficha no coincide entre sucursales" />

      <div class="fc-controles">
        <app-segmented [options]="vistas()" [value]="vista()" (valueChange)="vista.set($any($event))" />
        <input pInputText type="search" class="fc-buscar" [ngModel]="busqueda()"
               (ngModelChange)="busqueda.set($event)" placeholder="Buscar por nombre o clave"
               aria-label="Buscar por nombre o clave" autocomplete="off" />
      </div>

      <app-load-state [loading]="bandejaRes.isLoading() && !bandeja()" [error]="error()"
                      [isEmpty]="!!bandeja() && !filtrados().length" emptyIcon="pi-check-circle"
                      emptyTitle="Todas las fichas coinciden"
                      emptyHint="Ningún cliente de este grupo dice cosas distintas entre sucursales."
                      (retry)="bandejaRes.reload()">
        <div class="dt-scope">
        <p-table [value]="filtrados()" dataKey="clave" [scrollable]="true" scrollHeight="flex"
                 class="surf-table surf-table--plain surf-table--sticky dt-stack"
                 [tableStyle]="{ 'min-width': '34rem' }">
          <ng-template #header>
            <tr>
              <th scope="col">Cliente</th>
              <th scope="col">No coinciden</th>
              <th scope="col">Se sale</th>
              <th scope="col" class="fc-acc"><span class="sr-only">Abrir</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-c>
            <tr (click)="abrir(c)" class="fc-fila" tabindex="0" (keydown.enter)="abrir(c)" (keydown.space)="abrir(c)">
              <td role="cell" class="dt-id">
                <span class="fc-nombre">{{ c.nombre || 'Sin nombre' }}</span>
                <span class="fc-clave">{{ c.clave }}</span>
              </td>
              <td data-label="No coinciden" role="cell">
                <span [class.fc-grave]="c.identidad">
                  @if (c.identidad) { <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> }
                  {{ queNoCoincide(c) }}
                </span>
              </td>
              <td data-label="Se sale" role="cell">{{ seSale(c) }}</td>
              <td class="fc-acc dt-actions" role="cell">
                <button pButton type="button" size="small" [text]="true" (click)="abrir(c); $event.stopPropagation()">Ver</button>
              </td>
            </tr>
          </ng-template>
        </p-table>
        </div>
        @if (bandeja()?.truncada) {
          <p class="fc-nota">Se muestran los primeros 500. Busca por nombre o clave para encontrar uno que no esté.</p>
        }
      </app-load-state>

      <app-side-peek [open]="!!abierto()" (openChange)="!$event && abierto.set(null)"
                     [title]="abierto()?.nombre || 'Sin nombre'"
                     [subtitle]="abierto() ? 'Clave ' + abierto()!.clave : null" [width]="560">

        @if (abierto(); as c) {
          @if (c.identidad) {
            <p class="fc-peek-aviso">
              <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
              El RFC o el nombre cambian según la sucursal: esta clave puede ser dos clientes distintos.
            </p>
          }
          @for (k of c.casillas; track k.casilla) {
            <section class="fc-casilla">
              <h3>{{ k.rotulo }}</h3>
              <ul class="fc-valores">
                @for (v of k.valores; track v.valor) {
                  <li [class.fc-aparte]="!v.mayoria">
                    <span class="fc-valor">{{ v.valor }}</span>
                    <span class="fc-donde">
                      @for (s of v.sucursales; track s) {
                        <span class="fc-suc">{{ s | sucursal }}</span>
                      }
                    </span>
                    @if (!v.mayoria) { <span class="fc-marca"><i class="pi pi-arrow-left" aria-hidden="true"></i> Se sale</span> }
                  </li>
                }
              </ul>
              @if (k.bases_vacias) {
                <p class="fc-vacias">{{ k.bases_vacias }} {{ k.bases_vacias === 1 ? 'sucursal lo tiene' : 'sucursales lo tienen' }} vacío.</p>
              }
            </section>
          }
          <p class="fc-peek-pie">{{ dondeCorregir(c) }}</p>
        }
      </app-side-peek>
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .dt-scope { min-width: 0; }
    .fc-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .fc-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .fc-controles { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; justify-content: space-between; }
    .fc-buscar { min-width: 16rem; flex: 1 1 16rem; }
    .fc-fila { cursor: pointer; }
    .fc-fila:focus-visible { outline: 2px solid var(--action); outline-offset: -2px; }
    .fc-nombre { display: block; font-weight: var(--fw-medium); color: var(--fg-1); }
    .fc-clave { display: block; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .fc-grave { color: var(--bad-fg); display: inline-flex; gap: var(--sp-1); align-items: center; }
    .fc-acc { width: 1%; white-space: nowrap; text-align: right; }
    .fc-nota { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .fc-peek-aviso { display: flex; gap: var(--sp-2); align-items: flex-start; margin: var(--sp-3) 0 0;
                     font-size: var(--fs-sm); color: var(--bad-fg); }
    .fc-casilla { margin-top: var(--sp-5); }
    .fc-casilla h3 { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--fg-1); }
    .fc-valores { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-2); }
    .fc-valores li { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-2); align-items: baseline;
                     padding: var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .fc-aparte { border-color: var(--bad-fg); }
    .fc-valor { font-weight: var(--fw-medium); color: var(--fg-1); }
    .fc-donde { display: inline-flex; flex-wrap: wrap; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--text-muted); }
    .fc-suc:not(:last-child)::after { content: ','; }
    .fc-marca { display: inline-flex; gap: var(--sp-1); align-items: center; font-size: var(--fs-xs); color: var(--bad-fg); }
    .fc-vacias { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .fc-peek-pie { margin: var(--sp-5) 0 0; padding-top: var(--sp-3); border-top: 1px solid var(--border-color);
                   font-size: var(--fs-sm); color: var(--fg-1); }
    @media (pointer: coarse) { .fc-fila td { min-height: 44px; } }
  `],
})
export class ComercialFichasQueNoCoincidenComponent {
  private readonly svc = inject(AltaClientesService);

  readonly bandejaRes = rxResource({ stream: () => this.svc.divergenciaDeKepler() });
  readonly bandeja = computed(() => (this.bandejaRes.hasValue() ? this.bandejaRes.value() : null));
  readonly error = computed(() => {
    const e = this.bandejaRes.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar las fichas que no coinciden') : null;
  });

  readonly vista = signal<Vista>('identidad');
  /** `[ALC.10.4.1]` «Avance de clientes» llega con la clave puesta (`?q=`). */
  private readonly pedida = inject(ActivatedRoute, { optional: true })?.snapshot.queryParamMap.get('q') ?? '';
  readonly busqueda = signal(this.pedida);
  readonly abierto = signal<ClienteDivergente | null>(null);

  readonly todos = computed(() => this.bandeja()?.clientes ?? []);

  readonly filtrados = computed(() => {
    const v = this.vista();
    const q = this.busqueda();
    return this.todos()
      .filter((c) => (v === 'legado' ? !c.viva : c.viva && (v === 'identidad' ? c.identidad : !c.identidad)))
      .filter((c) => coincideBusqueda(q, c.nombre, c.clave));
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    const c = this.bandeja()?.conteo;
    if (!c) return [];
    return [
      { drill: 'identidad', label: 'No se sabe quién es', value: c.identidad, format: 'number',
        tone: c.identidad ? 'bad' : 'default', sub: 'el RFC o el nombre cambian según la sucursal' },
      { drill: 'contacto', label: 'Difieren en contacto', value: c.contacto, format: 'number',
        sub: 'domicilio, teléfono o correo' },
      { drill: 'legado', label: 'Claves viejas', value: c.legado, format: 'number',
        sub: 'ya no se usan para vender' },
    ];
  });

  readonly vistas = computed<SegOption[]>(() => {
    const c = this.bandeja()?.conteo;
    return [
      { label: 'No se sabe quién es', value: 'identidad', count: c?.identidad ?? 0 },
      { label: 'Contacto', value: 'contacto', count: c?.contacto ?? 0 },
      { label: 'Claves viejas', value: 'legado', count: c?.legado ?? 0 },
    ];
  });

  /**
   * Los rótulos de lo que no coincide, en palabras. Se nombran dos y el resto se cuenta: el renglón
   * tiene que leerse de un vistazo, y el detalle completo está a un clic.
   */
  queNoCoincide(c: ClienteDivergente): string {
    const r = c.casillas.map((k: CasillaDivergente) => k.rotulo);
    if (r.length <= 2) return r.join(' y ');
    return `${r[0]}, ${r[1]} y ${r.length - 2} más`;
  }

  /**
   * ⭐ La derivación que hace útil el renglón: qué sucursal se sale. El patrón medido es «ocho
   * dicen lo mismo, una dice otra cosa», así que nombrarla es lo accionable. Si son varias se
   * cuentan, y si no hay mayoría clara se DICE en vez de inventar una ganadora.
   */
  seSale(c: ClienteDivergente): string {
    const fuera = new Set<string>();
    let sinMayoria = false;
    for (const k of c.casillas) {
      if (!k.valores.some((v) => v.mayoria)) { sinMayoria = true; continue; }
      for (const v of k.valores) if (!v.mayoria) for (const s of v.sucursales) fuera.add(s);
    }
    if (!fuera.size) return sinMayoria ? 'Ninguna coincide' : '—';
    const codigos = [...fuera].sort();
    if (codigos.length === 1) return new SucursalPipe().transform(codigos[0]);
    return `${codigos.length} sucursales`;
  }

  /**
   * El pie del detalle. ⛔ No promete un botón que no existe (`[ALC.7.2]`, el camino de CAMBIO,
   * no tiene una sola línea): dice dónde se arregla, y cuando no hay una sucursal que se salga,
   * lo DICE en vez de armar una frase sin sujeto («Corrígelo en Kepler, en —»).
   */
  dondeCorregir(c: ClienteDivergente): string {
    const d = this.seSale(c);
    if (d === "Ninguna coincide") return "Cada sucursal dice algo distinto: decide cuál es el bueno y corrige las demás en Kepler.";
    if (d === "—") return "Corrígelo en Kepler, en la sucursal que esté mal.";
    return `Corrígelo en Kepler, en ${d}.`;
  }

  /** La clave pedida se abre en la lista donde está: si cayera en otra pestaña, el enlace llevaría a una lista vacía. */
  private readonly alLlegar = effect(() => {
    const c = this.pedida ? this.todos().find((x) => x.clave === this.pedida) : undefined;
    if (c) untracked(() => { this.vista.set(!c.viva ? 'legado' : c.identidad ? 'identidad' : 'contacto'); this.abrir(c); });
  });

  abrir(c: ClienteDivergente): void { this.abierto.set(c); }
}
