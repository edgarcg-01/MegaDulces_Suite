import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { InputTextModule } from 'primeng/inputtext';
import {
  ETIQUETA_AREA_ACUERDO, ETIQUETA_SITUACION_ACUERDO, ETIQUETA_SITUACION_REUNION,
  type AreaAcuerdo, type PlanDeTrabajo, type PlanesDeTrabajo, type SituacionAcuerdo, type SituacionPlan,
} from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { AcuerdosProveedoresService } from '../acuerdos-proveedores.service';
import { fechaMx, plazoEnPalabras, responsableEnPalabras, SEVERIDAD_ACUERDO } from '../acuerdos-proveedores';
import { aniosDelPlan as aniosDeCitas, diaCorto } from '../citas-proveedores';
import { proveedorEnPalabras } from '../revision-proveedores';
import {
  agendarPlan, avanceAparte, avanceEnPalabras, ETIQUETA_FILTRO_PLAN, etiquetaPlan, filtrarPlanes, pesoPlan, respuestaPlan,
  SEVERIDAD_PLAN, situacionPlanAparte, type FiltroPlan,
} from '../plan-de-trabajo';

/**
 * `[PQ.3.11]` Compras › Proveedores › Acuerdos › **Plan de trabajo** (anexo C §9.4 y §10.23; DC12, DC53, DC54).
 *
 * Diseño, por escrito ANTES de la plantilla (skill `diseno` §0a/§0b; el detalle de los doce pasos vive en §10.23):
 *  1. **Propósito.** «¿Con qué proveedor nos falta el plan del año, y cómo va lo que pactamos en él?». El acto que cierra:
 *     agendar el plan al que le falta (Citas con proveedor, tipo y año puestos) o abrir lo atrasado.
 *  2. **Quién entra.** Los de Acuerdos (DC44): ver o agendar Citas. Agendar el plan, sólo con la llave de agendar.
 *  3. **Estado real** (prod, 2026-11-30): 0 reuniones y 0 acuerdos guardados; el primer uso será agendar planes. Por eso
 *     arriba va cuántos faltan del 80 % de la compra.
 *  4. **Nivel 0.** La respuesta, cinco cifras que filtran (sin plan, sin minuta, con vencidos, agendados, hechos), el año y
 *     la lista: lo que falta primero (por peso), luego lo atrasado; proveedor, peso, plan del año y avance.
 *  5. **Qué no ve.** Los acuerdos de revisiones y citas (DC54: siguen en «Acuerdos», a un clic); el avance de sell-out de
 *     cada MKTN001, declarado (`[PQ.3.10.2]`: la nota dice cuántos de Mercadotecnia ya tienen su MKTN001); la minuta de
 *     cada reunión (en Citas).
 *  6. **Desglose.** Fila → el plan en side-peek: sus reuniones (a Citas), el avance por área y cada acuerdo con
 *     responsable y fecha; «Ver sus acuerdos» lleva a la lista con el buscador puesto.
 *  7. **Accesibilidad.** Buscador común (`[BU]`), todo con teclado, la situación y el avance en palabras.
 *  8. **Ligas.** De Citas (la reunión de plan) a Citas (agendarla) y a Acuerdos (sus compromisos).
 *  9. **¿Le toca?** Sí (DC32): el plan vive en Acuerdos; capturar o cerrar un acuerdo sigue en la lista y en la reunión.
 * 10. **Maqueta.** La de Revisión. 11. **Aceptación.** 44 px al dedo; nada se sale a 390 px; ningún cero mientras carga.
 * 12. **Lo que no resuelve.** El avance de sell-out de cada MKTN001 (es de Mercadotecnia, `[MKT.33]`; la liga es
 *     `[PQ.3.10.2]`, en el detalle del acuerdo) y los avisos (PQ.3.12).
 *
 * Jerarquía (§Q.5): primario = la respuesta y el proveedor; secundario = la situación del plan y el avance; terciario =
 * peso, clave y día de la reunión.
 */
