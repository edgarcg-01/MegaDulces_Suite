import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { InputNumberModule } from 'primeng/inputnumber';
import { CheckboxModule } from 'primeng/checkbox';
import { TextareaModule } from 'primeng/textarea';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { ManualLinkComponent } from '../../../shared/components/manual-link/manual-link.component';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { dia, motivoComisiones, ordenarFilas } from './comisiones-comun';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { RUTA_DIRECTA_TABS } from '../ruta-directa-tabs';
import { tabsDeComisiones } from './comisiones-tabs';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import {
  ComercialService, ObjetivoResultado, ObjetivoCriterio, ObjetivoFila, ObjetivoCriterioFila,
} from '../comercial.service';
import { Permission } from '../../../core/constants/permissions';
import { nombrePropio } from '@megadulces/contracts/personas/nombre-propio';
import { PermissionsService } from '../../../core/services/permissions.service';

/**
 * `[RD.59]` — **El bono por objetivo mensual.** Configurable, y lo que se puede medir se mide.
 *
 * ── Qué reemplaza ────────────────────────────────────────────────────────────────────────
 * La hoja `OBJETIVO MENSUAL RD`: tres criterios por ruta marcados a mano con
 * `IF(celda="CUMPLIDO", 50%, 0%)`, sin fecha, sin responsable y sin con qué se decidió. Quedó
 * parada en 2021 con todas sus celdas en `NO CUMPLIDO`.
 *
 * ── ⛔⛔ La diferencia que importa: el silencio ya no castiga ──────────────────────────────
 * En el Excel una celda vacía vale `0%`. Acá el cumplimiento es **ternario** y lo que nadie
 * resolvió va a su propia columna. Verificado contra prod en septiembre 2026: las rutas **321 y
 * 322**, que no vendieron ese mes, salen **0% alcanzado y 100% sin resolver** — no reprobadas.
 * La **505**, que sí se quedó corta (165 visitas, $94,608), sale con **75% fallado**.
 *
 * ── Dos criterios se miden, uno se marca ─────────────────────────────────────────────────
 *   `visitas`  los tickets de la ruta en el mes. ⚠️ Son visitas **con venta**.
 *   `volumen`  la venta del mes.
 *   `manual`   *desarrollo de marcas* no es derivable (el sell-out con el código de vendedor de
 *              RD devuelve cero filas), así que se marca — con **motivo obligatorio**.
 *
 * ── Y no paga ────────────────────────────────────────────────────────────────────────────
 * La pantalla lo dice en la cara: el objetivo **no entra a la nómina**. Los criterios nacen
 * apagados con importe 0 y el motor quincenal los filtra. Medir antes de pagar.
 */
