import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { HttpErrorResponse, HttpParams } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { tap } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import type {
  HrCeldaCostoDto, HrClaseCostoDto, HrCostoNominaDto, HrPersonaCostoDto, HrPersonasCostoDto,
} from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CostoNominaService } from '../costo-nomina.service';
import { fechaEnPalabras } from '../cheques-nomina-formato';
import {
  TEXTO_SIN_CLASIFICAR, agruparCosto, asignacionEnPalabras, avisosDelPeriodo, celdasDelPeriodo,
  consultaDeCelda, cuadraConCelda, diaDeCorte, dinero, mesCorto, mesLargo, mesesAscendentes, mesesDelPeriodo,
  normalizarPeriodo, porcentaje, porqueAparte, rangoEnPalabras, sumaDe, textoAsignacion, tituloCelda,
  totalesDelPeriodo, type VistaCosto,
} from '../costo-nomina-formato';

/**
 * `[NE.3.4]` R2 — **Costo de nómina**: dónde se va el dinero de la nómina, por sucursal y área.
 *
 * Tipo de pantalla: **`tablero`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta, en una oración y sin
 * «y»: **«¿dónde se va el dinero de la nómina?»**. Dirección decide dónde meter la mano; el cambio
 * mes a mes es contra qué se compara (las columnas), no una segunda pregunta. No hay captura ni
 * botón principal: sólo lee.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Qué ve al entrar, y en qué orden.** Arriba, si existen, los avisos (cuotas sin clasificar,
 *    asignación propuesta). Luego el universo y la edad («enero a diciembre de 2026 · nómina al
 *    viernes 11 de diciembre») y la tira: el costo del periodo, lo que no tiene área y lo que no
 *    tiene sucursal. Luego la tabla por sucursal, la que más cuesta primero, con una columna por mes
 *    y lo sin asignar al final. ⭐ **Abre con el año del mes más reciente**, no con el último mes: la
 *    nómina se paga por semana (un mes con cinco viernes cuesta más que uno con cuatro) y el último
 *    mes casi siempre va a medias, así que un mes solo engaña; el año da la distribución y las
 *    columnas dan el cambio mes a mes.
 * 2. **Qué NO ve.** Los nombres de tablas y repositorios de ContPAQi; las personas (a un clic, en
 *    la celda); lo que no entró al costo va al final, pequeño, con su porqué. El número de personas
 *    no se suma entre celdas (la misma persona cuenta en varios meses): se dice sólo en la celda.
 * 3. **Accesibilidad.** Desde y hasta, y la vista (por sucursal o por área) viven en la dirección.
 *    Cada renglón se abre a sus áreas (o sucursales), y cada importe de mes a sus personas en una
 *    ventana encima; cada persona, a sus semanas con su departamento y su recibo. Todo con teclado
 *    (cada apertura es un botón). La sucursal por nombre. «Sin área» y «Sin sucursal» se dicen con
 *    palabra, nunca como cero; un mes sin nómina en un renglón es «—».
 * 4. **Ligas.** Viene de los pagos de NomiPAQ y del recibo timbrado de cada semana (el departamento
 *    de esa semana), más el puente de RH departamento → sucursal y área. ⚠️ El recibo no se abre
 *    desde aquí: no hay pantalla del recibo de nómina; se muestra su documento de ContPAQi para
 *    ubicarlo (hueco declarado, igual que en Cheques de nómina).
 * 5. **Le toca a esta pantalla.** Sí: es la única que cuenta el costo por sucursal y área. Confirmar
 *    el puente (quitar «propuesta») y clasificar las cuotas es de RH y no tiene pantalla todavía.
 *
 * Jerarquía: primario = el costo del periodo; secundario = el costo por sucursal (o área) y por mes;
 * terciario = las personas, las semanas y los recibos.
 */
