import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { DecimalPipe, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { rxResource } from '@angular/core/rxjs-interop';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { todayMx } from '../../../core/utils/mx-date';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent } from '../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { AltaClientesService } from '../alta-clientes.service';
import {
  clavesDe, destinoDe, esColumna, esGrupo, filaDe, filasDe, porQueDe, tiraDe, tituloLista,
  type Columna, type Destino, type FilaAvance, type Grupo,
} from '../avance-clientes-formato';

/**
 * `[ALC.10.4.1]` **Avance de clientes** — cuánto falta para que el catálogo quede ordenado.
 *
 * Tipo de pantalla: **`tablero`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta, en una oración y sin «y»:
 * **«¿cuánto falta para la meta del catálogo de clientes?»**. Sólo lee: se decide en las dos pantallas
 * que ya existen, y desde aquí se llega a la clave exacta.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Qué ve, y en qué orden.** Cuántas faltan con C, cuántas numéricas, cuántos días quedan y cuántas
 *    ha decidido una persona. Debajo, por qué están pendientes: primero lo que falta, luego lo resuelto.
 * 2. **Qué NO ve.** El RFC (es dato fiscal), las claves que no venden (no cuentan para la meta) ni los
 *    motivos que hoy no tienen a nadie. Las cuentas internas y las claves de otra forma no tienen meta:
 *    van al final, con su conteo.
 * 3. **Accesibilidad.** Cada cifra se abre a sus claves, buscables por nombre o clave; cada clave dice
 *    por qué está ahí y lleva al lugar donde se arregla, ya filtrado. La lista abierta vive en la
 *    dirección: un enlace compartido abre lo mismo.
 * 4. **Ligas.** Viene del maestro de Kepler y de las decisiones de «Repetidos en Kepler»; va a esa lista
 *    o a «Fichas que no coinciden».
 * 5. **Le toca a esta pantalla.** Sí: nadie más cuenta lo que falta. Decidir y corregir viven allá.
 *
 * Jerarquía: primario = cuántas faltan; secundario = por qué; terciario = la clave y su motivo.
 *
 * *Testigo (prod, 2026-12-15, sólo lectura): con C 353, 275 resueltas; numéricas 1,869, 1,614 resueltas.*
 */
