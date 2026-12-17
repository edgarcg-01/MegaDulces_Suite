import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { HttpErrorResponse, HttpParams } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { tap } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import type { HrLoteNomipaqDto } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { NominaPrenominaService } from '../nomina-prenomina.service';
import { RhPrenominaEquivalenciasComponent } from '../components/rh-prenomina-equivalencias.component';
import { fechaEnPalabras } from '../cheques-nomina-formato';
import { mapaDe, opcionesDeSemana, semanaEnPalabras } from '../prenomina-formato';
import {
  type FilaDelLote, filasDelLote, lecturaDelLote, listos, sinFolio, tiposSinEquivalente,
} from '../lote-nomipaq-formato';

/**
 * `[NE.4.3]` R3b · **Lote para NomiPAQ** (`/rh/lote-nomipaq`, tipo `bandeja`) — qué le falta a RH para
 * mandar la semana a NomiPAQ. Sólo lee; no arma el archivo (espera la plantilla de NomiPAQ, R3c).
 *
 * Ficha de pantalla:
 *  1. Ve, en orden: cuántos renglones de la semana salen listos y cuántos esperan; luego lo que espera,
 *     por motivo: equivalencias sin confirmar (las confirma aquí mismo), incapacidades sin folio del
 *     IMSS (cada una lleva a su incidencia) y tipos sin equivalente.
 *  2. No ve: lo listo (a un clic, con su conteo); la comparación contra lo tecleado (vive en la prenómina).
 *  3. Alcance: la semana en la dirección; cada renglón con persona, día, tipo y clave por nombre.
 *  4. Ligas: viene de Incidencias y de las equivalencias; quien no tiene persona va a «Nómina sin persona».
 *  5. Le toca: RH, con la llave de la nómina (`tania_solorio`).
 *
 * Jerarquía: primario = la lectura; secundario = lo que espera; terciario = lo listo y lo que queda fuera.
 */