@Component({
  selector: 'app-plan-de-trabajo',
  standalone: true,
  imports: [
    FormsModule, RouterLink, ButtonModule, TableModule, TagModule, InputTextModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SegmentedComponent, SidePeekComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pt-plan">
      <!-- La respuesta y las cifras SÓLO con el plan leído: cargando o con error no se dibuja un cero. -->
      @if (datos(); as d) {
        @if (!error()) {
          <p class="pt-respuesta" role="status">{{ respuesta() }}</p>
          <app-metric-strip [items]="kpis()" density="compact" ariaLabel="Planes de trabajo" (drill)="filtrar($event)" />
          @if (!d.peso.measured) { <p class="pt-error" role="alert">{{ d.peso.note }}</p> }
        }
      }

      <div class="pt-barra">
        <app-segmented [options]="opcionesAnio()" [value]="anioTexto()" (valueChange)="cambiarAnio($event)" ariaLabel="Año del plan" />
        <!-- La edad del plan leído (la de la cabecera mide la lista de acuerdos, otra lectura). -->
        <app-freshness-pill measures="fetch" [since]="cargadoEn()" />
        <input pInputText type="search" class="pt-buscar" [ngModel]="q()" (ngModelChange)="q.set($event)"
               placeholder="Buscar proveedor o clave" aria-label="Buscar proveedor o clave" autocomplete="off" />
        @if (filtro(); as fl) {
          <button pButton type="button" class="p-button-sm p-button-text" (click)="filtro.set(null)" [attr.aria-label]="'Quitar el filtro ' + etiquetaFiltro(fl)">
            <span class="p-button-label">Sólo {{ etiquetaFiltro(fl).toLowerCase() }} ✕</span>
          </button>
        }
      </div>

      <app-load-state class="dt-scope" [loading]="cargando()" [error]="error()" [isEmpty]="vacio()" [skeletonRows]="6"
                      emptyIcon="pi-calendar" [emptyTitle]="'Ningún plan de trabajo ' + anioTexto()"
                      emptyHint="Aquí aparecen los proveedores del 80 % de la compra y los que tienen su reunión de plan de trabajo del año en Citas."
                      (retry)="cargar()">
        <p-table [value]="filtrados()" dataKey="supplier_code" class="pt-table dt-stack surf-table surf-table--plain surf-table--sticky" size="small"
                 [rowHover]="true" [tableStyle]="{ 'min-width': '44rem' }">
          <ng-template #header>
            <tr>
              <th>Proveedor</th>
              <th class="pt-num">Peso en la compra</th>
              <th>Plan {{ anioTexto() }}</th>
              <th>Avance de sus acuerdos</th>
              <th><span class="pt-sr">Acciones</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-p>
            <tr>
              <td role="cell" data-label="Proveedor">
                <div class="pt-celda">
                  <button type="button" class="pt-link" (click)="abrir(p)" [attr.aria-label]="'Ver el plan de ' + proveedor(p)">{{ proveedor(p) }}</button>
                  <span class="pt-sub">{{ p.supplier_code }}</span>
                </div>
              </td>
              <td role="cell" data-label="Peso en la compra" class="pt-num">
                <div class="pt-celda pt-celda-num">
                  <span>{{ peso(p).pct }}</span>
                  @if (peso(p).sub; as s) { <span class="pt-sub">{{ s }}</span> }
                </div>
              </td>
              <td role="cell" [attr.data-label]="'Plan ' + anioTexto()">
                <div class="pt-celda">
                  <p-tag [value]="etiqueta(p.situacion)" [severity]="sev(p.situacion)" />
                  @if (aparte(p); as a) { <span class="pt-sub">{{ a }}</span> }
                </div>
              </td>
              <td role="cell" data-label="Avance de sus acuerdos">
                <div class="pt-celda">
                  <span>{{ avance(p.avance) }}</span>
                  @if (avanceSub(p.avance); as s) { <span class="pt-sub" [class.pt-mal]="p.avance.vencidos > 0">{{ s }}</span> }
                </div>
              </td>
              <td role="cell" data-label="Acciones">
                <div class="pt-acc">
                  @if (puedeAgendar() && p.situacion === 'sin_plan' && agendable()) {
                    <a pButton class="p-button-sm p-button-text" [routerLink]="['/compras/citas']" [queryParams]="agendar(p)"
                       [attr.aria-label]="'Agendar el plan de trabajo de ' + proveedor(p)"><span class="p-button-label">Agendar plan de trabajo</span></a>
                  }
                </div>
              </td>
            </tr>
          </ng-template>
          <ng-template #emptymessage>
            <tr><td colspan="5" class="pt-nota">Ningún proveedor con esos filtros.</td></tr>
          </ng-template>
        </p-table>
        @if (datos(); as d) { <p class="pt-nota pt-pie">{{ d.mercadotecnia.note }}</p> }
      </app-load-state>

      <!-- ===== El plan de un proveedor ===== -->
      <app-side-peek [open]="!!sel()" (openChange)="!$event && sel.set(null)" [width]="540"
                     [title]="sel() ? proveedor(sel()!) : 'Plan de trabajo'"
                     [subtitle]="sel() ? sel()!.supplier_code + ' · plan ' + anioTexto() : null">
        @if (sel(); as p) {
          <div class="pt-peek">
            <section>
              <div class="pt-peek-estado">
                <p-tag [value]="etiqueta(p.situacion)" [severity]="sev(p.situacion)" />
                @if (aparte(p); as a) { <span class="pt-sub">{{ a }}</span> }
              </div>
              <div class="pt-acc">
                @if (puedeAgendar() && p.situacion === 'sin_plan' && agendable()) {
                  <a pButton class="p-button-sm" [routerLink]="['/compras/citas']" [queryParams]="agendar(p)"><span class="p-button-label">Agendar plan de trabajo</span></a>
                }
                @if (p.acuerdos.length) {
                  <button pButton type="button" class="p-button-sm p-button-outlined" (click)="verAcuerdos.emit(p.supplier_code)">
                    <span class="p-button-label">Ver sus acuerdos en la lista</span>
                  </button>
                }
              </div>
            </section>

            <section>
              <h3>Reuniones del plan {{ anioTexto() }}</h3>
              @if (p.reuniones.length) {
                <ul class="pt-lista">
                  @for (r of p.reuniones; track r.id) {
                    <li>
                      <a class="pt-ir" [routerLink]="['/compras/citas']" [queryParams]="{ reunion: r.id }">{{ diaCorto(fechaMx(r.starts_at)) }}</a>
                      <span class="pt-sub pt-inline"> — {{ situacionCita(r.situacion) }}</span>
                    </li>
                  }
                </ul>
              } @else { <p class="pt-sub">Todavía no tiene reunión de plan de trabajo {{ anioTexto() }} en Citas.</p> }
            </section>

            <section>
              <h3>Avance por área</h3>
              @if (p.por_area.length) {
                <table class="pt-areas" aria-label="Avance de los acuerdos del plan por área">
                  <thead><tr><th>Área</th><th class="pt-num">Cumplidos</th><th class="pt-num">Abiertos</th><th class="pt-num">Vencidos</th><th class="pt-num">Cancelados</th></tr></thead>
                  <tbody>
                    @for (a of p.por_area; track a.area) {
                      <tr><td>{{ area(a.area) }}</td><td class="pt-num">{{ a.cumplidos }}</td><td class="pt-num">{{ a.abiertos }}</td>
                        <td class="pt-num" [class.pt-mal]="a.vencidos > 0">{{ a.vencidos }}</td><td class="pt-num">{{ a.cancelados }}</td></tr>
                    }
                  </tbody>
                </table>
                <p class="pt-sub">Sólo cuentan los acuerdos de sus reuniones de plan de trabajo {{ anioTexto() }}; los de revisiones y citas están en Acuerdos.</p>
              } @else { <p class="pt-sub">Sin acuerdos en sus reuniones de plan {{ anioTexto() }}.</p> }
            </section>

            @if (p.acuerdos.length) {
              <section>
                <h3>Acuerdos del plan</h3>
                <ul class="pt-lista pt-acuerdos">
                  @for (a of p.acuerdos; track a.id) {
                    <!-- Lo acordado primero (primario); su estado, área, responsable y fecha debajo (la prueba visual lo vio al revés). -->
                    <li>
                      <p class="pt-acuerdo-desc">{{ a.description }}</p>
                      <div class="pt-acuerdo-cab">
                        <p-tag [value]="etiquetaAcuerdo(a.situacion)" [severity]="sevAcuerdo(a.situacion)" />
                        <span class="pt-sub pt-inline">{{ area(a.area) }} · {{ responsable(a).quien }} · {{ plazo(a) }}</span>
                      </div>
                    </li>
                  }
                </ul>
              </section>
            }

            <section>
              <h3>Mercadotecnia</h3>
              <p class="pt-declarado">{{ datos()?.mercadotecnia?.note }}</p>
            </section>
          </div>
        }
      </app-side-peek>
    </div>
  `,
  styleUrls: ['./plan-de-trabajo.component.css'],
})
export class PlanDeTrabajoComponent implements OnInit {
  /** El año que pidió el enlace (`?anio=`); sin él, el que conteste la API (el en curso). */
  readonly anioInicial = input<number | null>(null);
  /** «Ver sus acuerdos en la lista»: la página cambia a la lista con el buscador puesto. */
  readonly verAcuerdos = output<string>();

  private readonly api = inject(AcuerdosProveedoresService);
  private readonly perms = inject(PermissionsService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly puedeAgendar = this.perms.has$(Permission.COMPRAS_CITAS_AGENDAR);

  readonly datos = signal<PlanesDeTrabajo | null>(null);
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly anio = signal<number | null>(null);
  readonly filtro = signal<FiltroPlan | null>(null);
  readonly q = signal('');
  readonly sel = signal<PlanDeTrabajo | null>(null);

  readonly anioTexto = computed(() => String(this.anio() ?? this.datos()?.anio ?? ''));
  readonly filtrados = computed(() => {
    const d = this.datos();
    return d ? filtrarPlanes(d, { filtro: this.filtro(), q: this.q() }) : [];
  });
  readonly vacio = computed(() => !!this.datos() && !this.datos()!.planes.length);
  readonly respuesta = computed(() => {
    const d = this.datos();
    return d ? respuestaPlan(d) : '';
  });
  /** Citas sólo deja agendar el plan del año en curso o del siguiente. */
  readonly agendable = computed(() => {
    const d = this.datos();
    return !!d && aniosDeCitas(d.hoy).includes(d.anio);
  });
  readonly opcionesAnio = computed<SegOption[]>(() => (this.datos()?.anios ?? (this.anio() ? [this.anio()!] : [])).map((y) => ({ label: String(y), value: String(y) })));
  readonly kpis = computed<MetricStripItem[]>(() => {
    const d = this.datos();
    if (!d) return [];
    const c = d.conteos;
    const n = (f: FiltroPlan) => filtrarPlanes(d, { filtro: f, q: '' }).length;
    return [
      { label: 'Sin plan', value: c.faltan, format: 'number', tone: c.faltan ? 'warn' : 'muted', drill: 'faltan', drillLabel: 'Ver a quién le falta el plan' },
      { label: 'Pasó sin minuta', value: n('sin_minuta'), format: 'number', tone: n('sin_minuta') ? 'warn' : 'muted', drill: 'sin_minuta', drillLabel: 'Ver los planes que pasaron sin minuta' },
      { label: 'Con acuerdos vencidos', value: c.con_vencidos, format: 'number', tone: c.con_vencidos ? 'warn' : 'muted', drill: 'con_vencidos', drillLabel: 'Ver los planes con acuerdos vencidos' },
      { label: 'Agendados', value: n('agendado'), format: 'number', tone: 'default', drill: 'agendado', drillLabel: 'Ver los planes agendados' },
      { label: 'Hechos', value: n('hecho'), format: 'number', tone: 'muted', drill: 'hecho', drillLabel: 'Ver los planes hechos' },
    ];
  });

  // ── Lo que la plantilla pone en palabras ─────────────────────────────────────────────────────
  readonly proveedor = proveedorEnPalabras;
  readonly peso = pesoPlan;
  readonly aparte = situacionPlanAparte;
  readonly avance = avanceEnPalabras;
  readonly avanceSub = avanceAparte;
  readonly diaCorto = diaCorto;
  readonly fechaMx = fechaMx;
  readonly responsable = responsableEnPalabras;
  etiqueta = etiquetaPlan;
  sev = (s: SituacionPlan) => SEVERIDAD_PLAN[s];
  etiquetaFiltro = (f: FiltroPlan) => ETIQUETA_FILTRO_PLAN[f];
  area = (a: AreaAcuerdo) => ETIQUETA_AREA_ACUERDO[a];
  etiquetaAcuerdo = (s: SituacionAcuerdo) => ETIQUETA_SITUACION_ACUERDO[s];
  sevAcuerdo = (s: SituacionAcuerdo) => SEVERIDAD_ACUERDO[s];
  situacionCita = (s: keyof typeof ETIQUETA_SITUACION_REUNION) => ETIQUETA_SITUACION_REUNION[s].toLowerCase();
  plazo = (a: Parameters<typeof plazoEnPalabras>[0]) => plazoEnPalabras(a, this.datos()?.hoy ?? '');
  agendar = (p: PlanDeTrabajo) => agendarPlan(p, Number(this.anioTexto()));

  ngOnInit(): void {
    this.anio.set(this.anioInicial());
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    const pedido = this.anio();
    this.api.planes(pedido ?? undefined).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        if (this.anio() !== pedido) return; // ya se pidió otro año: esta respuesta es vieja
        this.datos.set(d);
        this.anio.set(d.anio);
        this.cargando.set(false);
        this.cargadoEn.set(new Date());
        const abierto = this.sel()?.supplier_code;
        this.sel.set(abierto ? d.planes.find((p) => p.supplier_code === abierto) ?? null : null);
      },
      error: (e) => {
        if (this.anio() !== pedido) return;
        this.error.set(motivoHttp(e, 'leer el plan de trabajo'));
        this.cargando.set(false);
      },
    });
  }

  cambiarAnio(v: string): void {
    const y = Number(v);
    if (!Number.isInteger(y) || y === this.anio()) return;
    this.anio.set(y);
    this.filtro.set(null);
    this.sel.set(null);
    this.datos.set(null);
    void this.router.navigate([], { queryParams: { modo: 'plan', anio: y }, queryParamsHandling: 'merge', replaceUrl: true });
    this.cargar();
  }

  filtrar(clave: string): void {
    if (clave in ETIQUETA_FILTRO_PLAN) this.filtro.set(clave as FiltroPlan);
  }

  abrir(p: PlanDeTrabajo): void {
    this.sel.set(p);
  }
}