@Component({
  selector: 'app-comercial-avance-clientes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe, FormsModule, RouterLink, InputTextModule, TableModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SidePeekComponent,
  ],
  template: `
    <section class="surf-page av-page">
      <header class="surf-page-head">
        <div>
          <h1>Avance de clientes</h1>
          <p class="av-sub">Claves que vendieron en los últimos 90 días.</p>
        </div>
        <app-freshness-pill measures="data" [since]="dto()?.kepler_as_of ?? null" label="Maestro de Kepler" [staleAfterSec]="3600" />
      </header>

      <app-load-state [loading]="res.isLoading() && !dto()" [error]="error()" [isEmpty]="!!dto() && !claves().length"
                      emptyTitle="Ningún cliente vendió en 90 días" (retry)="res.reload()">
        <app-metric-strip [items]="tira()" [instant]="true" (drill)="abrirCifra($event)" ariaLabel="Lo que falta para la meta de clientes" />

        <!-- Es un pivote de cuatro columnas cortas: dt-stack SIN dt-scope no la apila, sólo la saca de la regla del
             teléfono que la pondría a desplazarse de lado. Cabe completa si el motivo dobla. -->
        <div class="av-tabla">
          <p-table [value]="filas()" dataKey="id" class="surf-table surf-table--plain dt-stack">
            <ng-template #header>
              <tr>
                <th scope="col">Por qué</th>
                <th scope="col" class="comm-num">Con C</th>
                <th scope="col" class="comm-num">Numéricas</th>
                <th scope="col" class="comm-num">Todas</th>
              </tr>
            </ng-template>
            <ng-template #body let-f>
              <tr [class.av-subtotal]="f.nivel === 'subtotal'">
                <td role="rowheader" class="av-motivo">
                  {{ f.titulo }}
                  @if (enlaceDe(f); as d) {
                    <a class="av-ir" [routerLink]="ruta(d)" [queryParams]="parametros(d)">{{ nombreDestino(d) }}</a>
                  }
                </td>
                @for (c of columnas; track c) {
                  <td class="comm-num" role="cell">
                    @if (f[c]) {
                      <button type="button" class="av-cifra" (click)="abrir(f.id, c)" [attr.aria-label]="'Ver ' + titulo(f.id, c) + ': ' + f[c]">{{ f[c] | number }}</button>
                    } @else { <span class="av-nada">0</span> }
                  </td>
                }
              </tr>
            </ng-template>
            <ng-template #footer>
              @if (todas(); as t) {
                <tr class="av-subtotal">
                  <td role="rowheader" class="av-motivo">{{ t.titulo }}</td>
                  @for (c of columnas; track c) { <td class="comm-num" role="cell">{{ t[c] | number }}</td> }
                </tr>
              }
            </ng-template>
          </p-table>
        </div>

        @if (dto()?.outside_goal; as o) {
          @if (o.internal || o.other) {
            <p class="av-fuera">Sin meta:
              @if (o.internal) { <button type="button" class="av-enlace" (click)="abrir('internal', 'total')">{{ o.internal }} {{ o.internal === 1 ? 'cuenta interna' : 'cuentas internas' }}</button> }
              @if (o.internal && o.other) { y }
              @if (o.other) { <button type="button" class="av-enlace" (click)="abrir('other', 'total')">{{ o.other }} {{ o.other === 1 ? 'clave' : 'claves' }} de otra forma</button> }
            </p>
          }
        }
      </app-load-state>

      <app-side-peek [open]="!!lista()" (openChange)="!$event && cerrar()" [title]="lista()?.titulo ?? ''" [subtitle]="cuantas()" [width]="620">
        @if (lista(); as l) {
          <input pInputText type="search" class="av-buscar" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)"
                 placeholder="Buscar por nombre o clave" aria-label="Buscar por nombre o clave" autocomplete="off" enterkeyhint="search" />
          <div class="dt-scope">
            <p-table [value]="visibles()" dataKey="code" [paginator]="visibles().length > 50" [rows]="50"
                     sortField="name" [sortOrder]="1" class="surf-table surf-table--plain dt-stack">
              <ng-template #header>
                <tr>
                  <th scope="col" pSortableColumn="name">Cliente <p-sort-icon field="name" /></th>
                  <th scope="col" pSortableColumn="porque">Por qué <p-sort-icon field="porque" /></th>
                </tr>
              </ng-template>
              <ng-template #body let-k>
                <tr>
                  <td class="dt-id" role="cell">
                    <span class="av-nombre">{{ k.name || 'Sin nombre' }}</span>
                    <span class="av-clave">{{ k.code }}</span>
                  </td>
                  <td data-label="Por qué" role="cell">
                    <span class="av-porque">{{ k.porque }}
                      @if (k.destino && puedeIr(k.destino)) {
                        <a class="av-ir" [routerLink]="ruta(k.destino)" [queryParams]="parametros(k.destino, k.code)"
                           [attr.aria-label]="nombreDestino(k.destino) + ' de ' + k.code">{{ nombreDestino(k.destino) }}</a>
                      }
                    </span>
                  </td>
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td colspan="2" role="cell">{{ l.claves.length ? 'Ninguna con esa búsqueda.' : 'Ya no queda ninguna.' }}</td></tr>
              </ng-template>
            </p-table>
          </div>
        }
      </app-side-peek>
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .av-page { display: flex; flex-direction: column; gap: var(--sp-4); }
    .av-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .av-tabla { margin-top: var(--sp-5); max-width: 48rem; }
    /* El tema de PrimeNG pisa el text-align de comm-num: cifra y encabezado a la derecha. */
    .av-tabla th.comm-num, .av-tabla td.comm-num { text-align: right; }
    .av-tabla td.av-motivo { color: var(--text-main); padding-left: var(--sp-6); }
    .av-tabla .av-subtotal td.av-motivo { padding-left: var(--sp-3); }
    .av-subtotal td, .av-subtotal .av-cifra { font-weight: var(--fw-bold); }
    .av-ir { display: inline-flex; align-items: center; margin-left: var(--sp-2); font-size: var(--fs-sm); font-weight: var(--fw-regular); color: var(--action); white-space: nowrap; }
    .av-cifra, .av-enlace { background: none; border: 0; padding: 0; font: inherit; color: inherit; cursor: pointer; text-decoration: underline; text-decoration-color: var(--border-color); text-underline-offset: 3px; }
    .av-cifra:hover, .av-enlace:hover { text-decoration-color: currentColor; }
    .av-cifra:focus-visible, .av-enlace:focus-visible, .av-ir:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    tr:hover .av-ir { color: var(--action-hover); } /* en oscuro, --action sobre el renglón señalado queda en 3.88:1 */
    .av-nada { color: var(--text-muted); }
    .av-fuera { margin: var(--sp-3) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .av-porque .av-ir { display: flex; margin-left: 0; }
    .av-buscar { width: 100%; margin: var(--sp-3) 0; }
    .av-nombre { display: block; font-weight: var(--fw-medium); color: var(--text-main); }
    .av-clave { display: block; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    @container (max-width: 34rem) {
      .av-tabla td.av-motivo { padding-left: var(--sp-4); }
      .av-tabla th.comm-num, .av-tabla td.comm-num { padding-inline: var(--sp-2); }
      .av-ir { display: flex; margin-left: 0; }
    }
    @media (pointer: coarse) {
      :host { --p-paginator-nav-button-width: var(--tap-min); --p-paginator-nav-button-height: var(--tap-min); }
      .av-buscar { min-height: var(--tap-min); }
      .av-cifra, .av-enlace, .av-ir { min-height: var(--tap-min); min-width: var(--tap-min); }
      .av-cifra { text-align: right; }
    }
  `],
})
export class ComercialAvanceClientesComponent {
  private readonly svc = inject(AltaClientesService);
  private readonly permisos = inject(PermissionsService);
  private readonly location = inject(Location);
  private readonly url = inject(ActivatedRoute).snapshot.queryParamMap;