@Component({
  selector: 'app-rh-costo-nomina',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule, ButtonModule, InputTextModule, SelectModule, TableModule, TagModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SidePeekComponent, SegmentedComponent,
    ContextHelpComponent,
  ],
  template: `
    <section class="surf-page cs-page">
      <header class="surf-page-head">
        <div>
          <h1>Costo de nómina</h1>
          <p class="cs-sub">Percepciones más cuotas patronales, por sucursal y área.</p>
        </div>
        <div class="cs-head-acc">
          <app-freshness-pill measures="fetch" [since]="leidoEl()" />
          <app-context-help topic="rh-costo-nomina" />
        </div>
      </header>

      @if (periodo()) {
        <div class="cs-filtros" role="group" aria-label="Periodo y vista">
          <div class="cs-campo">
            <label for="cs-desde">Desde</label>
            <p-select inputId="cs-desde" [options]="opcionesMes()" optionLabel="label" optionValue="value"
                      [ngModel]="periodo()?.desde" (ngModelChange)="elegirDesde($event)" class="cs-mes" />
          </div>
          <div class="cs-campo">
            <label for="cs-hasta">Hasta</label>
            <p-select inputId="cs-hasta" [options]="opcionesHasta()" optionLabel="label" optionValue="value"
                      [ngModel]="periodo()?.hasta" (ngModelChange)="elegirHasta($event)" class="cs-mes" />
          </div>
          <app-segmented [options]="opcionesVista" [value]="vista()" (valueChange)="elegirVista($event)"
                         ariaLabel="Agrupar por" />
        </div>

        @if (sinClasificar() || textoPropuesta()) {
          <ul class="cs-avisos">
            @if (sinClasificar()) {
              <li class="cs-aviso cs-aviso--mal"><i class="pi pi-exclamation-circle" aria-hidden="true"></i>{{ textoSinClasificar }}</li>
            }
            @if (textoPropuesta(); as t) {
              <li class="cs-aviso"><i class="pi pi-info-circle" aria-hidden="true"></i>{{ t }}</li>
            }
          </ul>
        }

        <p class="cs-universo">{{ universo() }}</p>
        <app-metric-strip [items]="kpis()" [instant]="true" ariaLabel="Costo de nómina del periodo"
                          (drill)="abrirCifra($event)" />
      }

      <app-load-state [loading]="res.isLoading() && !dto()" [error]="error()"
                      [isEmpty]="!!dto() && !grupos().length" emptyIcon="pi-inbox"
                      emptyTitle="Sin nómina en este periodo"
                      [emptyHint]="pistaDelVacio()" (retry)="res.reload()">
        <h2 class="cs-t" id="cs-tabla">{{ vista() === 'sucursal' ? 'Por sucursal' : 'Por área' }}
          <span class="cs-t-n">{{ grupos().length }} {{ grupos().length === 1 ? 'renglón' : 'renglones' }}</span></h2>
        <div class="dt-scope">
          <p-table [value]="grupos()" dataKey="clave" [expandedRowKeys]="abiertas()"
                   class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first dt-stack"
                   [tableStyle]="{ 'min-width': anchoMinimo() }">
            <ng-template #header>
              <tr>
                <th scope="col" pSortableColumn="nombre">{{ vista() === 'sucursal' ? 'Sucursal' : 'Área' }} <p-sort-icon field="nombre" /></th>
                @if (unMes()) {
                  <th scope="col" class="comm-num" pSortableColumn="percepcionesCentavos">Percepciones <p-sort-icon field="percepcionesCentavos" /></th>
                  <th scope="col" class="comm-num" pSortableColumn="cuotasCentavos">Cuotas patronales <p-sort-icon field="cuotasCentavos" /></th>
                } @else {
                  @for (m of columnas(); track m) {
                    <th scope="col" class="comm-num" [pSortableColumn]="'porMes.' + m">
                      {{ mesColumna(m) }} <p-sort-icon [field]="'porMes.' + m" />
                      @if (corte(m); as d) { <span class="cs-th-sub">al {{ d }}</span> }
                    </th>
                  }
                }
                <th scope="col" class="comm-num" pSortableColumn="totalCentavos">Total sin IVA <p-sort-icon field="totalCentavos" /></th>
                <th scope="col" class="comm-num" pSortableColumn="totalCentavos">Porcentaje</th>
              </tr>
            </ng-template>
            <ng-template #body let-g let-expanded="expanded">
              <tr [class.cs-falta]="g.tipo !== 'normal'">
                <td class="dt-id" role="cell">
                  <button type="button" class="cs-abrir cs-nombre" [attr.aria-expanded]="!!expanded"
                          [attr.aria-label]="(expanded ? 'Ocultar el detalle de ' : 'Ver el detalle de ') + g.nombre"
                          (click)="alternar(g.clave)">
                    <span class="pi" [class.pi-chevron-down]="expanded" [class.pi-chevron-right]="!expanded" aria-hidden="true"></span>{{ g.nombre }}
                  </button>
                </td>
                @if (unMes()) {
                  <td data-label="Percepciones" class="comm-num" role="cell">{{ dinero(g.percepcionesCentavos) }}</td>
                  <td data-label="Cuotas patronales" class="comm-num" role="cell">{{ dinero(g.cuotasCentavos) }}</td>
                } @else {
                  @for (m of columnas(); track m) {
                    <td [attr.data-label]="mesLargo(m)" class="comm-num" role="cell">
                      @if (g.porMes[m] !== undefined) { {{ dinero(g.porMes[m]) }} } @else { <span class="cs-nada">—</span> }
                    </td>
                  }
                }
                <td data-label="Total sin IVA" class="comm-num cs-total" role="cell">{{ dinero(g.totalCentavos) }}</td>
                <td data-label="Porcentaje" class="comm-num cs-pct" role="cell">{{ pct(g.totalCentavos) }}</td>
              </tr>
            </ng-template>
            <ng-template #expandedrow let-g>
              @for (h of g.hijos; track h.clave) {
                <tr class="cs-hijo" [class.cs-falta]="h.tipo !== 'normal'">
                  <td class="dt-id cs-hijo-nombre" role="cell">{{ h.nombre }}</td>
                  @if (unMes()) {
                    <td data-label="Percepciones" class="comm-num" role="cell">{{ dinero(h.percepcionesCentavos) }}</td>
                    <td data-label="Cuotas patronales" class="comm-num" role="cell">{{ dinero(h.cuotasCentavos) }}</td>
                  } @else {
                    @for (m of columnas(); track m) {
                      <td [attr.data-label]="mesLargo(m)" class="comm-num" role="cell">
                        @if (h.celdas[m]; as c) {
                          <button type="button" class="cs-celda" (click)="abrirCelda(c)"
                                  [attr.aria-label]="'Ver las personas de ' + titulo(c) + ', ' + mesLargo(m)">{{ dinero(c.totalCentavos) }}</button>
                        } @else { <span class="cs-nada">—</span> }
                      </td>
                    }
                  }
                  <td data-label="Total sin IVA" class="comm-num" role="cell">
                    @if (unMes() && h.celdas[columnas()[0]]; as c) {
                      <button type="button" class="cs-celda" (click)="abrirCelda(c)"
                              [attr.aria-label]="'Ver las personas de ' + titulo(c)">{{ dinero(c.totalCentavos) }}</button>
                    } @else { {{ dinero(h.totalCentavos) }} }
                  </td>
                  <td data-label="Porcentaje" class="comm-num cs-pct" role="cell">{{ pct(h.totalCentavos) }}</td>
                </tr>
              }
            </ng-template>
            <ng-template #footer>
              <tr class="cs-pie">
                <td class="dt-id" role="cell">Costo del periodo</td>
                @if (unMes()) {
                  <td data-label="Percepciones" class="comm-num" role="cell">{{ dinero(totales().percepcionesCentavos) }}</td>
                  <td data-label="Cuotas patronales" class="comm-num" role="cell">{{ dinero(totales().cuotasCentavos) }}</td>
                } @else {
                  @for (m of columnas(); track m) {
                    <td [attr.data-label]="mesLargo(m)" class="comm-num" role="cell">{{ dinero(totales().porMes[m] ?? 0) }}</td>
                  }
                }
                <td data-label="Total sin IVA" class="comm-num" role="cell">{{ dinero(totales().totalCentavos) }}</td>
                <td data-label="Porcentaje" class="comm-num" role="cell">{{ pct(totales().totalCentavos) }}</td>
              </tr>
            </ng-template>
          </p-table>
          <!-- Apilada en el teléfono, la tabla pierde su pie: la tira de dense-table.css lo repone. -->
          <div class="dt-totales" role="group" aria-label="Costo del periodo">
            <p>Costo del periodo</p>
            <dl>
              <div><dt>Percepciones</dt><dd>{{ dinero(totales().percepcionesCentavos) }}</dd></div>
              <div><dt>Cuotas patronales</dt><dd>{{ dinero(totales().cuotasCentavos) }}</dd></div>
              <div><dt>Total</dt><dd><strong>{{ dinero(totales().totalCentavos) }}</strong></dd></div>
            </dl>
          </div>
        </div>

        @if (aparte().length) {
          <section class="cs-aparte" aria-labelledby="cs-aparte-t">
            <h2 id="cs-aparte-t" class="cs-t2">Fuera del costo <span class="cs-t-n">{{ rangoCompleto() }}</span></h2>
            <ul>
              @for (a of aparte(); track a.numero + ':' + a.clase) {
                <li>
                  <span class="cs-a-nombre">{{ a.nombre }} <span class="cs-a-num">concepto {{ a.numero }}</span></span>
                  <span class="cs-a-importe">{{ dinero(a.importeCentavos) }}</span>
                  <span class="cs-a-porque">{{ porque(a.clase) }}</span>
                </li>
              }
            </ul>
          </section>
        }
      </app-load-state>

      <!-- La celda abierta: sus personas, y de cada persona sus semanas y sus recibos. -->
      <app-side-peek [open]="!!celdaAbierta()" (openChange)="!$event && cerrarCelda()" [title]="tituloPeek()"
                     [subtitle]="subtituloPeek()" [width]="760">
        @if (celdaAbierta(); as c) {
          <div class="cs-p-resumen">
            <span class="cs-p-total">{{ dinero(c.totalCentavos) }}</span>
            <span class="cs-p-dato">{{ c.personas }} {{ c.personas === 1 ? 'persona' : 'personas' }} · percepciones {{ dinero(c.percepcionesCentavos) }} · cuotas patronales {{ dinero(c.cuotasCentavos) }}</span>
            @if (c.departamentos.length) {
              <span class="cs-p-dato">Departamento del recibo: {{ c.departamentos.join(', ') }}</span>
            }
            @if (c.personasSinRecibo) {
              <span class="cs-p-dato"><i class="pi pi-history" aria-hidden="true"></i>
                {{ c.personasSinRecibo }} {{ c.personasSinRecibo === 1 ? 'persona ubicada' : 'personas ubicadas' }} con su departamento de hoy: alguna semana no hubo recibo.</span>
            }
          </div>

          <app-load-state [loading]="personasRes.isLoading()" [error]="errorPersonas()" [skeletonRows]="5"
                          [isEmpty]="!!personas() && !personas()!.personas.length" emptyIcon="pi-users"
                          emptyTitle="Nadie en esta celda" (retry)="personasRes.reload()">
            @if (personas(); as p) {
              @if (cuadra()) {
                <p class="cs-cuadra"><i class="pi pi-check" aria-hidden="true"></i>Las personas suman lo mismo que el tablero.</p>
              } @else {
                <p class="cs-no-cuadra"><i class="pi pi-exclamation-circle" aria-hidden="true"></i>No cuadra con el tablero: las personas suman {{ dinero(sumaPersonas()) }} y la celda {{ dinero(c.totalCentavos) }}.</p>
              }
              @if (p.personas.length > 8) {
                <div class="cs-buscar">
                  <label for="cs-buscar" class="sr-only">Buscar persona</label>
                  <input pInputText id="cs-buscar" type="search" enterkeyhint="search" autocomplete="off"
                         placeholder="Buscar por nombre o código" [ngModel]="buscar()" (ngModelChange)="buscar.set($event)" />
                  <span class="cs-t-n">{{ personasVisibles().length }} de {{ p.personas.length }}</span>
                </div>
              }
              <div class="dt-scope">
              <p-table [value]="personasVisibles()" dataKey="codigo" [expandedRowKeys]="personasAbiertas()"
                       class="surf-table surf-table--plain dt-stack">
                <ng-template #header>
                  <tr>
                    <th scope="col" pSortableColumn="nombre">Persona <p-sort-icon field="nombre" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="percepcionesCentavos">Percepciones <p-sort-icon field="percepcionesCentavos" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="cuotasCentavos">Cuotas patronales <p-sort-icon field="cuotasCentavos" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="totalCentavos">Total sin IVA <p-sort-icon field="totalCentavos" /></th>
                  </tr>
                </ng-template>
                <ng-template #body let-x let-expanded="expanded">
                  <tr>
                    <td class="dt-id" role="cell">
                      <button type="button" class="cs-abrir" [attr.aria-expanded]="!!expanded"
                              [attr.aria-label]="(expanded ? 'Ocultar las semanas de ' : 'Ver las semanas de ') + (x.nombre || x.codigo)"
                              (click)="alternarPersona(x.codigo)">
                        <span class="pi" [class.pi-chevron-down]="expanded" [class.pi-chevron-right]="!expanded" aria-hidden="true"></span>
                        <span>
                          <span class="cs-persona">{{ x.nombre || 'Sin nombre en el padrón' }}</span>
                          <span class="cs-codigo">Código de nómina {{ x.codigo }} · {{ x.semanas.length }} {{ x.semanas.length === 1 ? 'semana' : 'semanas' }}</span>
                        </span>
                      </button>
                    </td>
                    <td data-label="Percepciones" class="comm-num" role="cell">{{ dinero(x.percepcionesCentavos) }}</td>
                    <td data-label="Cuotas patronales" class="comm-num" role="cell">{{ dinero(x.cuotasCentavos) }}</td>
                    <td data-label="Total sin IVA" class="comm-num cs-total" role="cell">{{ dinero(x.totalCentavos) }}</td>
                  </tr>
                </ng-template>
                <ng-template #expandedrow let-x>
                  @for (s of x.semanas; track s.fecha) {
                    <tr class="cs-hijo">
                      <td class="dt-id cs-semana" role="cell">
                        <span class="cs-fecha">Pago del {{ fecha(s.fecha) }}</span>
                        <span class="cs-codigo">
                          {{ s.departamento || 'Sin departamento' }}
                          @if (s.origenDepartamento === 'actual') {
                            <p-tag value="Departamento de hoy" severity="secondary" icon="pi pi-history" />
                          }
                        </span>
                        @for (r of s.recibos; track r) {
                          <span class="cs-recibo">Recibo timbrado, documento de ContPAQi {{ r }}</span>
                        } @empty {
                          <span class="cs-nada">Sin recibo timbrado</span>
                        }
                      </td>
                      <td data-label="Percepciones" class="comm-num" role="cell">{{ dinero(s.percepcionesCentavos) }}</td>
                      <td data-label="Cuotas patronales" class="comm-num" role="cell">{{ dinero(s.cuotasCentavos) }}</td>
                      <td data-label="Total sin IVA" class="comm-num" role="cell">{{ dinero(s.totalCentavos) }}</td>
                    </tr>
                  }
                </ng-template>
                <ng-template #footer>
                  <tr class="cs-pie">
                    <td class="dt-id" role="cell">{{ buscar().trim() ? 'Total de lo que se ve' : 'Total de la celda' }}</td>
                    <td data-label="Percepciones" class="comm-num" role="cell">{{ dinero(pieVisible().percepciones) }}</td>
                    <td data-label="Cuotas patronales" class="comm-num" role="cell">{{ dinero(pieVisible().cuotas) }}</td>
                    <td data-label="Total sin IVA" class="comm-num" role="cell">{{ dinero(pieVisible().total) }}</td>
                  </tr>
                </ng-template>
              </p-table>
              <div class="dt-totales" role="group" [attr.aria-label]="buscar().trim() ? 'Total de lo que se ve' : 'Total de la celda'">
                <p>{{ buscar().trim() ? 'Total de lo que se ve' : 'Total de la celda' }}</p>
                <dl>
                  <div><dt>Percepciones</dt><dd>{{ dinero(pieVisible().percepciones) }}</dd></div>
                  <div><dt>Cuotas patronales</dt><dd>{{ dinero(pieVisible().cuotas) }}</dd></div>
                  <div><dt>Total</dt><dd><strong>{{ dinero(pieVisible().total) }}</strong></dd></div>
                </dl>
              </div>
              </div>
            }
          </app-load-state>
        }
      </app-side-peek>
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .dt-scope { min-width: 0; }
    .cs-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .cs-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .cs-head-acc { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; }
    .cs-filtros { display: flex; flex-wrap: wrap; gap: var(--sp-3) var(--sp-4); align-items: flex-end; }
    .cs-campo { display: flex; flex-direction: column; gap: var(--sp-1); }
    .cs-campo label { font-size: var(--fs-sm); color: var(--fg-2); }
    .cs-mes { min-width: 12rem; }
    .cs-avisos { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-1); }
    .cs-aviso { display: flex; gap: var(--sp-2); align-items: baseline; font-size: var(--fs-sm); color: var(--fg-1); }
    .cs-aviso .pi { color: var(--text-muted); }
    .cs-aviso--mal, .cs-aviso--mal .pi { color: var(--bad-fg); }
    .cs-universo { margin: 0; font-size: var(--fs-sm); color: var(--fg-2); }
    .cs-t { margin: 0 0 var(--sp-2); font-size: var(--fs-lg); color: var(--fg-1); display: flex; gap: var(--sp-2); align-items: baseline; }
    .cs-t2 { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); display: flex; gap: var(--sp-2); align-items: baseline; }
    .cs-t-n { font-size: var(--fs-xs); font-weight: var(--fw-regular); color: var(--text-muted); }
    .cs-abrir { display: inline-flex; gap: var(--sp-2); align-items: baseline; background: none; border: 0; padding: 0; font: inherit; color: inherit; text-align: left; cursor: pointer; }
    .cs-abrir .pi { font-size: var(--fs-xs); color: var(--text-muted); }
    .cs-abrir:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .cs-th-sub { display: block; font-size: var(--fs-xs); font-weight: var(--fw-regular); color: var(--text-muted); }
    .cs-nombre { font-weight: var(--fw-medium); color: var(--fg-1); }
    .cs-total { font-weight: var(--fw-medium); color: var(--fg-1); }
    .cs-pct { color: var(--fg-2); }
    .cs-falta .cs-nombre, .cs-falta .cs-hijo-nombre { font-style: italic; }
    .cs-hijo-nombre, .cs-semana { padding-left: var(--sp-6); color: var(--fg-2); }
    .cs-hijo td { font-size: var(--fs-sm); }
    .cs-nada { color: var(--text-faint); }
    .cs-celda { background: none; border: 0; padding: 0; font: inherit; color: var(--fg-1); cursor: pointer;
                text-decoration: underline; text-decoration-color: var(--border-color); text-underline-offset: 3px;
                font-variant-numeric: tabular-nums; }
    .cs-celda:hover { text-decoration-color: currentColor; }
    .cs-celda:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .cs-pie td { font-weight: var(--fw-medium); color: var(--fg-1); }
    .cs-aparte ul { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-2); }
    .cs-aparte li { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); align-items: baseline; font-size: var(--fs-sm); color: var(--fg-2); }
    .cs-a-nombre { color: var(--fg-1); }
    .cs-a-num, .cs-a-porque { font-size: var(--fs-xs); color: var(--text-muted); }
    .cs-a-importe { font-variant-numeric: tabular-nums; }
    .cs-p-resumen { display: flex; flex-direction: column; gap: var(--sp-1); margin-bottom: var(--sp-4); }
    .cs-p-total { font-size: var(--fs-h2); font-weight: var(--fw-bold); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .cs-p-dato { font-size: var(--fs-sm); color: var(--fg-2); }
    .cs-cuadra, .cs-no-cuadra { display: flex; gap: var(--sp-2); align-items: baseline; margin: 0 0 var(--sp-3); font-size: var(--fs-sm); color: var(--fg-2); }
    .cs-no-cuadra { color: var(--bad-fg); }
    .cs-buscar { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; margin-bottom: var(--sp-3); }
    .cs-buscar input { flex: 1 1 16rem; }
    .cs-persona, .cs-fecha { display: block; color: var(--fg-1); }
    .cs-persona { font-weight: var(--fw-medium); }
    .cs-codigo { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; font-size: var(--fs-xs); color: var(--text-muted); }
    .cs-recibo { display: block; font-size: var(--fs-xs); color: var(--text-muted); font-family: var(--font-mono); user-select: all; overflow-wrap: anywhere; }
    @media (pointer: coarse) { .cs-abrir, .cs-celda { min-height: 44px; } }
  `],
})
export class RhCostoNominaComponent {
  private readonly svc = inject(CostoNominaService);
  private readonly location = inject(Location);
  private readonly route = inject(ActivatedRoute);