@Component({
  selector: 'app-rh-lote-nomipaq',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule, RouterLink, ButtonModule, SelectModule, TableModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent, RhPrenominaEquivalenciasComponent,
  ],
  template: `
    <section class="surf-page ln-page">
      <header class="surf-page-head">
        <div>
          <h1>Lote para NomiPAQ</h1>
          <p class="ln-sub">Lo que la Suite mandaría a NomiPAQ y lo que falta para mandarlo.</p>
        </div>
        <div class="ln-head-acc">
          @if (opcionesSemana().length) {
            <p-select [options]="opcionesSemana()" optionLabel="label" optionValue="value"
                      [ngModel]="semanaElegida()" (ngModelChange)="elegirSemana($event)" ariaLabel="Viernes de pago" />
          }
          <app-freshness-pill measures="fetch" [since]="leidoEl()" />
        </div>
      </header>

      <app-load-state [loading]="res.isLoading()" [error]="error()" [isEmpty]="false" (retry)="res.reload()">
        @if (datos(); as d) {
          <div class="ln-lectura">
            <p class="ln-semana-txt">{{ semana(d) }}</p>
            <p class="ln-respuesta">{{ lectura() }}</p>
            @if (!d.resumen.cierra) {
              <p class="ln-falta" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                El lote no cuadra con la prenómina de la semana: no lo uses para decidir.</p>
            }
            <p class="ln-nota">El archivo para NomiPAQ todavía no se arma: espera la plantilla de importación.</p>
          </div>

          <app-metric-strip [items]="kpis()" ariaLabel="El lote de la semana" />

          @if (d.resumen.porMotivo.regla_propuesta > 0 || sinEquivalente().length) {
            <section class="ln-bloque" aria-labelledby="ln-eq-t">
              <h2 id="ln-eq-t">Equivalencias por confirmar</h2>
              @if (d.resumen.porMotivo.regla_propuesta > 0) {
                <p class="ln-linea">{{ reglasEnPalabras(d) }}
                  <button pButton type="button" size="small" severity="primary" id="ln-equivalencias"
                          (click)="equivalencias.set(true)">Revisar equivalencias</button></p>
              }
              @for (t of sinEquivalente(); track t.tipo) {
                <p class="ln-linea">{{ t.nombre }} no tiene clave de NomiPAQ ({{ t.dias }} {{ t.dias === 1 ? 'día' : 'días' }}).
                  <button pButton type="button" size="small" [text]="true" severity="secondary"
                          (click)="equivalencias.set(true)">Asignar clave</button></p>
              }
            </section>
          }

          @if (faltaFolio().length) {
            <section class="ln-bloque" aria-labelledby="ln-folio-t">
              <h2 id="ln-folio-t">Incapacidades sin folio del IMSS ({{ faltaFolio().length }})</h2>
              <p class="ln-nota">Si fue una cita médica, no es una incapacidad del IMSS: corrige el tipo en Incidencias.</p>
              <div class="dt-scope">
                <p-table [value]="faltaFolio()" class="surf-table surf-table--plain dt-stack" [sortMode]="'single'"
                         [tableStyle]="{ 'min-width': '36rem' }">
                  <ng-template #header>
                    <tr>
                      <th pSortableColumn="nombre" scope="col">Persona <p-sort-icon field="nombre" /></th>
                      <th pSortableColumn="fecha" scope="col">Día <p-sort-icon field="fecha" /></th>
                      <th scope="col">Incidencia</th>
                      <th scope="col"><span class="sr-only">Acción</span></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr>
                      <td data-label="Persona"><span class="ln-nombre">{{ f.nombre }}</span></td>
                      <td data-label="Día">{{ dia(f.fecha) }}</td>
                      <td data-label="Incidencia">{{ f.tipo }} · {{ f.nombreClave }}</td>
                      <td class="ln-acc">
                        @if (f.sinFolio) {
                          <a pButton size="small" [text]="true" routerLink="/rh/incidencias"
                             [queryParams]="ligaIncidencia(f)">Agregar folio</a>
                        }
                      </td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
            </section>
          }

          @if (d.resumen.detenidos === 0 && !sinEquivalente().length && d.resumen.renglones > 0) {
            <p class="ln-vacio"><i class="pi pi-check-circle" aria-hidden="true"></i> Nada pendiente en el lote de esta semana.</p>
          }

          <section class="ln-bloque" aria-labelledby="ln-fuera-t">
            <h2 id="ln-fuera-t">Fuera del lote</h2>
            <p class="ln-linea">{{ fueraSinPersona(d) }}
              @if (d.resumen.personas.sin_puente > 0) {
                <a pButton size="small" [text]="true" severity="secondary" routerLink="/rh/nomina-sin-persona">Ligar en Nómina sin persona</a>
              }</p>
            <p class="ln-linea">{{ fueraSinChecador(d) }}</p>
          </section>

          @if (listas().length) {
            <section class="ln-bloque" aria-labelledby="ln-listos-t">
              <h2 id="ln-listos-t">
                <button pButton type="button" size="small" [text]="true" severity="secondary"
                        [attr.aria-expanded]="verListos()" aria-controls="ln-listos"
                        (click)="verListos.set(!verListos())">{{ verListos() ? 'Ocultar' : 'Ver' }} los {{ listas().length }} listos</button>
              </h2>
              @if (verListos()) {
                <div class="dt-scope" id="ln-listos">
                  <p-table [value]="listas()" class="surf-table surf-table--plain dt-stack" [sortMode]="'single'"
                           [tableStyle]="{ 'min-width': '32rem' }">
                    <ng-template #header>
                      <tr>
                        <th pSortableColumn="nombre" scope="col">Persona <p-sort-icon field="nombre" /></th>
                        <th pSortableColumn="fecha" scope="col">Día <p-sort-icon field="fecha" /></th>
                        <th scope="col">Incidencia</th>
                      </tr>
                    </ng-template>
                    <ng-template #body let-f>
                      <tr>
                        <td data-label="Persona"><span class="ln-nombre">{{ f.nombre }}</span></td>
                        <td data-label="Día">{{ dia(f.fecha) }}</td>
                        <td data-label="Incidencia">{{ f.tipo }} · {{ f.nombreClave }}</td>
                      </tr>
                    </ng-template>
                  </p-table>
                </div>
              }
            </section>
          }
        }
      </app-load-state>

      <app-rh-prenomina-equivalencias [(open)]="equivalencias" (cambio)="res.reload()" />
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .dt-scope { min-width: 0; }
    .ln-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .ln-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ln-head-acc { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; }
    .ln-lectura { display: flex; flex-direction: column; gap: var(--sp-1); }
    .ln-semana-txt { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ln-respuesta { margin: 0; font-size: var(--fs-lg); font-weight: var(--fw-medium); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .ln-falta { margin: 0; display: flex; gap: var(--sp-2); align-items: baseline; color: var(--bad-fg); }
    .ln-nota { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ln-bloque { display: flex; flex-direction: column; gap: var(--sp-2); }
    .ln-bloque h2 { margin: 0; font-size: var(--fs-body); color: var(--fg-1); }
    .ln-linea { margin: 0; display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .ln-nombre { font-weight: var(--fw-medium); color: var(--fg-1); }
    .ln-acc { white-space: nowrap; text-align: right; }
    .ln-vacio { margin: 0; display: flex; gap: var(--sp-2); align-items: baseline; color: var(--fg-2); }
  `],
})
export class RhLoteNomipaqComponent {
  private readonly svc = inject(NominaPrenominaService);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);

  readonly viernes = signal<string | undefined>(this.route.snapshot.queryParamMap.get('viernes') || undefined);
  readonly leidoEl = signal<number | null>(null);
  readonly equivalencias = signal(false);
  readonly verListos = signal(false);

  readonly res = rxResource({
    params: () => ({ viernes: this.viernes() }),
    stream: ({ params }) => this.svc.lote(params.viernes).pipe(tap(() => this.leidoEl.set(Date.now()))),
  });
  // En error, `value()` lanza: se lee sólo si hay valor, y el error lo dice `error()`.
  readonly datos = computed<HrLoteNomipaqDto | null>(() => (this.res.hasValue() ? this.res.value() : null));
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'leer el lote de la semana') : null;
  });

  readonly semanaElegida = computed(() => this.viernes() ?? this.datos()?.periodo.hasta ?? null);
  readonly opcionesSemana = computed(() => opcionesDeSemana(this.datos()?.semanas ?? []));
  private readonly nombresDeClave = computed(() => mapaDe(this.datos()?.nombresDeClave, 'clave', 'nombre'));
  private readonly nombresDeTipo = computed(() => mapaDe(this.datos()?.nombresDeTipo, 'tipo', 'nombre'));

  readonly filas = computed<FilaDelLote[]>(() => filasDelLote(this.datos()?.personas ?? [], this.nombresDeClave(), this.nombresDeTipo()));
  readonly faltaFolio = computed(() => sinFolio(this.filas()));
  readonly listas = computed(() => listos(this.filas()));
  readonly sinEquivalente = computed(() => tiposSinEquivalente(this.datos()?.personas ?? [], this.nombresDeTipo()));
  readonly lectura = computed(() => lecturaDelLote(this.datos()?.resumen));

  readonly kpis = computed<MetricStripItem[]>(() => {
    const r = this.datos()?.resumen;
    if (!r) return [];
    return [
      { label: 'Esperan', value: r.detenidos, format: 'number', tone: r.detenidos > 0 ? 'warn' : undefined,
        sub: `de ${r.renglones} ${r.renglones === 1 ? 'renglón' : 'renglones'}` },
      { label: 'Listos', value: r.listos, format: 'number' },
      { label: 'Personas fuera del lote', value: r.personas.sin_puente + r.personas.sin_reloj, format: 'number',
        sub: 'sin persona en la Suite o sin checador' },
    ];
  });

  elegirSemana(s: string): void {
    if (!s || s === this.semanaElegida()) return;
    this.viernes.set(s);
    this.verListos.set(false);
    this.location.replaceState(this.location.path().split('?')[0], new HttpParams().set('viernes', s).toString());
  }

  semana(d: HrLoteNomipaqDto) { return semanaEnPalabras(d.periodo); }
  dia(f: string) { return fechaEnPalabras(f); }

  reglasEnPalabras(d: HrLoteNomipaqDto): string {
    const n = d.resumen.porMotivo.regla_propuesta;
    return `${n} ${n === 1 ? 'renglón usa' : 'renglones usan'} una equivalencia que RH no ha confirmado (${d.mapa.propuestos} de ${d.mapa.propuestos + d.mapa.confirmados} sin confirmar).`;
  }
  fueraSinPersona(d: HrLoteNomipaqDto): string {
    const n = d.resumen.personas.sin_puente;
    return n === 0 ? 'Todas las personas de NomiPAQ tienen persona en la Suite.'
      : `${n} ${n === 1 ? 'persona de NomiPAQ no tiene' : 'personas de NomiPAQ no tienen'} persona en la Suite.`;
  }
  fueraSinChecador(d: HrLoteNomipaqDto): string {
    const n = d.resumen.personas.sin_reloj;
    return n === 0 ? 'Todas tienen días medidos en la Suite.'
      : `${n} ${n === 1 ? 'persona no tiene' : 'personas no tienen'} días medidos en la Suite: sus incidencias se siguen tecleando en NomiPAQ.`;
  }
  ligaIncidencia(f: FilaDelLote): Record<string, string> {
    const q: Record<string, string> = { desde: f.fecha, abrir: f.sinFolio?.id ?? '' };
    if (f.sinFolio?.sitio) q['site'] = f.sinFolio.sitio;
    return q;
  }
}