  readonly res = rxResource({ stream: () => this.svc.avance() });
  // `value()` truena si la petición falló: se pregunta antes, para que el error se pinte con su «Reintentar».
  readonly dto = computed(() => (this.res.hasValue() ? this.res.value() : null));
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar el avance de clientes') : null;
  });

  readonly columnas: Columna[] = ['C', 'numeric', 'total'];
  readonly titulo = tituloLista;
  readonly claves = computed(() => this.dto()?.keys ?? []);
  readonly filas = computed(() => filasDe(this.claves()));
  readonly todas = computed(() => filaDe(this.claves(), 'all'));
  readonly tira = computed(() => { const d = this.dto(); return d ? tiraDe(d, todayMx()) : []; });

  /** La lista abierta; nace de la dirección para que un enlace compartido abra lo mismo. */
  readonly seleccion = signal<{ grupo: Grupo; columna: Columna } | null>(this.deLaDireccion());
  readonly busqueda = signal(this.url.get('q') ?? '');
  readonly lista = computed(() => {
    const s = this.seleccion();
    if (!s || !this.dto()) return null;
    return {
      titulo: tituloLista(s.grupo, s.columna),
      claves: clavesDe(this.claves(), s.grupo, s.columna).map((k) => ({ ...k, porque: porQueDe(k), destino: destinoDe(k) })),
    };
  });
  readonly visibles = computed(() => filtrarPorBusqueda(this.lista()?.claves ?? [], this.busqueda(), (k) => [k.name, k.code]));
  readonly cuantas = computed(() => {
    const n = this.lista()?.claves.length ?? 0;
    const v = this.visibles().length;
    return v === n ? `${n.toLocaleString('es-MX')} ${n === 1 ? 'clave' : 'claves'}` : `${v.toLocaleString('es-MX')} de ${n.toLocaleString('es-MX')} claves`;
  });

  constructor() {
    effect(() => {
      const s = this.seleccion();
      const q = this.busqueda().trim();
      const p = new URLSearchParams(s ? { state: s.grupo, group: s.columna, ...(q ? { q } : {}) } : {});
      this.location.replaceState(this.location.path().split('?')[0], p.toString());
    });
  }

  abrir(grupo: Grupo, columna: Columna): void {
    this.busqueda.set('');
    this.seleccion.set({ grupo, columna });
  }
  cerrar(): void { this.seleccion.set(null); this.busqueda.set(''); }
  /** La tira abre lo que falta de su grupo, o lo que ya decidió una persona. */
  abrirCifra(que: string): void { this.abrir(que === 'person' ? 'person' : 'pending', esColumna(que) ? que : 'total'); }

  /** A dónde se va desde un renglón; sin claves o sin la llave, a ningún lado. */
  enlaceDe(f: FilaAvance): Destino | null { return f.total && f.destino && this.puedeIr(f.destino) ? f.destino : null; }
  ruta(d: Destino): string { return d === 'repetidos' ? '/comercial/alta-clientes' : '/comercial/fichas-que-no-coinciden'; }
  parametros(d: Destino, clave?: string): Record<string, string> {
    return { ...(d === 'repetidos' ? { panel: 'repeated' } : {}), ...(clave ? { q: clave } : {}) };
  }
  nombreDestino(d: Destino): string { return d === 'repetidos' ? 'Decidir' : 'Ver la ficha'; }
  /** «Repetidos» vive en Alta de clientes, que pide otra llave: sin ella no se ofrece un enlace que rebota. */
  puedeIr(d: Destino): boolean {
    return d === 'fichas' || this.permisos.hasAny(Permission.COMMERCIAL_ALTA_CLIENTES, Permission.COMMERCIAL_ALTA_CLIENTES_CREDITO, Permission.COMMERCIAL_ALTA_CLIENTES_VER);
  }

  private deLaDireccion(): { grupo: Grupo; columna: Columna } | null {
    const grupo = this.url.get('state');
    const columna = this.url.get('group');
    return esGrupo(grupo) ? { grupo, columna: esColumna(columna) ? columna : 'total' } : null;
  }
}