  readonly textoSinClasificar = TEXTO_SIN_CLASIFICAR;

  // ── El tablero: una sola lectura de todos los meses; el periodo se filtra aquí ──────────────

  readonly leidoEl = signal<number | null>(null);
  readonly res = rxResource({
    stream: () => this.svc.tablero().pipe(tap(() => this.leidoEl.set(Date.now()))),
  });
  readonly dto = computed<HrCostoNominaDto | null>(() => (this.res.hasValue() ? this.res.value() : null));
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar el costo de nómina') : null;
  });

  // ── Periodo y vista (viven en la dirección) ────────────────────────────────────────────────

  private readonly q = this.route.snapshot.queryParamMap;
  readonly desdeElegido = signal<string | null>(this.q.get('desde'));
  readonly hastaElegido = signal<string | null>(this.q.get('hasta'));
  readonly vista = signal<VistaCosto>(this.q.get('vista') === 'area' ? 'area' : 'sucursal');

  readonly opcionesVista: SegOption[] = [
    { label: 'Por sucursal', value: 'sucursal' },
    { label: 'Por área', value: 'area' },
  ];

  readonly periodo = computed(() => {
    const d = this.dto();
    return d ? normalizarPeriodo(d.meses, this.desdeElegido(), this.hastaElegido()) : null;
  });
  readonly opcionesMes = computed(() =>
    mesesAscendentes(this.dto()?.meses ?? []).map((m) => ({ label: mesLargo(m), value: m })));
  /** Poka-yoke: «hasta» no ofrece meses anteriores a «desde». */
  readonly opcionesHasta = computed(() => {
    const desde = this.periodo()?.desde ?? '';
    return this.opcionesMes().filter((o) => o.value >= desde);
  });

  readonly columnas = computed(() => {
    const d = this.dto();
    const p = this.periodo();
    return d && p ? mesesDelPeriodo(d.meses, p) : [];
  });
  readonly unMes = computed(() => this.columnas().length === 1);
  private readonly cruzaAnio = computed(() => {
    const c = this.columnas();
    return c.length > 1 && c[0].slice(0, 4) !== c[c.length - 1].slice(0, 4);
  });
  readonly anchoMinimo = computed(() => (this.unMes() ? '40rem' : `${20 + this.columnas().length * 7.5}rem`));

  private readonly celdasPeriodo = computed(() => {
    const d = this.dto();
    const p = this.periodo();
    return d && p ? celdasDelPeriodo(d.celdas, p) : [];
  });
  readonly grupos = computed(() => {
    const d = this.dto();
    const p = this.periodo();
    return d && p ? agruparCosto(d.celdas, p, this.vista()) : [];
  });
  readonly totales = computed(() => totalesDelPeriodo(this.celdasPeriodo()));
  readonly avisos = computed(() => avisosDelPeriodo(this.celdasPeriodo()));
  readonly textoPropuesta = computed(() => textoAsignacion(this.avisos().asignacion));
  readonly sinClasificar = computed(() => !!this.dto()?.avisos.hayConceptosSinClasificar);
  readonly aparte = computed(() => this.dto()?.aparte ?? []);
  /** El universo de «Fuera del costo»: el servidor lo cuenta sobre todos los meses que mandó. */
  readonly rangoCompleto = computed(() => {
    const d = this.dto();
    return d ? rangoEnPalabras(d.desde, d.hasta) : '';
  });

  readonly universo = computed(() => {
    const p = this.periodo();
    if (!p) return '';
    const r = rangoEnPalabras(p.desde, p.hasta);
    const hasta = this.dto()?.fuentes.nomipaqHasta;
    const rango = r.charAt(0).toUpperCase() + r.slice(1);
    return hasta ? `${rango} · nómina al ${fechaEnPalabras(hasta)}` : `${rango} · sin fecha de la última nómina`;
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    if (!this.periodo()) return [];
    const t = this.totales();
    const a = this.avisos();
    const conSinAsignar = a.sinAsignarCentavos ? ' · incluye lo sin asignar' : '';
    return [
      { label: 'Costo del periodo', value: dinero(t.totalCentavos), format: 'text',
        sub: `percepciones ${dinero(t.percepcionesCentavos)} · cuotas patronales ${dinero(t.cuotasCentavos)}` },
      { label: 'Sin área', value: dinero(a.sinAreaCentavos), format: 'text',
        sub: `${porcentaje(a.sinAreaCentavos, t.totalCentavos)} del costo · esperan que RH diga el área${conSinAsignar}`,
        drill: a.sinAreaCentavos ? 'sin-area' : undefined, drillLabel: 'Ver lo que no tiene área' },
      { label: 'Sin sucursal', value: dinero(a.sinSucursalCentavos), format: 'text',
        sub: `${porcentaje(a.sinSucursalCentavos, t.totalCentavos)} del costo${conSinAsignar}`,
        drill: a.sinSucursalCentavos ? 'sin-sucursal' : undefined, drillLabel: 'Ver lo que no tiene sucursal' },
    ];
  });

  readonly pistaDelVacio = computed(() => {
    const d = this.dto();
    if (d && !d.meses.length) return 'Todavía no hay pagos de nómina de 2026.';
    return 'Elige otro periodo.';
  });

  constructor() {
    /** Lo que la persona eligió se escribe en la dirección: un enlace compartido abre lo mismo. */
    effect(() => {
      const p = this.periodo();
      const v = this.vista();
      if (!p) return;
      const q = new HttpParams().set('desde', p.desde).set('hasta', p.hasta).set('vista', v);
      this.location.replaceState(this.location.path().split('?')[0], q.toString());
    });
  }

  // ── Abrir renglones ────────────────────────────────────────────────────────────────────────

  readonly abiertas = signal<Record<string, boolean>>({});

  alternar(clave: string): void {
    this.abiertas.update((a) => {
      const n = { ...a };
      if (n[clave]) delete n[clave]; else n[clave] = true;
      return n;
    });
  }

  /** Una cifra de la tira se recorre: «Sin área» abre lo que no tiene área, por área. */
  abrirCifra(llave: string): void {
    if (llave === 'sin-area') {
      this.vista.set('area');
      this.abiertas.set({ 'area:': true, 'sin-asignar': true });
    } else if (llave === 'sin-sucursal') {
      this.vista.set('sucursal');
      this.abiertas.set({ 'sucursal:': true, 'sin-asignar': true });
    } else return;
    setTimeout(() => document.getElementById('cs-tabla')?.scrollIntoView({ block: 'start' }));
  }

  elegirDesde(m: string): void {
    if (!m) return;
    this.desdeElegido.set(m);
    const h = this.periodo()?.hasta;
    if (!h || h < m) this.hastaElegido.set(m);
    else this.hastaElegido.set(h);
  }

  elegirHasta(m: string): void {
    if (!m) return;
    const d = this.periodo()?.desde;
    if (d) this.desdeElegido.set(d);
    this.hastaElegido.set(m);
  }

  elegirVista(v: string): void {
    this.vista.set(v === 'area' ? 'area' : 'sucursal');
  }

  // ── La celda abierta ───────────────────────────────────────────────────────────────────────

  readonly celdaAbierta = signal<HrCeldaCostoDto | null>(null);
  readonly personasRes = rxResource({
    params: () => {
      const c = this.celdaAbierta();
      return c ? consultaDeCelda(c) : undefined;
    },
    stream: ({ params }) => this.svc.personas(params),
  });
  readonly personas = computed<HrPersonasCostoDto | null>(() => (this.personasRes.hasValue() ? this.personasRes.value() : null));
  readonly errorPersonas = computed(() => {
    const e = this.personasRes.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar las personas de esta celda') : null;
  });
  readonly cuadra = computed(() => {
    const p = this.personas();
    const c = this.celdaAbierta();
    return !!p && !!c && cuadraConCelda(p, c);
  });
  readonly sumaPersonas = computed(() => sumaDe(this.personas()?.personas ?? [], (x) => x.totalCentavos));

  readonly buscar = signal('');
  readonly personasVisibles = computed<HrPersonaCostoDto[]>(() =>
    filtrarPorBusqueda(this.personas()?.personas ?? [], this.buscar(), (x) => [x.nombre, x.codigo]));
  readonly pieVisible = computed(() => {
    const xs = this.personasVisibles();
    return {
      percepciones: sumaDe(xs, (x) => x.percepcionesCentavos),
      cuotas: sumaDe(xs, (x) => x.cuotasCentavos),
      total: sumaDe(xs, (x) => x.totalCentavos),
    };
  });
  readonly personasAbiertas = signal<Record<string, boolean>>({});

  readonly tituloPeek = computed(() => {
    const c = this.celdaAbierta();
    return c ? tituloCelda(c, this.vista()) : '';
  });
  readonly subtituloPeek = computed(() => {
    const c = this.celdaAbierta();
    return c ? `${mesLargo(c.mes)} · ${asignacionEnPalabras(c.asignacion)}` : null;
  });

  abrirCelda(c: HrCeldaCostoDto): void {
    this.buscar.set('');
    this.personasAbiertas.set({});
    this.celdaAbierta.set(c);
  }

  cerrarCelda(): void {
    this.celdaAbierta.set(null);
  }

  alternarPersona(codigo: string): void {
    this.personasAbiertas.update((a) => {
      const n = { ...a };
      if (n[codigo]) delete n[codigo]; else n[codigo] = true;
      return n;
    });
  }

  // ── Lo que la plantilla pregunta ───────────────────────────────────────────────────────────

  dinero(c: number | null | undefined) { return dinero(c); }
  mesLargo(m: string) { return mesLargo(m); }
  mesColumna(m: string) { return mesCorto(m, this.cruzaAnio()); }
  corte(m: string) { return diaDeCorte(m, this.dto()?.fuentes.nomipaqHasta); }
  pct(c: number) { return porcentaje(c, this.totales().totalCentavos); }
  fecha(f: string) { return fechaEnPalabras(f); }
  porque(clase: HrClaseCostoDto) { return porqueAparte(clase); }
  titulo(c: HrCeldaCostoDto) { return tituloCelda(c, this.vista()); }
}
