import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { DatePickerModule } from 'primeng/datepicker';
import { parseLocalDate } from '../../../core/utils/mx-date';
import type { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { MessageService, ConfirmationService } from 'primeng/api';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { ManualLinkComponent } from '../../../shared/components/manual-link/manual-link.component';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { RUTA_DIRECTA_TABS } from '../ruta-directa-tabs';
import { COMISIONES_REGLAS, tabsDeComisiones } from './comisiones-tabs';
import { aIso, dia, money, motivoComisiones, ordenarFilas, pct, pctSupervisorVigente, sumaEnCentavos } from './comisiones-comun';
import { ComercialService, EscalaRD, EscalasRD, TierRD, SimulacionEscalaRD, FamiliaTabulador } from '../comercial.service';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';

/**
 * `[RD.103.5]` La propuesta vecinal: la regla con la que Comercial YA paga, leída con fórmulas del
 * libro «COMISIONES RV MORELIA 2026» (`FASE_RD_COMISIONES_MOTOR.md` §RD.103.0). Es una PROPUESTA
 * (D-V1): se muestra aparte con su fuente y sólo entra al borrador si la persona la usa como base.
 * ⚠️ Arriba de 25 % de markup el libro da FALSO (cero); el último escalón abierto en 4 % es lectura
 * nuestra y está preguntado como `rd.vecinal.markup_25`.
 */
const PROPUESTA_VECINAL = {
  fuente: 'Libro de Comercial «COMISIONES RV MORELIA 2026», hoja COMISIONES VECINAL',
  leido: '2026-11-04',
  tiers: [
    { min_amount: -100, max_amount: 12.01, pct: 2.73 },
    { min_amount: 12.01, max_amount: 13.01, pct: 2.95 },
    { min_amount: 13.01, max_amount: 15.01, pct: 3.13 },
    { min_amount: 15.01, max_amount: 18.01, pct: 3.41 },
    { min_amount: 18.01, max_amount: null, pct: 4 },
  ] as TierRD[],
  share_supervisor_pct: 20,
  piso_chofer_venta: 129999.99,
};

/**
 * `[RD.C3.1]` El tabulador de la comisión, por familia, con simulación obligatoria antes de estrenar.
 * Salió de `comercial-comisiones.component.ts`, donde era una vista del conmutador: cuelga de su
 * propia vigencia, no de la quincena.
 */
@Component({
  selector: 'app-comisiones-tabulador',
  standalone: true,
  imports: [ButtonModule, PageTabsComponent, ContextHelpComponent, ManualLinkComponent, SegmentedComponent, FormsModule, TableModule, DatePickerModule, LoadStateComponent, ToastModule, ConfirmDialogModule, InputNumberModule],
  providers: [MessageService, ConfirmationService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:beforeunload)': 'alCerrar($event)' },
  styleUrl: './comisiones.css',
  template: `
    <div class="cm-page">
      <p-toast />
      <p-confirmdialog />
      <app-page-tabs [tabs]="tabsRD" />
      <app-page-tabs [tabs]="tabsComisiones" variant="underline" ariaLabel="Secciones de comisiones" />
      <app-page-tabs class="cm-reglas" [tabs]="tabsReglas" ariaLabel="Reglas de comisiones" />
      <header class="cm-head">
        <div>
          <h1>Tabulador de comisión</h1>
          <p class="cm-sub">Qué porcentaje de comisión le toca a cada ruta.</p>
        </div>
        <div class="cm-head-der"><app-manual-link manual="comisiones" titulo="Tabulador de comisión" ancla="paso-17" /><app-context-help topic="comisiones-rd" /></div>
      </header>

        <!-- [RD.86] La regla de esta pantalla: no se puede estrenar sin simular antes. El tabulador es un
             acantilado y mover un escalón no cambia un porcentaje: apaga depósitos enteros. -->
        <!-- [RD.103.5] Un tabulador por familia: cada una con sus versiones y su vigente. Antes el
             editor tomaba «la vigente» de todas, y con la vecinal en la tabla habria editado la
             de Ruta Directa partiendo de escalones de markup. -->
        <app-segmented [options]="familiasTab" [value]="familiaTab()" (valueChange)="verFamiliaTab($event)"
                       ariaLabel="De qué familia es el tabulador" />

        @if (vigenteFamilia(); as v) {
          <p class="cm-nota-linea">
            Rige desde el <strong>{{ dia(v.valid_from) }}</strong> · {{ pct(pctSupFamilia()) }} % es del supervisor
            @if (pisoFamilia(); as piso) { · el chofer cobra si vende más de <strong>{{ money(piso) }}</strong>, con impuestos }
          </p>
          <p class="cm-nota-linea cm-muted">
            @if (esVecinalTab()) { El escalón lo decide el markup (subtotal entre costo, menos 1). Un primer escalón desde -100 % recibe cualquier markup. }
            @else { El escalón lo decide la venta con impuestos. Debajo del primero no se cobra nada. }
          </p>
        } @else if (escalas() && esVecinalTab()) {
          <!-- No es un error: es el estado real. Las vecinales salen «sin tabulador» hasta que se estrene una versión. -->
          <p class="cm-warn">
            <i class="pi pi-info-circle" aria-hidden="true"></i>
            <span><strong>No hay tabulador vecinal.</strong> Las rutas vecinales no cobran hasta que se estrene uno.</span>
          </p>
          @if (puedeGestionar()) {
            <!-- D-V1: la propuesta sólo entra al borrador si la persona la usa como base; estrenarla es otro acto. -->
            <div class="cm-tabul-pie">
              <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="usarPropuestaVecinal()">Llenar con la regla del Excel de Comercial</button>
              <span class="cm-micro cm-muted">Leída el {{ dia(propuestaVecinal.leido) }}. Revisa el último escalón: arriba de 25 % de markup el Excel no paga.</span>
            </div>
          }
        }

        <!-- [RD.C3.1] Pantalla propia: sin el tabulador leído no hay escalones que editar, y eso se
             dice (cargando / no se pudo leer) en vez de pintar una tabla vacía. La tabla de escalones
             es un formulario: cada celda es un campo, y por eso no lleva pSelectableRow. -->
        <app-load-state [loading]="cargandoEscalas()" [error]="escalasErrCarga()" (retry)="cargarEscalas()"
                        errorTitle="No se pudo leer el tabulador" [skeletonRows]="4">
        <div class="cm-table-wrap cm-table-wrap--angosta dt-scope">
          <p-table [value]="borrador()" size="small" class="dt-stack surf-table surf-table--plain">
            <ng-template #header>
              <tr>
                <!-- [AUD-CM.13] El escalón incluye su «desde» y excluye su «hasta»: sin decirlo, 194,999.99
                     parecía estar en dos escalones. -->
                <th scope="col" class="comm-num">{{ esVecinalTab() ? 'Desde este markup' : 'Desde esta venta' }}</th>
                <th scope="col" class="comm-num">Hasta, sin incluir</th>
                <th scope="col" class="comm-num">Porcentaje que paga</th>
                <th scope="col"><span class="sr-only">Acciones</span></th>
              </tr>
            </ng-template>
            <ng-template #body let-t let-i="rowIndex">
              <tr>
                <td role="cell" class="comm-num" [attr.data-label]="esVecinalTab() ? 'Desde este markup' : 'Desde esta venta'">
                  <p-inputnumber [readonly]="!puedeGestionar()" mode="decimal" locale="es-MX" size="small" [inputStyle]="anchoMonto"
                                 [prefix]="esVecinalTab() ? '' : '$'" [suffix]="esVecinalTab() ? ' %' : ''"
                                 [minFractionDigits]="2" [maxFractionDigits]="2"
                                 [ngModel]="t.min_amount" [ngModelOptions]="{ standalone: true }"
                                 (ngModelChange)="setTier(i, 'min_amount', $event)"
                                 [ariaLabel]="'Escalón ' + (i + 1) + ', desde'" />
                </td>
                <td role="cell" class="comm-num" data-label="Hasta, sin incluir">
                  <p-inputnumber [readonly]="!puedeGestionar()" mode="decimal" locale="es-MX" size="small" [inputStyle]="anchoMonto"
                                 [prefix]="esVecinalTab() ? '' : '$'" [suffix]="esVecinalTab() ? ' %' : ''"
                                 [minFractionDigits]="2" [maxFractionDigits]="2"
                                 [ngModel]="t.max_amount" [ngModelOptions]="{ standalone: true }"
                                 (ngModelChange)="setTier(i, 'max_amount', $event)"
                                 [placeholder]="i === borrador().length - 1 ? 'sin tope' : ''"
                                 [ariaLabel]="'Escalón ' + (i + 1) + ', hasta'" />
                </td>
                <td role="cell" class="comm-num" data-label="Porcentaje que paga">
                  <p-inputnumber [readonly]="!puedeGestionar()" mode="decimal" suffix=" %" locale="es-MX" size="small" [inputStyle]="anchoPct"
                                 [minFractionDigits]="0" [maxFractionDigits]="4"
                                 [ngModel]="t.pct" [ngModelOptions]="{ standalone: true }"
                                 (ngModelChange)="setTier(i, 'pct', $event)"
                                 [ariaLabel]="'Escalón ' + (i + 1) + ', porcentaje sobre el subtotal'" />
                </td>
                <td role="cell">
                  @if (puedeGestionar()) {
                    <button type="button" pButton severity="secondary" [text]="true" size="small"
                            [attr.aria-label]="'Quitar el escalón ' + (i + 1)" (click)="quitarTier(i)">Quitar</button>
                  }
                </td>
              </tr>
            </ng-template>
          </p-table>
        </div>

        <!-- [RD.C3.1] El hueco y los botones van DENTRO del estado de carga: con el borrador todavía
             vacío, «sin escalones paga $0» se pintaba en rojo mientras leía, y «Escalón» dejaba
             agregar uno que restaurarTabulador() borraba al llegar los datos. -->
        @if (huecoTabulador(); as h) {
          <p class="cm-err" role="alert">
            <i class="pi pi-times-circle" aria-hidden="true"></i> {{ h }}
          </p>
        }

        @if (puedeGestionar()) {
          <div class="cm-tabul-pie">
            <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="agregarTier()">
              <i class="pi pi-plus" aria-hidden="true"></i> Agregar escalón
            </button>
            <button type="button" pButton severity="secondary" [text]="true" size="small" [disabled]="tabuladorSinCambios()" (click)="restaurarTabulador()">
              Descartar cambios
            </button>
            @if (!esVecinalTab()) {
              <button type="button" pButton size="small" [severity]="simulacion() ? 'secondary' : null" [text]="!!simulacion()"
                      [disabled]="tabuladorSinCambios() || !!huecoTabulador() || simulando()"
                      (click)="simularTabulador()">
                {{ simulando() ? 'Simulando…' : 'Ver qué pasaría' }}
              </button>
            }
          </div>
        }
        </app-load-state>

        @if (esVecinalTab()) {
          <!-- [RD.103.5] Sin simulación, y se dice por qué: la simulación recalcula la última catorcena
               PAGADA, y ninguna vecinal se ha pagado en la Suite. Simular contra nada sería dibujar un cero. -->
          @if (puedeGestionar() && !tabuladorSinCambios()) {
            <p class="cm-nota-linea cm-muted">No se puede simular: la Suite no ha pagado ninguna catorcena vecinal con qué comparar.</p>
            <div class="cm-tabul-pie">
              <label class="cm-campo" for="tb-desde-v">
                <span>Rige desde</span>
                <p-datepicker inputId="tb-desde-v" [ngModel]="desdeFecha()" [ngModelOptions]="{ standalone: true }"
                              (ngModelChange)="desdeTabulador.set(aIso($event))" [minDate]="minFecha()"
                              dateFormat="dd/mm/yy" [showIcon]="true" size="small" appendTo="body" />
              </label>
              <label class="cm-campo">
                <span>Parte del supervisor</span>
                <p-inputnumber size="small" [inputStyle]="anchoPct" mode="decimal" suffix=" %" locale="es-MX"
                               [min]="0" [max]="100" [maxFractionDigits]="2"
                               [ngModel]="pctSupBorrador() ?? pctSupFamilia()"
                               [ngModelOptions]="{ standalone: true }"
                               (ngModelChange)="pctSupBorrador.set($event)" />
              </label>
              <label class="cm-campo">
                <span>El chofer cobra si vende más de, con impuestos</span>
                <p-inputnumber size="small" [inputStyle]="anchoMonto" mode="decimal" prefix="$" locale="es-MX"
                               [min]="0" [minFractionDigits]="2" [maxFractionDigits]="2"
                               [ngModel]="pisoBorrador() ?? pisoFamilia()"
                               [ngModelOptions]="{ standalone: true }"
                               (ngModelChange)="pisoBorrador.set($event)"
                               placeholder="sin piso" />
              </label>
              <button type="button" pButton size="small"
                      [disabled]="!escalas() || !desdeTabulador() || !!huecoTabulador() || estrenando()"
                      (click)="confirmarEstrenoVecinal()">
                {{ estrenando() ? 'Estrenando…' : 'Estrenar esta versión' }}
              </button>
            </div>
          }
        } @else {
        @if (simulacion(); as s) {
          <section class="cm-sim">
            <p class="cm-eyebrow">
              Con la venta de la catorcena {{ s.base.period_no }} de {{ s.base.anio }}, la última pagada
            </p>
            <p class="cm-sim-grito" [class.cm-neg]="s.delta < 0">
              {{ s.delta >= 0 ? 'Pagaría' : 'Dejaría de pagar' }}
              <strong>{{ money(s.delta < 0 ? -s.delta : s.delta) }}</strong>
              @if (s.caen) {
                · <strong class="cm-neg">{{ s.caen }} {{ s.caen === 1 ? 'ruta deja' : 'rutas dejan' }} de cobrar</strong>
              }
              @if (s.suben) { · {{ s.suben }} {{ s.suben === 1 ? 'ruta empieza' : 'rutas empiezan' }} a cobrar }
            </p>
            <p class="cm-muted cm-micro">
              {{ money(s.total_hoy) }} hoy &rarr; {{ money(s.total_nuevo) }} con el tabulador propuesto, sin mover bonos ni descuentos.
            </p>
            <!-- [RD.C3.1] La simulación es una lista para leer: p-table, con flechas y orden. -->
            <div class="cm-table-wrap dt-scope">
              <p-table [value]="s.filas" dataKey="route_code" size="small" [rowHover]="true"
                       selectionMode="single" [(selection)]="filaSimSel"
                       [customSort]="true" (sortFunction)="ordenar($event)"
                       class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first dt-stack">
                <ng-template #header>
                  <tr>
                    <th scope="col" pSortableColumn="route_code">Ruta <p-sort-icon field="route_code" /></th>
                    <th scope="col" pSortableColumn="beneficiario_nombre">Chofer <p-sort-icon field="beneficiario_nombre" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="venta">Vendió con impuestos <p-sort-icon field="venta" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="pct_hoy">% hoy <p-sort-icon field="pct_hoy" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="pct_nuevo">% nuevo <p-sort-icon field="pct_nuevo" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="comision_hoy">Cobra hoy <p-sort-icon field="comision_hoy" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="comision_nueva">Cobraría <p-sort-icon field="comision_nueva" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="delta">Diferencia <p-sort-icon field="delta" /></th>
                  </tr>
                </ng-template>
                <ng-template #body let-f>
                    <tr [pSelectableRow]="f" [class.cm-fila-grito]="f.cae_del_acantilado">
                      <td role="cell" data-label="Ruta">{{ f.route_code }}</td>
                      <td role="cell" data-label="Chofer" class="cm-name">{{ f.beneficiario_nombre || '—' }}</td>
                      <td role="cell" data-label="Vendió con impuestos" class="comm-num cm-mono">{{ money(f.venta) }}</td>
                      <td role="cell" data-label="% hoy" class="comm-num">{{ f.pct_hoy != null ? pct(f.pct_hoy) + '%' : '—' }}</td>
                      <td role="cell" data-label="% nuevo" class="comm-num" [class.cm-neg]="f.cae_del_acantilado">
                        {{ f.pct_nuevo != null ? pct(f.pct_nuevo) + '%' : 'sin escalón' }}
                      </td>
                      <td role="cell" data-label="Cobra hoy" class="comm-num cm-mono">{{ money(f.comision_hoy) }}</td>
                      <td role="cell" data-label="Cobraría" class="comm-num cm-mono">{{ money(f.comision_nueva) }}</td>
                      <td role="cell" data-label="Diferencia" class="comm-num cm-mono is-strong" [class.cm-neg]="f.delta < 0">
                        {{ f.delta === 0 ? '—' : money(f.delta) }}
                      </td>
                    </tr>
                </ng-template>
                <!-- [RD.C3.1] Contrato de tabla T.2: la suma de lo que se ve, en centavos. -->
                <ng-template #footer>
                  <tr class="cm-total">
                    <td colspan="5">Total de las {{ s.filas.length }} rutas</td>
                    <td class="comm-num cm-mono is-strong" data-label="Cobra hoy">{{ money(sumaSim(s.filas, 'comision_hoy')) }}</td>
                    <td class="comm-num cm-mono is-strong" data-label="Cobraría">{{ money(sumaSim(s.filas, 'comision_nueva')) }}</td>
                    <td class="comm-num cm-mono is-strong" data-label="Diferencia" [class.cm-neg]="sumaSim(s.filas, 'delta') < 0">{{ money(sumaSim(s.filas, 'delta')) }}</td>
                  </tr>
                </ng-template>
              </p-table>
            </div>

            @if (puedeGestionar()) {
              <div class="cm-tabul-pie">
                <label class="cm-campo" for="tb-desde">
                  <span>Rige desde</span>
                  <p-datepicker inputId="tb-desde" [ngModel]="desdeFecha()" [ngModelOptions]="{ standalone: true }"
                                (ngModelChange)="desdeTabulador.set(aIso($event))" [minDate]="minFecha()"
                                dateFormat="dd/mm/yy" [showIcon]="true" size="small" appendTo="body" />
                </label>
                <!-- [RD.100] La parte del supervisor (D3) es de esta versión del tabulador. -->
                <label class="cm-campo">
                  <span>Parte del supervisor</span>
                  <p-inputnumber size="small" [inputStyle]="anchoPct" mode="decimal" suffix=" %" locale="es-MX"
                                 [min]="0" [max]="100" [maxFractionDigits]="2"
                                 [ngModel]="pctSupBorrador() ?? pctSupVigente()"
                                 [ngModelOptions]="{ standalone: true }"
                                 (ngModelChange)="pctSupBorrador.set($event)" />
                </label>
                <button type="button" pButton size="small"
                        [disabled]="!desdeTabulador() || estrenando()"
                        (click)="confirmarEstreno()">
                  {{ estrenando() ? 'Estrenando…' : 'Estrenar esta versión' }}
                </button>
              </div>
            }
          </section>
        } @else if (puedeGestionar() && !tabuladorSinCambios()) {
          <p class="cm-nota-linea cm-muted">Para estrenarlo, primero mira a quién le cambia el pago.</p>
        }
        }

        @if (tabErr(); as e) {
          <p class="cm-err" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
        }
    </div>
  `,
})
export class ComisionesTabuladorComponent implements HasUnsavedChanges {
  private readonly api = inject(ComercialService);
  private readonly perms = inject(PermissionsService);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);

  readonly tabsRD = RUTA_DIRECTA_TABS;
  readonly tabsComisiones = tabsDeComisiones('/comercial/comisiones/tabulador');
  readonly tabsReglas = COMISIONES_REGLAS;
  readonly puedeGestionar = computed(() => this.perms.has(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR));
  readonly money = money;
  readonly dia = dia;
  readonly pct = pct;
  readonly aIso = aIso;
  readonly anchoMonto = { width: '9rem', 'text-align': 'right' };
  readonly anchoPct = { width: '6.5rem', 'text-align': 'right' };

  constructor() { this.cargarEscalas(); }

  // ── [RD.86] El tabulador, con simulación obligatoria ───────────────────────────────────
  //
  // ⛔ Medido el 2026-10-20: `GET/POST /commissions/scales` existen desde `[RD.66]` y **ninguna
  // pantalla los consumía**. El número que decide el porcentaje de cada peso sólo se podía
  // cambiar por curl.
  //
  // ⭐⭐ **La regla de esta pestaña: no se puede estrenar sin simular antes.** No es fricción
  // decorativa — el tabulador es un acantilado (debajo del primer escalón `pickTier()` devuelve
  // `null` y la comisión es $0), así que mover el piso no baja un pago: **lo apaga**. Hoy hay
  // 9 ruta-periodo del contraste del lado malo, por $26,932.74.

  readonly escalas = signal<EscalasRD | null>(null);
  readonly borrador = signal<TierRD[]>([]);
  readonly simulacion = signal<SimulacionEscalaRD | null>(null);
  readonly ordenar = ordenarFilas;
  sumaSim(filas: SimulacionEscalaRD['filas'], campo: 'comision_hoy' | 'comision_nueva' | 'delta'): number {
    return sumaEnCentavos(filas, (f) => f[campo]);
  }
  readonly simulando = signal(false);
  readonly estrenando = signal(false);
  readonly tabErr = signal<string | null>(null);
  readonly desdeTabulador = signal<string | null>(null);
  readonly desdeFecha = computed(() => parseLocalDate(this.desdeTabulador()));
  readonly minFecha = computed(() => parseLocalDate(this.minTabulador() ?? null));
  /** `[RD.100]` La parte del supervisor para la versión nueva; `null` = la de la vigente. */
  readonly pctSupBorrador = signal<number | null>(null);
  /**
   * La parte del supervisor de RUTA DIRECTA: la usan la nómina del supervisor y el estreno RD.
   * ⛔ `[RD.103.5]` Filtra por familia: con la versión vecinal en la lista, «la vigente» a secas
   * podía ser la vecinal.
   */
  readonly pctSupVigente = computed<number | null>(() => {
    const v = (this.escalas()?.escalas ?? []).find((e) => this.famDe(e) === 'ruta_directa' && e.vigente);
    return v ? Number(v.share_supervisor_pct) : null;
  });

  // ── [RD.103.5] Un tabulador por familia ────────────────────────────────────────────────
  readonly familiaTab = signal<FamiliaTabulador>('ruta_directa');
  readonly familiasTab: SegOption[] = [
    { label: 'Ruta Directa', value: 'ruta_directa' },
    { label: 'Vecinal', value: 'vecinal' },
  ];
  readonly esVecinalTab = computed(() => this.familiaTab() === 'vecinal');
  readonly propuestaVecinal = PROPUESTA_VECINAL;
  /** El piso del chofer para la versión nueva; `null` = el de la vigente de la familia. */
  readonly pisoBorrador = signal<number | null>(null);

  /** Sin `familia` (una API anterior) la versión es de Ruta Directa: es lo único que existía. */
  private famDe(e: EscalaRD): FamiliaTabulador { return e.familia ?? 'ruta_directa'; }

  readonly escalasFamilia = computed<EscalaRD[]>(() =>
    (this.escalas()?.escalas ?? []).filter((e) => this.famDe(e) === this.familiaTab()));
  /** La vigente de la familia elegida, o la más nueva de ESA familia; nunca la de otra. */
  readonly vigenteFamilia = computed<EscalaRD | null>(() =>
    this.escalasFamilia().find((e) => e.vigente) ?? this.escalasFamilia()[0] ?? null);
  readonly pctSupFamilia = computed<number | null>(() => {
    const v = this.vigenteFamilia();
    return v ? Number(v.share_supervisor_pct) : null;
  });
  readonly pisoFamilia = computed<number | null>(() => {
    const p = this.vigenteFamilia()?.piso_chofer_venta;
    return p == null ? null : Number(p);
  });

  verFamiliaTab(v: string): void {
    const familia: FamiliaTabulador = v === 'vecinal' ? 'vecinal' : 'ruta_directa';
    if (familia === this.familiaTab()) return;
    const cambiar = () => { this.familiaTab.set(familia); this.desdeTabulador.set(null); this.restaurarTabulador(); };
    if (!this.hasUnsavedChanges()) { cambiar(); return; }
    this.confirm.confirm({
      header: 'Cambios sin guardar',
      message: 'Moviste escalones y no los has estrenado. Si cambias de tabulador se pierden.',
      acceptLabel: 'Descartar y cambiar', rejectLabel: 'Seguir editando',
      accept: cambiar,
    });
  }

  /** Lo consulta el guard de la ruta: salir con escalones movidos y sin estrenar pide confirmación. */
  hasUnsavedChanges(): boolean {
    return !!this.escalas() && this.puedeGestionar() && !this.tabuladorSinCambios();
  }

  alCerrar(e: BeforeUnloadEvent): void { if (this.hasUnsavedChanges()) e.preventDefault(); }

  /** D-V1: la propuesta entra al borrador sólo por este acto; estrenarla es otro. */
  usarPropuestaVecinal(): void {
    this.borrador.set(PROPUESTA_VECINAL.tiers.map((t) => ({ ...t })));
    this.pctSupBorrador.set(PROPUESTA_VECINAL.share_supervisor_pct);
    this.pisoBorrador.set(PROPUESTA_VECINAL.piso_chofer_venta);
    this.tabErr.set(null);
  }

  /** La escala nueva no puede empezar antes de lo ya pagado. El servidor lo exige igual. */
  readonly minTabulador = computed(() => {
    const piso = this.escalas()?.piso_editable;
    if (!piso) return undefined;
    const d = new Date(`${piso.slice(0, 10)}T12:00:00`);
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  });

  /**
   * ⛔ Los escalones tienen que **tocarse exactamente**: una venta que cayera en un hueco no
   * cobraría nada. El servidor lo rechaza, pero decirlo recién al guardar es reportar el error
   * en vez de prevenirlo (poka-yoke, §10). Se valida mientras se escribe.
   */
  readonly huecoTabulador = computed<string | null>(() => {
    const t = this.borrador();
    if (!t.length) return 'Agrega al menos un escalón: sin escalones nadie cobra.';
    for (let i = 0; i < t.length; i++) {
      const min = Number(t[i].min_amount);
      const max = t[i].max_amount === null ? null : Number(t[i].max_amount);
      if (!Number.isFinite(min)) return `El escalón ${i + 1} no tiene desde.`;
      if (!Number.isFinite(Number(t[i].pct))) return `El escalón ${i + 1} no tiene porcentaje.`;
      const ultimo = i === t.length - 1;
      if (ultimo && max !== null) {
        return 'El último escalón no lleva techo: una venta arriba de él no cobraría nada.';
      }
      if (!ultimo) {
        if (max === null) return `El escalón ${i + 1} necesita un hasta.`;
        if (max <= min) return `El escalón ${i + 1} termina antes de empezar.`;
        if (Number(t[i + 1].min_amount) !== max) {
          return `Hueco entre el escalón ${i + 1} y el ${i + 2}: uno termina en ${max} y el `
            + `siguiente empieza en ${t[i + 1].min_amount}. Una venta en medio no cobraría nada.`;
        }
      }
    }
    return null;
  });

  /** `[RD.C3.1]` La lectura, aparte de `tabErr` (simular o estrenar): uno no debe tapar al otro. */
  readonly cargandoEscalas = signal(true);
  readonly escalasErrCarga = signal<string | null>(null);
  /** La fila de la simulación con el cursor del teclado (`pSelectableRow`). */
  filaSimSel: unknown = null;

  cargarEscalas(): void {
    this.cargandoEscalas.set(true);
    this.escalasErrCarga.set(null);
    this.api.commissionScales().subscribe({
      next: (e) => { this.escalas.set(e); this.restaurarTabulador(); this.cargandoEscalas.set(false); },
      error: (err) => { this.escalasErrCarga.set(motivoComisiones(err, 'leer el tabulador')); this.cargandoEscalas.set(false); },
    });
  }


  /** `[AUD-CM.13]` «Descartar cambios» sólo cuando hay cambios contra la versión vigente. */
  readonly tabuladorSinCambios = computed(() => {
    const vigente = this.vigenteFamilia();
    const base = (vigente?.tiers ?? []).map((t) => [Number(t.min_amount), t.max_amount === null ? null : Number(t.max_amount), Number(t.pct)]);
    return this.pisoBorrador() === null && this.pctSupBorrador() === null
      && JSON.stringify(base) === JSON.stringify(this.borrador().map((t) => [t.min_amount, t.max_amount, t.pct]));
  });

  /** Vuelve al tabulador vigente. Descartar también borra la simulación: era de otro borrador. */
  restaurarTabulador(): void {
    // [RD.103.5] La base es la vigente de LA FAMILIA elegida; una familia sin versiones arranca vacía.
    const vigente = this.vigenteFamilia();
    this.borrador.set((vigente?.tiers ?? []).map((t) => ({
      min_amount: Number(t.min_amount),
      max_amount: t.max_amount === null ? null : Number(t.max_amount),
      pct: Number(t.pct),
    })));
    this.pctSupBorrador.set(null);
    this.pisoBorrador.set(null);
    this.simulacion.set(null);
    // ⛔ Un error de CARGA no se borra al cambiar de familia: sin el tabulador leído, borrarlo dejaba
    // la pantalla sin decir que falló (medido 2026-11-04, e2e con GET /scales caído).
    if (this.escalas()) this.tabErr.set(null);
  }

  setTier(i: number, campo: keyof TierRD, valor: unknown): void {
    const t = [...this.borrador()];
    const n = valor === '' || valor === null ? null : Number(valor);
    t[i] = { ...t[i], [campo]: campo === 'max_amount' ? n : (n ?? 0) };
    this.borrador.set(t);
    // ⚠️ Tocar el borrador INVALIDA la simulación: dejarla en pantalla haría estrenar una
    // versión mirando los números de otra. Es el mismo defecto que un delta sin su base.
    this.simulacion.set(null);
  }

  agregarTier(): void {
    const t = [...this.borrador()];
    const ultimo = t[t.length - 1];
    if (ultimo) {
      // El que era último pierde su «sin techo», que pasa al nuevo: si no, quedan dos abiertos.
      const corte = Number(ultimo.min_amount) + 1;
      t[t.length - 1] = { ...ultimo, max_amount: corte };
      t.push({ min_amount: corte, max_amount: null, pct: Number(ultimo.pct) });
    } else {
      t.push({ min_amount: 0, max_amount: null, pct: 0 });
    }
    this.borrador.set(t);
    this.simulacion.set(null);
  }

  quitarTier(i: number): void {
    const t = this.borrador().filter((_, j) => j !== i);
    // El nuevo último se queda sin techo, o el tabulador tendría un tope por donde se escapa.
    if (t.length) t[t.length - 1] = { ...t[t.length - 1], max_amount: null };
    this.borrador.set(t);
    this.simulacion.set(null);
  }

  simularTabulador(): void {
    if (this.simulando() || this.huecoTabulador()) return;
    this.simulando.set(true);
    this.tabErr.set(null);
    this.api.commissionScaleSimular(this.borrador()).subscribe({
      next: (s) => { this.simulando.set(false); this.simulacion.set(s); },
      error: (e) => {
        this.simulando.set(false);
        this.tabErr.set(motivoComisiones(e, 'simular el tabulador'));
      },
    });
  }

  confirmarEstreno(): void {
    const s = this.simulacion();
    const desde = this.desdeTabulador();
    if (!s || !desde || this.estrenando()) return;
    // ⭐ El mensaje dice el daño en pesos y en personas, no «¿estás seguro?». Von Restorff: la
    // confirmación de un acto que mueve nómina tiene que nombrar lo que mueve.
    const caen = s.caen
      ? ` ${s.caen} ${s.caen === 1 ? 'ruta deja' : 'rutas dejan'} de cobrar.` : '';
    // `[RD.100]` Si cambia la parte del supervisor, se nombra: mueve el depósito de los dos.
    const ps = this.pctSupBorrador();
    const cambiaSup = ps !== null && ps !== this.pctSupVigente()
      ? ` La parte del supervisor pasa de ${this.pctSupVigente()} % a ${ps} %.` : '';
    this.confirm.confirm({
      header: 'Estrenar el tabulador',
      message: `Rige desde el ${this.dia(desde)} y la versión actual se cierra ese día. `
        + `En la catorcena ${s.base.period_no} habría cambiado el pago en ${this.money(s.delta)}.${caen}${cambiaSup} `
        + 'Lo ya pagado no se recalcula. Los bonos se heredan a la versión nueva.',
      acceptLabel: 'Estrenar', rejectLabel: 'Cancelar',
      accept: () => this.estrenar(desde),
    });
  }

  /**
   * `[RD.103.5]` El estreno vecinal: sin simulación (no hay quincena vecinal pagada contra la cual
   * comparar) y por eso la confirmación nombra TODO lo que la versión decide, en palabras.
   */
  confirmarEstrenoVecinal(): void {
    const desde = this.desdeTabulador();
    if (!desde || this.estrenando() || this.huecoTabulador()) return;
    const sup = this.pctSupBorrador() ?? this.pctSupFamilia();
    if (sup === null) {
      this.tabErr.set('Falta la parte del supervisor: es la primera versión vecinal y no hay de dónde heredarla.');
      return;
    }
    const piso = this.pisoBorrador() ?? this.pisoFamilia();
    const t = this.borrador();
    this.confirm.confirm({
      header: 'Estrenar el tabulador vecinal',
      message: `Rige desde el ${this.dia(desde)}`
        + (this.vigenteFamilia() ? ' y la versión vecinal actual se cierra ese día. ' : '. ')
        + `Paga de ${this.pct(t[0]?.pct ?? 0)} % a ${this.pct(t[t.length - 1]?.pct ?? 0)} % según el markup, `
        + `${this.pct(sup)} % de eso al supervisor`
        + (piso !== null ? `; el chofer cobra sólo si vende más de ${this.money(piso)}. ` : '; el chofer no tiene piso. ')
        + 'No se pudo simular: la Suite no ha pagado ninguna catorcena vecinal. '
        + 'Sólo cobran las vecinales que estén en «Quién cobra» con tabulador vecinal. Lo ya pagado no se recalcula.',
      acceptLabel: 'Estrenar', rejectLabel: 'Cancelar',
      accept: () => this.estrenar(desde),
    });
  }

  private estrenar(desde: string): void {
    this.estrenando.set(true);
    this.tabErr.set(null);
    const ps = this.pctSupBorrador();
    const vecinal = this.esVecinalTab();
    const piso = this.pisoBorrador();
    this.api.commissionScaleEstrenar({
      valid_from: desde, tiers: this.borrador(),
      ...(ps !== null ? { share_supervisor_pct: ps } : {}),
      // [RD.103.5] La familia viaja SIEMPRE: el servidor por omisión la haría de Ruta Directa.
      familia: this.familiaTab(),
      ...(vecinal ? { gate_field: 'markup' as const } : {}),
      ...(vecinal && piso !== null ? { piso_chofer_venta: piso } : {}),
    }).subscribe({
      next: (r) => {
        this.estrenando.set(false);
        this.simulacion.set(null);
        this.pctSupBorrador.set(null);
        this.pisoBorrador.set(null);
        if (vecinal) {
          // Un 0 en bonos aquí NO es una alarma: los bonos de la pestaña Bonos son de Ruta Directa.
          this.toast.add({
            severity: 'success',
            summary: 'Tabulador vecinal estrenado',
            detail: `${r.escalones} escalones desde el ${this.dia(r.valid_from)}. Cobran las vecinales `
              + 'que estén en «Quién cobra» con tabulador vecinal.',
            life: 8000,
          });
          this.cargarEscalas();
          return;
        }
        // ⚠️ `bonos_heredados` se DICE, y un 0 no se dibuja como éxito: significa que la escala
        // nueva no paga ningún bono. Es `[RD.85.0]`, y quien la estrena tiene que verlo ahora,
        // no cuando llegue la quincena.
        this.toast.add({
          severity: r.bonos_heredados ? 'success' : 'warn',
          summary: 'Tabulador estrenado',
          detail: `${r.escalones} escalones desde el ${this.dia(r.valid_from)}. `
            + (r.bonos_heredados
              ? `Conserva ${r.bonos_heredados} ${r.bonos_heredados === 1 ? 'bono' : 'bonos'}.`
              : 'Esta versión no paga ningún bono: revísalo en Bonos.'),
          life: r.bonos_heredados ? 5000 : 12000,
        });
        this.cargarEscalas();
      },
      error: (e) => {
        this.estrenando.set(false);
        this.tabErr.set(motivoComisiones(e, 'estrenar el tabulador'));
      },
    });
  }
}