@Component({
  selector: 'app-comercial-comisiones-objetivo',
  standalone: true,
  imports: [PageTabsComponent, ContextHelpComponent, ManualLinkComponent, SegmentedComponent, FormsModule, LoadStateComponent, FreshnessPillComponent, TableModule, ButtonModule, DialogModule, SelectModule, DatePickerModule, InputNumberModule, CheckboxModule, TextareaModule, ToastModule],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cm-page">
      <p-toast />
      <app-page-tabs [tabs]="tabsRD" />
      <app-page-tabs [tabs]="tabsComisiones" variant="underline" ariaLabel="Secciones de comisiones" />
      <header class="cm-head">
        <div>
          <h1>Bono del mes · {{ nombreMes() }}</h1>
          <p class="cm-sub">Qué criterios cumplió cada ruta en el mes. Todavía no se paga con la comisión.</p>
        </div>
        <div class="cm-head-der">
          <p-datepicker [ngModel]="mesFecha()" (ngModelChange)="elegirMes($event)" view="month" dateFormat="MM yy"
                        [showIcon]="true" [readonlyInput]="true" [maxDate]="hoy" size="small" appendTo="body" ariaLabel="Mes" />
          @if (data(); as d) {
            <app-freshness-pill measures="data" [since]="d.fuente_hasta" label="Venta medida" [staleAfterSec]="172800" />
          }
          <app-manual-link manual="comisiones" titulo="Bono del mes" ancla="paso-19" />
          <app-context-help topic="comisiones-rd" />
        </div>
      </header>

      <app-load-state
        [loading]="cargando()" [error]="errCarga()" (retry)="cargar()" errorTitle="No se pudo leer el bono del mes"
        [isEmpty]="!data()?.config?.criterios?.length" [skeletonRows]="6"
        emptyIcon="pi-flag" emptyTitle="El bono del mes no tiene criterios"
        emptyHint="Sin criterios no hay contra qué medir a las rutas.">

        @if (data(); as d) {
          @if (faltaConfigurar().length) {
            <div class="cm-gate warn" role="note">
              <strong><i class="pi pi-info-circle" aria-hidden="true"></i> {{ etiquetaEstado(d.config.estado) }}</strong>
              <ul>@for (p of faltaConfigurar(); track p) { <li>{{ p }}</li> }</ul>
            </div>
          }

          <section class="cm-sec" aria-labelledby="ob-rutas">
            <div class="cm-sec-cab">
              <h2 class="cm-sec-tit" id="ob-rutas">Ruta por ruta <span class="cm-muted cm-micro">{{ d.filas.length }}</span></h2>
            </div>
            @if (!criteriosActivos().length) {
              <p class="cm-empty">Los criterios están apagados: ninguna ruta se está midiendo. Se encienden abajo, en «Editar».</p>
            } @else {
              @if (!d.cerrado) { <p class="cm-sub">El mes todavía no termina: estas cifras van a subir.</p> }
              <div class="cm-table-wrap dt-scope">
                <p-table [value]="d.filas" dataKey="route_code" size="small" [rowHover]="true"
                         selectionMode="single" [(selection)]="filaSel" [customSort]="true" (sortFunction)="ordenar($event)"
                         class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first dt-stack">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="route_code">Ruta <p-sort-icon field="route_code" /></th>
                      <th scope="col" pSortableColumn="chofer">Chofer <p-sort-icon field="chofer" /></th>
                      @for (c of criteriosActivos(); track c.id) { <th scope="col">{{ c.nombre }} · {{ num(c.peso_pct) }} %</th> }
                      <th scope="col" class="comm-num" pSortableColumn="alcanzado_pct">Cumplido <p-sort-icon field="alcanzado_pct" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="sin_resolver_pct">Falta marcar o medir <p-sort-icon field="sin_resolver_pct" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="fallado_pct">No cumplido <p-sort-icon field="fallado_pct" /></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr [pSelectableRow]="f" [class.cm-fila-baja]="sinActividad(f)">
                      <td role="cell" data-label="Ruta" class="cm-mono">{{ f.route_code }}</td>
                      <td role="cell" data-label="Chofer">{{ nombrePropio(f.chofer) || 'sin chofer' }}
                        @if (sinActividad(f)) { <span class="cm-nota-linea">{{ textoSinVenta(f) }}</span> }
                      </td>
                      @for (c of f.criterios; track c.bonus_id) {
                        <td role="cell" [attr.data-label]="c.nombre">
                          <span [class.cm-neg]="c.cumplido === false">{{ textoCriterio(c) }}</span>
                          @if (c.metrica === 'manual' && puedeGestionar()) {
                            <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="abrirMarca(f, c)"
                                    [attr.aria-label]="(c.cumplido === null ? 'Marcar ' : 'Cambiar ') + c.nombre + ' de la ruta ' + f.route_code">
                              {{ c.cumplido === null ? 'Marcar' : 'Cambiar' }}
                            </button>
                          }
                        </td>
                      }
                      <td role="cell" data-label="Cumplido" class="comm-num is-strong">{{ f.alcanzado_pct }} %</td>
                      <td role="cell" data-label="Falta marcar o medir" class="comm-num">{{ f.sin_resolver_pct }} %</td>
                      <td role="cell" data-label="No cumplido" class="comm-num">{{ f.fallado_pct }} %</td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
            }
          </section>

          <section class="cm-sec" aria-labelledby="ob-crit">
            <h2 class="cm-sec-tit" id="ob-crit">Los criterios</h2>
            <div class="cm-table-wrap dt-scope">
              <p-table [value]="d.config.criterios" dataKey="id" size="small" [rowHover]="true"
                       selectionMode="single" [(selection)]="criterioSel" [customSort]="true" (sortFunction)="ordenar($event)"
                       class="surf-table surf-table--plain dt-stack">
                <ng-template #header>
                  <tr>
                    <th scope="col" pSortableColumn="nombre">Criterio <p-sort-icon field="nombre" /></th>
                    <th scope="col">Cómo se sabe</th>
                    <th scope="col" class="comm-num" pSortableColumn="peso_pct">Peso <p-sort-icon field="peso_pct" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="umbral">Meta <p-sort-icon field="umbral" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="monto">Bono que paga <p-sort-icon field="monto" /></th>
                    <th scope="col">Estado</th>
                    <th scope="col"><span class="sr-only">Acciones</span></th>
                  </tr>
                </ng-template>
                <ng-template #body let-c>
                  <tr [pSelectableRow]="c" [class.cm-fila-baja]="!c.activo">
                    <td role="cell" data-label="Criterio">{{ c.nombre }}</td>
                    <td role="cell" data-label="Cómo se sabe">{{ comoSeResuelve(c.metrica) }}</td>
                    <td role="cell" data-label="Peso" class="comm-num">{{ num(c.peso_pct) }} %</td>
                    <td role="cell" data-label="Meta" class="comm-num">
                      @if (c.metrica === 'manual') { — }
                      @else if (num(c.umbral) === 0) { <strong class="cm-aviso-txt">Falta</strong> }
                      @else { {{ c.comparador === 'gt' ? 'más de' : 'desde' }} {{ c.metrica === 'visitas' ? entero(num(c.umbral)) : dinero(num(c.umbral)) }} }
                    </td>
                    <td role="cell" data-label="Bono que paga" class="comm-num">
                      @if (num(c.monto)) { {{ dinero(num(c.monto)) }} } @else { <strong class="cm-aviso-txt">Falta</strong> }
                    </td>
                    <td role="cell" data-label="Estado">@if (c.activo) { <span class="cm-muted">Encendido</span> } @else { <strong>Apagado</strong> }</td>
                    <td role="cell" data-label="Acciones">
                      @if (puedeGestionar()) {
                        <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="abrirEdicion(c)"
                                [attr.aria-label]="'Editar el criterio ' + c.nombre">Editar</button>
                      }
                    </td>
                  </tr>
                </ng-template>
                <ng-template #footer>
                  <tr class="cm-total">
                    <td colspan="2">Total</td>
                    <td class="comm-num" data-label="Peso">{{ d.config.peso_total }} %</td>
                    <td></td>
                    <td class="comm-num" data-label="Bono que paga">{{ d.config.monto_total ? dinero(d.config.monto_total) : 'Falta' }}</td>
                    <td colspan="2"></td>
                  </tr>
                </ng-template>
              </p-table>
            </div>
          </section>
        }
      </app-load-state>

      <p-dialog [visible]="!!editando()" (visibleChange)="$event ? null : cerrarEdicion()" [modal]="true" [draggable]="false"
                [style]="{ width: '30rem' }" [header]="editando()?.nombre ?? ''">
        @if (editando(); as e) {
          <form class="cm-form" (ngSubmit)="guardar(e)">
            @if (e.metrica !== 'manual') {
              <label class="cm-campo"><span>Meta <span class="cm-muted">en {{ e.metrica === 'visitas' ? 'visitas' : 'pesos de venta con impuestos' }}</span></span>
                <p-inputnumber name="umbral" mode="decimal" locale="es-MX" [min]="0" [maxFractionDigits]="2" size="small"
                               [prefix]="e.metrica === 'visitas' ? '' : '$'" [(ngModel)]="formUmbral" /></label>
              <div class="cm-campo"><span id="ob-comp">Se cumple si</span>
                <p-select name="comparador" [options]="opComp" optionLabel="label" optionValue="value" [(ngModel)]="formComparador"
                          ariaLabelledBy="ob-comp" size="small" appendTo="body" /></div>
            }
            <label class="cm-campo"><span>Peso</span>
              <p-inputnumber name="peso" mode="decimal" suffix=" %" locale="es-MX" [min]="0" [max]="100" [maxFractionDigits]="2" size="small" [(ngModel)]="formPeso" />
              <small class="cm-muted">Entre todos los criterios tienen que sumar 100 %.</small></label>
            <label class="cm-campo"><span>Importe</span>
              <p-inputnumber name="monto" mode="decimal" prefix="$" locale="es-MX" [min]="0" [minFractionDigits]="2" [maxFractionDigits]="2" size="small" [(ngModel)]="formMonto" /></label>
            <div class="cm-campo cm-campo--check">
              <p-checkbox inputId="ob-activo" name="activo" [binary]="true" [(ngModel)]="formActivo" />
              <label for="ob-activo">Encendido</label>
            </div>
            @if (error(); as x) { <p class="cm-err" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ x }}</p> }
            <div class="cm-form-pie">
              <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="cerrarEdicion()">Cancelar</button>
              <button type="submit" pButton size="small" [disabled]="guardando()">{{ guardando() ? 'Guardando…' : 'Guardar criterio' }}</button>
            </div>
          </form>
        }
      </p-dialog>

      <p-dialog [visible]="!!marcando()" (visibleChange)="$event ? null : cerrarMarca()" [modal]="true" [draggable]="false"
                [style]="{ width: '30rem' }" [header]="marcando() ? (marcando()!.criterio.nombre + ' · ruta ' + marcando()!.fila.route_code) : ''">
        @if (marcando(); as m) {
          <form class="cm-form" (ngSubmit)="guardarMarca(m)">
            <div class="cm-campo"><span>¿Se cumplió?</span>
              <app-segmented [options]="opCumplio" [value]="formCumplido === null ? '' : formCumplido ? 'si' : 'no'"
                             (valueChange)="formCumplido = $event === 'si'" ariaLabel="¿Se cumplió?" /></div>
            <label class="cm-campo"><span>Motivo</span>
              <textarea pTextarea name="motivo" rows="2" maxlength="500" [(ngModel)]="formMotivo" placeholder="Con qué se decidió"></textarea></label>
            @if (error(); as x) { <p class="cm-err" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ x }}</p> }
            <div class="cm-form-pie">
              <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="cerrarMarca()">Cancelar</button>
              <button type="submit" pButton size="small" [disabled]="guardando() || formCumplido === null || !formMotivo.trim()">{{ guardando() ? 'Guardando…' : 'Guardar marca' }}</button>
            </div>
          </form>
        }
      </p-dialog>
    </div>
  `,
  styleUrl: './comisiones.css',
})
export class ComercialComisionesObjetivoComponent {
  /** La tira del sub-módulo: sin ella la pantalla es un callejón sin salida. */
  readonly tabsRD = RUTA_DIRECTA_TABS;
  readonly tabsComisiones = tabsDeComisiones('/comercial/comisiones/objetivo');
  readonly nombrePropio = nombrePropio;
  private readonly svc = inject(ComercialService);
  private readonly perms = inject(PermissionsService);

  private readonly toast = inject(MessageService);

  readonly ordenar = ordenarFilas;
  readonly opComp = [{ label: 'Alcanza o pasa la meta', value: 'gte' }, { label: 'Pasa de la meta', value: 'gt' }];
  readonly opCumplio: SegOption[] = [{ label: 'Sí', value: 'si' }, { label: 'No', value: 'no' }];
  readonly errCarga = signal<string | null>(null);
  criterioSel: ObjetivoCriterio | null = null;

  readonly cargando = signal(true);
  readonly data = signal<ObjetivoResultado | null>(null);
  /** `[RD.UI.2]` D.7 -- PrimeNG como dispositivo de entrada del teclado, no dueno del estado. */
  filaSel: ObjetivoFila | null = null;
  readonly error = signal<string | null>(null);
  readonly guardando = signal(false);
  readonly editando = signal<ObjetivoCriterio | null>(null);
  readonly marcando = signal<{ fila: ObjetivoFila; criterio: ObjetivoCriterioFila } | null>(null);

  readonly anio = signal(new Date().getFullYear());
  readonly mes = signal(new Date().getMonth() + 1);
  readonly hoy = new Date();
  /** `computed`: un `Date` nuevo en cada revisión haría escribir sin fin al calendario. */
  readonly mesFecha = computed(() => new Date(this.anio(), this.mes() - 1, 1));
  readonly nombreMes = computed(() => this.mesFecha().toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }));

  formUmbral = 0; formMonto = 0; formPeso = 0; formComparador = 'gte'; formActivo = false;
  formCumplido: boolean | null = null; formMotivo = '';

  /**
   * ⭐ `has()` alcanza: desde ADR-054 el gate es por CLAVE EXACTA y los roles de plataforma
   * pasan solos dentro del propio servicio. No hace falta el `manage:all` de CASL, que se retiró.
   */
  readonly puedeGestionar = computed(() => this.perms.has(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR));

  readonly criteriosActivos = computed(() =>
    (this.data()?.config.criterios ?? []).filter((c) => c.activo));

  /** Lo que falta para que el bono corra, en palabras de quien lo configura. Sale de los criterios, no del texto del servidor. */
  readonly faltaConfigurar = computed<string[]>(() => {
    const c = this.data()?.config;
    if (!c) return [];
    const out: string[] = [];
    if (Math.abs(c.peso_total - 100) > 0.0001) out.push(`Los pesos suman ${c.peso_total} % y tienen que sumar 100 %.`);
    const apagados = c.criterios.filter((x) => !x.activo).map((x) => x.nombre);
    if (apagados.length && apagados.length < c.criterios.length) {
      out.push(`Apagado: ${apagados.join(', ')}. Una ruta puede llegar a ${c.peso_activo} %, no a 100 %.`);
    }
    if (!c.monto_total) out.push('Falta el importe: hoy vale $0.');
    const sinMeta = c.criterios.filter((x) => x.metrica !== 'manual' && this.num(x.umbral) === 0).map((x) => x.nombre);
    if (sinMeta.length) out.push(`Falta la meta de ${sinMeta.join(' y ')}: mientras tanto no se ${sinMeta.length === 1 ? 'puede' : 'pueden'} medir.`);
    return out;
  });

  constructor() { this.cargar(); }

  elegirMes(v: Date | null): void {
    if (!(v instanceof Date)) return;
    this.anio.set(v.getFullYear());
    this.mes.set(v.getMonth() + 1);
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.errCarga.set(null);
    this.svc.objetivoResultado(this.anio(), this.mes()).subscribe({
      next: (d) => { this.data.set(d); this.cargando.set(false); },
      // Error no es vacío: «no tiene criterios» es una afirmación sobre el bono, no sobre la red.
      error: (e) => { this.data.set(null); this.errCarga.set(motivoComisiones(e, 'leer el bono del mes')); this.cargando.set(false); },
    });
  }

  cerrarEdicion(): void { if (!this.guardando()) this.editando.set(null); }
  cerrarMarca(): void { if (!this.guardando()) this.marcando.set(null); }

  abrirEdicion(c: ObjetivoCriterio): void {
    this.error.set(null);
    this.marcando.set(null);
    this.formUmbral = this.num(c.umbral);
    this.formMonto = this.num(c.monto);
    this.formPeso = this.num(c.peso_pct);
    this.formComparador = c.comparador;
    this.formActivo = c.activo;
    this.editando.set(c);
  }

  guardar(c: ObjetivoCriterio): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.error.set(null);
    const cambios: Record<string, unknown> = {
      peso_pct: this.formPeso, monto: this.formMonto, activo: this.formActivo,
    };
    if (c.metrica !== 'manual') {
      cambios['umbral'] = this.formUmbral;
      cambios['comparador'] = this.formComparador;
    }
    this.svc.objetivoEditarCriterio(c.id, cambios).subscribe({
      next: () => {
        this.guardando.set(false); this.editando.set(null); this.cargar();
        this.toast.add({ severity: 'success', summary: 'Criterio guardado', detail: c.nombre });
      },
      // El servidor rechaza los pesos que no cierran: se muestra su razón, no una genérica.
      error: (e) => {
        this.guardando.set(false);
        this.error.set(motivoComisiones(e, 'guardar el criterio'));
      },
    });
  }

  abrirMarca(fila: ObjetivoFila, criterio: ObjetivoCriterioFila): void {
    this.error.set(null);
    this.editando.set(null);
    this.formCumplido = criterio.cumplido;
    this.formMotivo = criterio.marca_motivo ?? '';
    this.marcando.set({ fila, criterio });
  }

  guardarMarca(m: { fila: ObjetivoFila; criterio: ObjetivoCriterioFila }): void {
    if (this.guardando() || this.formCumplido === null || !this.formMotivo.trim()) return;
    this.guardando.set(true);
    this.error.set(null);
    this.svc.objetivoMarcar({
      bonus_id: m.criterio.bonus_id, route_code: m.fila.route_code,
      anio: this.anio(), mes: this.mes(),
      cumplido: this.formCumplido, motivo: this.formMotivo.trim(),
    }).subscribe({
      next: () => {
        this.guardando.set(false); this.marcando.set(null); this.cargar();
        this.toast.add({ severity: 'success', summary: 'Marca guardada', detail: `${m.criterio.nombre}, ruta ${m.fila.route_code}` });
      },
      error: (e) => {
        this.guardando.set(false);
        this.error.set(motivoComisiones(e, 'guardar la marca'));
      },
    });
  }

  comoSeResuelve(metrica: string): string {
    const m: Record<string, string> = {
      visitas: 'Se cuenta: visitas con venta',
      volumen: 'Se mide: venta del mes, sin impuestos',
      manual: 'Lo marca una persona',
      venta: 'Se mide: venta',
      markup_pct: 'Se mide: markup sobre costo',
    };
    return m[metrica] ?? metrica;
  }

  textoCriterio(c: ObjetivoCriterioFila): string {
    if (c.cumplido === null) return c.metrica === 'manual' ? 'Sin marcar' : (/umbral/i.test(c.motivo ?? '') ? 'Falta la meta' : (c.motivo ?? 'Sin dato'));
    const v = c.valor !== null ? ` (${this.entero(c.valor)})` : '';
    return (c.cumplido ? 'Cumplió' : 'No cumplió') + v;
  }

  /**
   * Una ruta que comisiona pero no registra actividad hace más de dos meses está de baja de
   * hecho, aunque la configuración siga encendida. Sin esta marca sale idéntica a una ruta
   * activa que no alcanzó nada, y son dos cosas distintas: una se corrige en la configuración
   * de rutas, la otra es desempeño.
   */
  sinActividad(f: ObjetivoFila): boolean {
    return f.dias_sin_actividad === null || f.dias_sin_actividad > 60;
  }

  textoSinVenta(f: ObjetivoFila): string {
    return f.ultima_actividad ? `Sin venta desde el ${dia(f.ultima_actividad)}` : 'Sin ventas';
  }

  etiquetaEstado(e: string): string {
    const m: Record<string, string> = {
      sin_configurar: 'El bono no tiene criterios',
      apagado: 'El bono está apagado',
      encendido_incompleto: 'Al bono le falta configuración',
      encendido: 'El bono está encendido',
    };
    return m[e] ?? e;
  }

  num(v: string | number | null): number {
    return v === null || v === undefined || v === '' ? 0 : Number(v);
  }

  dinero(v: number): string {
    return v.toLocaleString('es-MX', {
      style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
  }

  entero(v: number): string {
    return v.toLocaleString('es-MX', { maximumFractionDigits: 0 });
  }
}
