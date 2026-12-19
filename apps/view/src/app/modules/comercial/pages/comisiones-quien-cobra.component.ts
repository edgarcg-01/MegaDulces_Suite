import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TagModule } from 'primeng/tag';
import { TableModule } from 'primeng/table';
import { ToastModule } from 'primeng/toast';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { MessageService } from 'primeng/api';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { RUTA_DIRECTA_TABS } from '../ruta-directa-tabs';
import { COMISIONES_TABS } from './comisiones-tabs';
import { ComisionesDefinicionesStore, ComisionesReglasFaltantesComponent } from '../components/comisiones-reglas-faltantes.component';
import { CODIGO_VECINAL, dia, money, motivoComisiones, pct, pctSupervisorVigente } from './comisiones-comun';
import {
  ComercialService, CommissionUniverseRow, EscalasRD, FamiliaTabulador, PadronAvisoPagadas, PadronRuta,
  SupervisorNomina,
} from '../comercial.service';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';

/**
 * `[RD.C3.1]` Quién cobra comisión de Ruta Directa: el padrón editable, la nómina de banco de los
 * supervisores y las rutas que lo contradicen. Salió de `comercial-comisiones.component.ts`, donde
 * era una vista del conmutador: es un catálogo, con su propia vigencia, y no depende de la quincena.
 *
 * ⭐ `?alta=<ruta>` abre el alta con la ruta y la familia vecinal puestas: es como llega aquí el
 * botón «Darla de alta» de la quincena.
 */
@Component({
  selector: 'app-comisiones-quien-cobra',
  standalone: true,
  imports: [PageTabsComponent, ContextHelpComponent, SegmentedComponent, FormsModule, TagModule, TableModule, LoadStateComponent, ToastModule, DialogModule, InputNumberModule, ComisionesReglasFaltantesComponent],
  providers: [MessageService, ComisionesDefinicionesStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './comisiones.css',
  template: `
    <div class="cm-page">
      <p-toast />

      <!-- [RD.84] Alta y edicion del padron. Un solo dialogo para los dos actos: dar de baja es
           editar con fecha y motivo, no un boton aparte — tenerlo aparte invitaba a la baja sin
           motivo, que es la que se traga la historia entera ([RD.84.0], $19,096.84).

           Poka-yoke (§10): el envio esta deshabilitado mientras falte algo, en vez de dejar
           cometer el error y reportarlo. Von Restorff: la baja NO comparte color con guardar. -->
      <p-dialog [(visible)]="padronAbierto" [modal]="true" [draggable]="false"
                [style]="{ width: '34rem' }"
                [header]="padronEditando() ? ('Ruta ' + padronEditando()!.route_code) : 'Dar de alta una ruta'">
        <form class="cm-form" (ngSubmit)="guardarPadron()">
          @if (!padronEditando()) {
            <label class="cm-campo">
              <span>Código de ruta</span>
              <input type="text" name="route_code" inputmode="numeric"
                     [(ngModel)]="fRuta" required />
            </label>
            <!-- [RD.103.2] La familia decide con que tabulador cobra. Un codigo vecinal no la
                 deduce (2V001 cobra con el de Ruta Directa: la comision sigue al chofer), asi
                 que se pide explicita; para los demas, Ruta Directa es lo que ya habia. -->
            <div class="cm-campo">
              <span>Cobra con el tabulador de</span>
              <app-segmented [options]="familiasPadron" [value]="fFamilia() ?? ''"
                             (valueChange)="elegirFamiliaAlta($event)"
                             ariaLabel="Con qué tabulador cobra" />
              @if (familiaFaltante()) {
                <span class="cm-muted cm-micro">
                  {{ fRuta().trim() }} es un código vecinal: di con cuál cobra. Ruta Directa si la
                  comisión sigue a un chofer de Ruta Directa.
                </span>
              }
            </div>
          }

          <p class="cm-form-sep">Quién</p>
          <label class="cm-campo"><span>Chofer</span>
            <input type="text" name="chofer" [(ngModel)]="fChofer" /></label>
          <label class="cm-campo"><span>Supervisor</span>
            <input type="text" name="supervisor" [(ngModel)]="fSupervisor" /></label>
          <label class="cm-campo"><span>Plaza o zona</span>
            <input type="text" name="zona" [(ngModel)]="fZona" /></label>

          <p class="cm-form-sep">Cuánto se le deduce</p>
          <label class="cm-campo">
            <span>Nómina de banco <span class="cm-muted">(se resta de la comisión)</span></span>
            <input type="number" name="nomina" min="0" step="0.01" [(ngModel)]="fNomina" required />
          </label>

          <p class="cm-form-sep">Desde cuándo y hasta cuándo</p>
          <label class="cm-campo">
            <span>Empieza a comisionar</span>
            <input type="date" name="desde" [(ngModel)]="fDesde" />
            <small class="cm-muted">
              Vacío = desde siempre. Con fecha, las quincenas anteriores no le pagan.
            </small>
          </label>
          @if (padronEditando()) {
            <label class="cm-campo">
              <span>Deja de comisionar</span>
              <input type="date" name="hasta" [(ngModel)]="fHasta" />
              <small class="cm-muted">
                Es el último día en que cobra. Una baja a mitad de quincena paga la quincena
                entera: el tabulador es escalonado y no se prorratea.
              </small>
            </label>
            <label class="cm-campo cm-campo--check">
              <input type="checkbox" name="activo" [(ngModel)]="fActivo" />
              <span>Sigue activa</span>
            </label>
          }

          <label class="cm-campo">
            <span>Motivo {{ esBaja() ? '' : '(opcional)' }}</span>
            <textarea name="notes" rows="2" [(ngModel)]="fNotas"></textarea>
            @if (esBaja()) {
              <small class="cm-muted">
                Obligatorio en una baja: es lo único que va a explicar esta fila dentro de seis
                meses, cuando alguien pregunte por qué esta ruta dejó de cobrar.
              </small>
            }
          </label>

          @if (padronAviso(); as a) {
            <div class="cm-gate bad">
              <strong><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                Toca {{ a.quincenas }} quincena(s) ya pagada(s)</strong>
              <p class="cm-micro">
                {{ a.detalle }} — <strong>{{ a.pagado }}</strong>. Lo pagado no se recalcula solo,
                pero si alguien corre «calcular desde», esas quincenas saldrían distintas.
              </p>
              <label class="cm-campo cm-campo--check">
                <input type="checkbox" name="confirmar" [(ngModel)]="fConfirmar" />
                <span>Sí, es justamente lo que estoy corrigiendo</span>
              </label>
            </div>
          }

          @if (padronErr(); as e) {
            <p class="cm-err"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
          }

          <div class="cm-form-pie">
            <button type="button" class="cm-btn-sec" (click)="padronAbierto.set(false)">Cancelar</button>
            <button type="submit" [disabled]="!formOk() || padronGuardando()"
                    [class]="esBaja() ? 'cm-btn cm-btn--baja' : 'cm-btn'">
              {{ padronGuardando() ? 'Guardando…' : (esBaja() ? 'Dar de baja' : 'Guardar') }}
            </button>
          </div>
        </form>
      </p-dialog>
      <app-page-tabs [tabs]="tabsRD" />
      <app-page-tabs [tabs]="tabsComisiones" variant="underline" ariaLabel="Secciones de comisiones" />
      <header class="cm-head">
        <div><h1>Comisiones de Ruta Directa</h1></div>
        <app-context-help topic="comisiones-rd" />
      </header>

        <!-- [RD.80] El padron NO mira la corrida: mira quien esta dado de alta para cobrar
             y si su fuente sigue viva. La pestana "No comisionan" no podia contestar esto
             porque sale de las lineas del espejo del libro. -->
        @if (padronHallazgos().length) {
          <p class="cm-eyebrow cm-sec-t">Lo que no cuadra en el padrón · {{ padronHallazgos().length }}</p>
        }
        @if (padronEnRiesgo(); as n) {
          <p class="cm-falto-grito">
            <strong class="cm-neg">{{ n }}</strong>
            ruta(s) <strong>cobran comision y su fuente no da senal</strong>.
            El tabulador es escalonado: sin dias no se paga &laquo;un poco menos&raquo;,
            se paga <strong class="cm-neg">$0</strong>.
          </p>
        }
        <!-- [RD.107] Decia «puede ser correcto — las vecinales no son Ruta Directa». Es falso:
             las vecinales SI comisionan (Edgar, 2026-11-04) y el libro de la suite no les pago
             ninguna quincena, asi que se pagan fuera de aqui. -->
        @if (padronVecinales(); as v) {
          <p class="cm-falto-grito">
            {{ v.rutas }} rutas vecinales venden {{ money(v.subtotal) }} de <strong>subtotal</strong>
            en 30 días y <strong>sí comisionan</strong>, pero este cálculo no tiene su tabulador:
            su comisión se paga fuera de la suite y aquí no aparece.
          </p>
        }
        @if (padronVendeSinCobrar(); as m) {
          <p class="cm-muted cm-micro">
            Y {{ money(m) }} de <strong>subtotal</strong> en 30 dias esta en otras rutas que
            <strong>no comisionan</strong>; con el monto al lado la exclusion se puede revisar.
          </p>
        }
        <app-comisiones-reglas-faltantes vista="padron" />
        <!-- [RD.C3.1] Antes, si el universo no se podía leer, se tragaba el error y quedaba una tabla
             vacía, que se lee como «no hay nada raro». Ahora se dice, y el vacío real también. -->
        <app-load-state [loading]="cargandoUniverso()" [error]="universoErr()" (retry)="cargarUniverso()"
                        errorTitle="No se pudo revisar el padrón contra la venta" [skeletonRows]="3"
                        [isEmpty]="!padronHallazgos().length" emptyIcon="pi-check"
                        emptyTitle="Nada que no cuadre en el padrón"
                        emptyHint="Toda ruta que cobra tiene venta reciente, y toda ruta que vende comisiona.">
        <div class="cm-table-wrap">
          <table class="surf-table surf-table--plain surf-table--sticky">
            <thead><tr>
              <!-- [AUD] "Vendio" decia una cosa y la celda pintaba otra: el valor es
                   subtotal_30d, y subtotal y venta difieren 6.4% ($399,857 en 30 dias).
                   El diccionario de esta misma pantalla ya ensena la diferencia, y el
                   subtotal es ademas la BASE con que se calcula la comision. -->
              <th>Ruta</th><th>Chofer</th><th>Plaza o zona</th>
              <th>Comisiona</th><th>Último día con dato</th>
              <th class="comm-num">Subtotal sin impuestos (30 d)</th><th>Qué pasa</th>
            </tr></thead>
            <tbody>
              @for (r of padronHallazgos(); track r.route_code) {
                <tr [class.cm-fila-grito]="r.problema === 'cobra_sin_fuente'">
                  <td class="comm-num">{{ r.route_code }}</td>
                  <td class="cm-name">{{ r.chofer_nombre || '—' }}</td>
                  <td class="cm-muted">{{ r.plaza_o_zona || '—' }}</td>
                  <td>{{ r.comisiona ? 'sí' : 'no' }}</td>
                  <td [class.cm-corta]="r.fuente_estado !== 'viva'">
                    {{ etiquetaFuente(r) }}
                    @if (r.ultimo_dia_con_dato) {
                      <span class="cm-muted cm-micro"> · {{ dia(r.ultimo_dia_con_dato) }}</span>
                    }
                  </td>
                  <td class="comm-num cm-mono">{{ money(r.subtotal_30d) }}</td>
                  <td class="cm-nota">
                    <p-tag [severity]="sevProblema(r.problema)"
                           [value]="etiquetaProblema(r.problema)" />
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        </app-load-state>
        <!-- [RD.84] El padron EDITABLE. Va DEBAJO de los hallazgos a proposito: primero
             que pasa, despues con que se arregla. Y es otra tabla, no la misma: la de
             arriba es el universo DERIVADO del ERP (todas las rutas que existen) y no se
             puede editar; esta son las filas de commission_route_config, que si. -->
        <section class="cm-padron">
          <div class="cm-padron-tit">
            <div>
              <p class="cm-eyebrow">El padrón</p>
              <p class="cm-muted cm-micro">
                Quién cobra comisión de Ruta Directa, desde cuándo y hasta cuándo.
                Hasta hoy esto se cambiaba con una migración: mover las rutas 321 y 322 a
                Vecinal —una decisión de Comercial— costó un despliegue.
              </p>
            </div>
            @if (puedeGestionar()) {
              <button type="button" class="cm-btn" (click)="abrirAlta()">
                <i class="pi pi-plus" aria-hidden="true"></i> Dar de alta una ruta
              </button>
            }
          </div>
          <!-- [RD.C3.1] Pantalla propia: sus tres estados (cargando, vacío, no se pudo leer) ya no
               los cubre la quincena, y la rejilla pasa a p-table para recorrerse con flechas. -->
          <app-load-state [loading]="cargandoPadron()" [error]="padronErrCarga()" (retry)="cargarPadron()"
                          errorTitle="No se pudo leer el padrón" [isEmpty]="!padronFilas().length"
                          emptyIcon="pi-users" emptyTitle="El padrón está vacío"
                          emptyHint="Ninguna ruta cobra comisión de Ruta Directa.">
            <div class="cm-table-wrap">
              <p-table [value]="padronFilas()" dataKey="id" size="small" [rowHover]="true"
                       selectionMode="single" [(selection)]="filaSel"
                       class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first">
                <ng-template #header>
                  <tr>
                    <th scope="col" pSortableColumn="route_code">Ruta <p-sort-icon field="route_code" /></th>
                    <th scope="col" pSortableColumn="chofer_nombre">Chofer <p-sort-icon field="chofer_nombre" /></th>
                    <th scope="col" pSortableColumn="supervisor_nombre">Supervisor <p-sort-icon field="supervisor_nombre" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="nomina_banco">Nómina de banco <p-sort-icon field="nomina_banco" /></th>
                    <th scope="col">Vigencia</th>
                    <th scope="col" class="comm-num" pSortableColumn="pagado_historico">Ya pagado <p-sort-icon field="pagado_historico" /></th>
                    <th scope="col"><span class="sr-only">Acciones</span></th>
                  </tr>
                </ng-template>
                <ng-template #body let-p>
                  <tr [pSelectableRow]="p" [class.cm-fila-baja]="!p.activo">
                    <td data-label="Ruta" class="comm-num">{{ p.route_code }}</td>
                    <td data-label="Chofer" class="cm-name">{{ p.chofer_nombre || '—' }}</td>
                    <td data-label="Supervisor" class="cm-muted">{{ p.supervisor_nombre || '—' }}</td>
                    <td data-label="Nómina de banco" class="comm-num cm-mono">{{ money(p.nomina_banco) }}</td>
                    <td data-label="Vigencia">{{ vigencia(p) }}</td>
                    <td data-label="Ya pagado" class="comm-num cm-mono">
                      @if (p.quincenas_pagadas) {
                        {{ money(p.pagado_historico) }}
                        <span class="cm-muted cm-micro"> · {{ p.quincenas_pagadas }} q</span>
                      } @else { <span class="cm-muted">—</span> }
                    </td>
                    <td>
                      @if (puedeGestionar()) {
                        <button type="button" class="cm-btn-sec cm-btn-min"
                                (click)="abrirEdicion(p)">Editar</button>
                      }
                    </td>
                  </tr>
                </ng-template>
                <!-- [RD.C3.1] T.2: el total de lo pagado a las rutas que se ven. La nómina de banco no
                     se suma: mezclaría rutas activas con bajas, y ese número no lo usa nadie. -->
                <ng-template #footer>
                  <tr>
                    <td colspan="5">Total · {{ padronFilas().length }} rutas</td>
                    <td class="comm-num cm-mono">{{ money(totalPagado()) }}</td>
                    <td></td>
                  </tr>
                </ng-template>
              </p-table>
            </div>
          </app-load-state>
          @if (padronErr(); as e) {
            <p class="cm-err"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
          }
        </section>

        <!-- [RD.100] D3: al supervisor se le paga 20 % de sus rutas + bonos − su nómina de banco.
             La nómina se edita en la fila; cada cambio abre una versión desde su fecha, así una
             quincena vieja se recalcula con la nómina que tenía entonces. -->
        <section class="cm-padron">
          <div class="cm-padron-tit">
            <div>
              <p class="cm-eyebrow">Nómina de banco de los supervisores</p>
              <p class="cm-muted cm-micro">
                Se le resta al supervisor cada quincena, de su {{ pctSupervisor() }} de las comisiones
                de sus rutas más sus bonos. Sin nómina capturada, su neto no se puede calcular y
                la quincena no se aprueba.
              </p>
            </div>
          </div>
          <app-load-state [loading]="cargandoSup()" [error]="supErrCarga()" (retry)="cargarSupervisores()"
                          errorTitle="No se pudo leer la nómina de los supervisores" [skeletonRows]="3">
          <div class="cm-table-wrap">
            <table class="surf-table surf-table--plain surf-table--sticky">
              <thead><tr>
                <th>Supervisor</th><th>Rutas</th>
                <th class="comm-num">Nómina por quincena</th><th>Desde</th><th></th>
              </tr></thead>
              <tbody>
                @for (s of nominasSup(); track s.nombre) {
                  <tr [class.cm-fila-baja]="!s.activo">
                    <td class="cm-name">{{ s.nombre }}</td>
                    <td class="cm-muted cm-mono">{{ s.rutas.join(', ') }}</td>
                    @if (puedeGestionar()) {
                      <td class="comm-num">
                        <p-inputnumber class="cm-tier" mode="decimal" prefix="$" locale="es-MX"
                                       [minFractionDigits]="2" [maxFractionDigits]="2" [min]="0"
                                       placeholder="sin capturar"
                                       [ariaLabel]="'Nómina de banco de ' + s.nombre"
                                       [ngModel]="borradorNomina()[s.nombre]?.monto ?? s.nomina_banco"
                                       (ngModelChange)="editarNomina(s, { monto: $event })" />
                      </td>
                      <td>
                        <input type="date" [attr.aria-label]="'Desde cuándo aplica la nómina de ' + s.nombre"
                               [ngModel]="borradorNomina()[s.nombre]?.desde ?? s.valid_from"
                               (ngModelChange)="editarNomina(s, { desde: $event })" />
                      </td>
                      <td>
                        <button type="button" class="cm-btn-sec cm-btn-min"
                                [disabled]="!borradorNomina()[s.nombre] || guardandoNomina() === s.nombre"
                                (click)="guardarNomina(s)">
                          {{ guardandoNomina() === s.nombre ? 'Guardando…' : 'Guardar' }}
                        </button>
                      </td>
                    } @else {
                      <td class="comm-num cm-mono">
                        @if (s.nomina_banco !== null) { {{ money(s.nomina_banco) }} }
                        @else { <span class="cm-neg">sin capturar</span> }
                      </td>
                      <td>{{ s.valid_from ? dia(s.valid_from) : '—' }}</td>
                      <td></td>
                    }
                  </tr>
                } @empty {
                  <tr><td colspan="5" class="cm-empty">
                    Ninguna ruta del padrón tiene supervisor.
                  </td></tr>
                }
              </tbody>
            </table>
          </div>
          </app-load-state>
          @if (supervisoresErr(); as e) {
            <p class="cm-err"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
          }
        </section>

        <p class="cm-warn">
          <i class="pi pi-info-circle" aria-hidden="true"></i>
          <span>
            <strong>La lista de arriba no decide nada: lo declara.</strong> Que una ruta siga
            cobrando con la fuente muerta, o que una que vende quede fuera, son
            <strong>decisiones de Direccion</strong> — la 321 y la 322 operan hoy en el ERP
            con codigo nuevo, y si la comision sigue al chofer o al tipo de ruta no lo puede
            resolver una pantalla. Lo que la pantalla si puede hacer es que la contradiccion
            deje de ser invisible — y, desde <strong>[RD.84]</strong>, que la decision
            <strong>se registre aqui</strong>: la tabla «El padrón», en esta pantalla, se edita.
            <br />
            <strong>De donde sale:</strong> del <em>padron derivado</em> —todas las rutas que
            existen, comisionen o no— y de su venta de los ultimos <strong>30 dias</strong>.
            <strong>No sale de la quincena</strong>, asi que no depende de que haya corrida
            ni cambia al elegir otro periodo. La pestaña <em>No comisionan</em> de la Quincena es otra cosa:
            sale de las <strong>lineas de la corrida</strong> y habla solo de ese periodo.
          </span>
        </p>
    </div>
  `,
})
export class ComisionesQuienCobraComponent {
  private readonly api = inject(ComercialService);
  private readonly perms = inject(PermissionsService);
  private readonly toast = inject(MessageService);

  readonly tabsRD = RUTA_DIRECTA_TABS;
  readonly tabsComisiones = COMISIONES_TABS;
  readonly puedeGestionar = computed(() => this.perms.has(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR));
  readonly money = money;
  readonly dia = dia;
  readonly pct = pct;

  /** El % del supervisor lo dice el tabulador vigente de Ruta Directa. */
  private readonly escalas = signal<EscalasRD | null>(null);
  readonly pctSupVigente = computed(() => pctSupervisorVigente(this.escalas()));

  constructor() {
    this.cargarUniverso();
    this.cargarPadron();
    this.api.commissionScales().subscribe({ next: (e) => this.escalas.set(e), error: () => this.escalas.set(null) });
    const alta = inject(ActivatedRoute).snapshot.queryParamMap.get('alta');
    if (alta) {
      // Se quita de la dirección en cuanto se lee: si se quedaba, recargar o volver con «Atrás»
      // reabría el alta de una ruta ya dada de alta, y el servidor contestaba que ya existe.
      inject(Location).replaceState('/comercial/comisiones/quien-cobra');
      if (this.puedeGestionar()) this.abrirAltaVecinal(alta);
    }
  }

  /**
   * `[RD.80]` El problema en palabras de quien paga, no en las de la vista.
   *
   * ⛔ Sin esto la pantalla publicaría `cobra_sin_fuente`, que es vocabulario de la base. El
   * usuario de esta pantalla autoriza una nómina: tiene que leer qué está mal, no cómo se llama
   * la columna.
   */
  etiquetaProblema(p: string | null): string {
    switch (p) {
      case 'cobra_sin_fuente':  return 'Cobra y su fuente no da señal';
      case 'fuente_rezagada':   return 'Le faltan días';
      case 'vende_sin_cobrar':  return 'Vende y no comisiona';
      case 'vecinal_sin_tabulador': return 'Comisiona, pero el cálculo no tiene su tabulador';
      case 'dato_imposible':    return 'Trae venta con fecha futura';
      default:                  return '—';
    }
  }

  sevProblema(p: string | null): 'danger' | 'warn' | 'info' | 'secondary' {
    if (p === 'cobra_sin_fuente') return 'danger';
    if (p === 'fuente_rezagada' || p === 'dato_imposible') return 'warn';
    if (p === 'vende_sin_cobrar') return 'secondary';
    return 'secondary';
  }

  /**
   * ⛔ `sin_fuente` NO se pinta como «hace mucho»: son dos cosas distintas. Una ruta sin ninguna
   * fila nunca reportó, y `dias_sin_dato` viene NULL justamente para no dibujar un cero que se
   * leería como «reportó hoy» (ADR-056).
   */
  etiquetaFuente(r: CommissionUniverseRow): string {
    if (r.fuente_estado === 'sin_fuente') return 'sin fuente';
    if (r.dias_sin_dato == null) return 'sin medir';
    if (r.dias_sin_dato === 0) return 'hoy';
    return r.dias_sin_dato === 1 ? 'hace 1 día' : `hace ${r.dias_sin_dato} días`;
  }

  // ── `[RD.71/RD.80]` El padrón — quién cobra y si su fuente sigue viva ─────────────────────
  //
  // ⛔ **`GET /commissions/universe` existía desde `[RD.17]` y NO tenía un solo consumidor en el
  // frontend.** El universo se derivaba, se publicaba y la pantalla nunca lo mostraba — por eso
  // la 321 pudo pasar **139 días** cobrando sin vender y nadie lo vio. La pestaña «No comisionan»
  // no servía: sale de las LÍNEAS DE LA CORRIDA, o sea del espejo del libro, y el libro no tiene
  // filas para las rutas nuevas (2V001, 2V003) ni para una ruta que dejó de aparecer.
  //
  // Esta pestaña no mira la corrida: mira el padrón entero, exista o no la quincena.

  readonly padron = signal<CommissionUniverseRow[]>([]);

  /**
   * ⛔ `[RD.84]` **Se llamaba `cargarPadron()` y carga el UNIVERSO**, que es otra cosa: todas las
   * rutas que existen según el ERP, comisionen o no. El padrón editable —las filas de
   * `commission_route_config`— lo carga `cargarPadron()` de verdad, que ahora existe. Dos
   * métodos con el mismo nombre en una clase de 2,000 líneas **no dan error: gana el último**,
   * y la pestaña habría quedado leyendo la lista equivocada en silencio.
   */
  readonly cargandoUniverso = signal(true);
  readonly universoErr = signal<string | null>(null);

  cargarUniverso(): void {
    this.cargandoUniverso.set(true);
    this.universoErr.set(null);
    this.api.commissionUniverse().subscribe({
      next: (u) => { this.padron.set(u ?? []); this.cargandoUniverso.set(false); },
      // ⛔ `[RD.C3.1]` Ya no se traga: en la quincena el error escondía una pestaña; en su pantalla
      // propia dejaría una lista vacía que se lee como «todo cuadra» (ADR-056).
      error: (e) => { this.padron.set([]); this.universoErr.set(motivoComisiones(e, 'revisar el padrón')); this.cargandoUniverso.set(false); },
    });
  }

  /**
   * ⭐ Las filas que contradicen al padrón, y nada más. Dos hechos distintos, y por eso van con
   * `problema` explícito en vez de mezclarse en una lista de «rutas raras»:
   *
   *  · `cobra_sin_fuente` — comisiona y su fuente no da señal. Es dinero que se va a calcular
   *    sobre nada: el tabulador es un acantilado, así que «sin días» no paga «un poco menos»,
   *    paga CERO.
   *  · `vecinal_sin_tabulador` — `[RD.107]` vecinal que vende. Las vecinales SÍ comisionan (Edgar,
   *    2026-11-04) y el libro no les pagó ninguna quincena: el cálculo no tiene su regla.
   *  · `vende_sin_cobrar` — cualquier otra que no comisiona y sí vende. Con el monto al lado la
   *    exclusión se puede revisar; sin él es una lista de códigos raros que nadie mira.
   *  · `dato_imposible` — trae venta con fecha futura.
   */
  readonly padronHallazgos = computed(() => this.padron()
    .map((r) => ({
      ...r,
      problema: r.comisiona && (r.fuente_estado === 'muerta' || r.fuente_estado === 'sin_fuente')
        ? 'cobra_sin_fuente'
        : r.tiene_dato_futuro ? 'dato_imposible'
          // [RD.107] Las vecinales SÍ comisionan (Edgar, 2026-11-04): no es una exclusión
          // correcta, es una regla que el cálculo no tiene. Se dicen aparte de lo demás.
          : !r.comisiona && Number(r.subtotal_30d) > 0
            ? (r.route_kind === 'vecinal' ? 'vecinal_sin_tabulador' : 'vende_sin_cobrar')
            : r.comisiona && r.fuente_estado === 'rezagada' ? 'fuente_rezagada' : null,
    }))
    .filter((r) => r.problema !== null)
    // Lo que cobra sin fuente primero: es lo único de esta lista que mueve un depósito.
    .sort((a, b) => {
      const peso = (p: string | null) =>
        p === 'cobra_sin_fuente' ? 0 : p === 'fuente_rezagada' ? 1 : p === 'dato_imposible' ? 2 : 3;
      const d = peso(a.problema) - peso(b.problema);
      return d !== 0 ? d : Number(b.subtotal_30d) - Number(a.subtotal_30d);
    }));

  /** Lo que se va a calcular sobre nada, en pesos de los últimos 30 días. */
  readonly padronEnRiesgo = computed(() => this.padronHallazgos()
    .filter((r) => r.problema === 'cobra_sin_fuente').length);

  /**
   * ⛔ **Suma sobre el HECHO, no sobre la etiqueta** — y la diferencia no es de estilo.
   *
   * `padronHallazgos()` asigna **una sola** etiqueta por fila con una cadena de ternarios, así
   * que una ruta que venda sin cobrar **y además** traiga una venta con fecha futura se queda
   * con `dato_imposible` y **desaparecía de este total sin avisar**. Es el Cruce 1: una cifra
   * publicada que no se puede recorrer hasta su lista.
   *
   * ⚠️ Era **latente, no vivo**: hoy la única con dato futuro es la 22, que sí comisiona. Se
   * arregla ahora porque el día que deje de ser latente, el síntoma es un total más chico —
   * y un total más chico no se nota.
   */
  readonly padronVendeSinCobrar = computed(() => this.padron()
    .filter((r) => !r.comisiona && r.route_kind !== 'vecinal' && Number(r.subtotal_30d) > 0)
    .reduce((s, r) => s + Number(r.subtotal_30d), 0));

  /** `[RD.107]` Las vecinales que venden: comisionan, y el cálculo no tiene con qué. */
  readonly padronVecinales = computed(() => {
    const filas = this.padron().filter((r) => !r.comisiona && r.route_kind === 'vecinal' && Number(r.subtotal_30d) > 0);
    return filas.length ? { rutas: filas.length, subtotal: filas.reduce((s, r) => s + Number(r.subtotal_30d), 0) } : null;
  });


  // ── [RD.84] El padrón se administra acá ────────────────────────────────────────────────
  //
  // ⛔ **Lo que esto cierra.** Medido el 2026-10-20: el módulo sólo podía `INSERT` en cinco
  // tablas y `commission_route_config` no era una de ellas. Cada cambio de padrón —una ruta que
  // entra, un chofer que cambia, una nómina que sube— exigía escribir una migración, empujarla
  // y aplicarla a prod a mano. Mover las rutas 321 y 322 a Vecinal costó exactamente eso.
  //
  // ⚠️ Las reglas duras las hace cumplir el SERVIDOR (`CommissionPadronService`), no esta
  // pantalla. Acá se previene —el botón no se habilita hasta que el formulario está completo,
  // que es poka-yoke— pero la verdad vive del otro lado: una validación que sólo existe en el
  // front es una sugerencia.

  readonly padronFilas = signal<PadronRuta[]>([]);
  readonly padronAbierto = signal(false);
  readonly padronEditando = signal<PadronRuta | null>(null);
  readonly padronGuardando = signal(false);
  readonly padronErr = signal<string | null>(null);
  readonly padronAviso = signal<PadronAvisoPagadas | null>(null);

  readonly fRuta = signal('');
  readonly fChofer = signal<string | null>(null);
  readonly fSupervisor = signal<string | null>(null);
  readonly fZona = signal<string | null>(null);
  readonly fNomina = signal<number | null>(null);
  readonly fDesde = signal<string | null>(null);
  readonly fHasta = signal<string | null>(null);
  readonly fActivo = signal(true);
  readonly fNotas = signal<string | null>(null);
  readonly fConfirmar = signal(false);
  /** `[RD.103.2]` `null` = sin elegir: el servidor pone Ruta Directa, salvo a un código vecinal. */
  readonly fFamilia = signal<FamiliaTabulador | null>(null);
  readonly familiasPadron: SegOption[] = [
    { label: 'Ruta Directa', value: 'ruta_directa' },
    { label: 'Vecinal', value: 'vecinal' },
  ];
  /** Poka-yoke: el servidor rechaza un código vecinal sin familia; aquí no se deja enviar. */
  readonly familiaFaltante = computed(() =>
    CODIGO_VECINAL.test(this.fRuta().trim()) && this.fFamilia() === null);

  elegirFamiliaAlta(v: string): void {
    this.fFamilia.set(v === 'vecinal' ? 'vecinal' : v === 'ruta_directa' ? 'ruta_directa' : null);
  }

  /** Esta edición ES una baja: cambia el color del botón y vuelve obligatorio el motivo. */
  readonly esBaja = computed(() => !!this.padronEditando() && !this.fActivo());

  /**
   * ⭐ Poka-yoke, no validación tardía: el envío está deshabilitado **mientras falte algo**, en
   * vez de dejar cometer el error y reportarlo. Las tres condiciones de la baja —apagada, con
   * fecha y con motivo— se exigen **juntas**, que es como el servidor las exige.
   */
  readonly formOk = computed(() => {
    const nom = this.fNomina();
    if (nom == null || Number(nom) < 0) return false;
    if (!this.padronEditando()) {
      // Alta: código y fecha de inicio. Sin `activo_desde` la ruta cobraría la quincena 1.
      return !!this.fRuta().trim() && !!this.fDesde() && !this.familiaFaltante();
    }
    if (this.esBaja() && (!this.fHasta() || !String(this.fNotas() ?? '').trim())) return false;
    // Si el servidor ya avisó que toca quincenas pagadas, hay que confirmarlo a propósito.
    return !this.padronAviso() || this.fConfirmar();
  });

  /** `[RD.C3.1]` La lectura del padrón, aparte del error del diálogo: uno no debe tapar al otro. */
  readonly cargandoPadron = signal(true);
  readonly padronErrCarga = signal<string | null>(null);
  /** La fila con el cursor del teclado (`pSelectableRow`); el estado vive en el padrón. */
  filaSel: PadronRuta | null = null;
  /** Lo ya pagado a todas las rutas del padrón, en centavos para no arrastrar el error de coma flotante. */
  readonly totalPagado = computed(() =>
    this.padronFilas().reduce((s, p) => s + Math.round(Number(p.pagado_historico ?? 0) * 100), 0) / 100);

  cargarPadron(): void {
    this.cargandoPadron.set(true);
    this.padronErrCarga.set(null);
    this.api.commissionPadron().subscribe({
      // ⚠️ `[RD.C3.1]` Postgres manda `numeric` y `count()` como TEXTO: sin pasarlos a número la
      // tabla ordena «10000.00» antes que «9000.00», y `quincenas_pagadas: "0"` es verdadero y
      // pintaba «$0.00 · 0 q» en rutas que nunca cobraron. Se convierten una vez, al llegar.
      next: (f) => {
        this.padronFilas.set((f ?? []).map((p) => ({
          ...p,
          nomina_banco: Number(p.nomina_banco),
          pagado_historico: Number(p.pagado_historico ?? 0),
          quincenas_pagadas: Number(p.quincenas_pagadas ?? 0),
        })));
        this.cargandoPadron.set(false);
      },
      // ⛔ Error NO es vacío: un padrón vacío significa «nadie cobra», que es una afirmación
      // muy distinta de «no se pudo leer». Se DECLARA (ADR-056).
      error: (e) => { this.padronErrCarga.set(motivoComisiones(e, 'leer el padrón')); this.cargandoPadron.set(false); },
    });
    this.cargarSupervisores();
  }

  // ── `[RD.100]` La nómina de banco de los supervisores ────────────────────────────────────

  readonly nominasSup = signal<SupervisorNomina[]>([]);
  readonly supervisoresErr = signal<string | null>(null);
  /** Lo tecleado y sin guardar, por supervisor. Sin entrada = la fila muestra lo guardado. */
  readonly borradorNomina = signal<Record<string, { monto?: number | null; desde?: string | null }>>({});
  readonly guardandoNomina = signal<string | null>(null);

  /** El % del supervisor sale del tabulador vigente, no de un literal en la pantalla. */
  readonly pctSupervisor = computed(() => {
    const p = this.pctSupVigente();
    return p !== null ? `${p} %` : 'porcentaje';
  });

  /** `[RD.C3.1]` La lectura, aparte de `supervisoresErr` (guardar): uno no debe tapar al otro. */
  readonly cargandoSup = signal(true);
  readonly supErrCarga = signal<string | null>(null);

  cargarSupervisores(): void {
    this.cargandoSup.set(true);
    this.supErrCarga.set(null);
    this.api.commissionSupervisores().subscribe({
      next: (s) => { this.nominasSup.set(s ?? []); this.supervisoresErr.set(null); this.cargandoSup.set(false); },
      error: (e) => { this.supErrCarga.set(motivoComisiones(e, 'leer la nómina de los supervisores')); this.cargandoSup.set(false); },
    });
  }

  editarNomina(s: SupervisorNomina, cambio: { monto?: number | null; desde?: string | null }): void {
    this.borradorNomina.update((b) => ({ ...b, [s.nombre]: { ...b[s.nombre], ...cambio } }));
  }

  guardarNomina(s: SupervisorNomina): void {
    const b = this.borradorNomina()[s.nombre];
    if (!b || this.guardandoNomina()) return;
    const monto = b.monto !== undefined ? b.monto : s.nomina_banco;
    const desde = b.desde !== undefined ? b.desde : s.valid_from;
    if (monto === null || monto === undefined || !desde) {
      this.supervisoresErr.set(`Para ${s.nombre} faltan el monto o la fecha desde la que aplica.`);
      return;
    }
    this.guardandoNomina.set(s.nombre);
    this.supervisoresErr.set(null);
    this.api.commissionFijarNominaSupervisor({ nombre: s.nombre, nomina_banco: Number(monto), valid_from: desde })
      .subscribe({
        next: (lista) => {
          this.nominasSup.set(lista ?? []);
          this.borradorNomina.update((m) => { const c = { ...m }; delete c[s.nombre]; return c; });
          this.guardandoNomina.set(null);
          this.toast.add({ severity: 'success', summary: 'Nómina guardada',
            detail: `${s.nombre}: ${this.money(monto)} desde ${this.dia(desde)}. Recalcula las quincenas afectadas para que la tomen.` });
        },
        error: (e) => {
          this.guardandoNomina.set(null);
          this.supervisoresErr.set(e?.error?.message ?? 'No se pudo guardar la nómina.');
        },
      });
  }

  /** `YYYY-MM-DD` → `DD/MM`, cortando la cadena. Ver la nota de fechas de la cabecera. */
  vigencia(p: PadronRuta): string {
    const d = p.activo_desde ? this.dia(p.activo_desde) : null;
    const h = p.activo_hasta ? this.dia(p.activo_hasta) : null;
    if (p.activo) return d ? `desde ${d}` : 'siempre';
    if (h) return `hasta ${h}`;
    // ⚠️ Baja SIN fecha: no comisiona en NINGÚN periodo, ni en los que sí trabajó. Se dice.
    return 'de baja, sin fecha';
  }

  /** Abre el alta con la ruta y la familia puestas: es el acto que falta, sin teclear el código. */
  abrirAltaVecinal(routeCode: string): void {
    this.abrirAlta();
    this.fRuta.set(routeCode);
    this.fFamilia.set('vecinal');
  }

  abrirAlta(): void {
    this.padronEditando.set(null);
    this.padronAviso.set(null); this.padronErr.set(null); this.fConfirmar.set(false);
    this.fRuta.set(''); this.fChofer.set(null); this.fSupervisor.set(null);
    this.fZona.set(null); this.fNomina.set(null); this.fDesde.set(null);
    this.fHasta.set(null); this.fActivo.set(true); this.fNotas.set(null);
    this.fFamilia.set(null);
    this.padronAbierto.set(true);
  }

  abrirEdicion(p: PadronRuta): void {
    this.padronEditando.set(p);
    this.padronAviso.set(null); this.padronErr.set(null); this.fConfirmar.set(false);
    this.fRuta.set(p.route_code);
    this.fChofer.set(p.chofer_nombre); this.fSupervisor.set(p.supervisor_nombre);
    this.fZona.set(p.zona); this.fNomina.set(Number(p.nomina_banco));
    this.fDesde.set(p.activo_desde); this.fHasta.set(p.activo_hasta);
    this.fActivo.set(p.activo); this.fNotas.set(p.notes);
    this.padronAbierto.set(true);
  }

  guardarPadron(): void {
    // ⚠️ Idempotencia visual (§10): se bloquea en el PRIMER clic, antes de esperar respuesta.
    // Sin esto el doble clic del pánico manda dos altas y el UNIQUE devuelve un 409 confuso.
    if (this.padronGuardando() || !this.formOk()) return;
    this.padronGuardando.set(true);
    this.padronErr.set(null);

    const listo = (resumen: string) => {
      this.padronGuardando.set(false);
      this.padronAbierto.set(false);
      this.toast.add({ severity: 'success', summary: 'Padrón actualizado', detail: resumen });
      this.cargarPadron();
      // El universo derivado lee la config: si no se recarga, los hallazgos de arriba siguen
      // describiendo el padrón anterior.
      this.cargarUniverso();
    };
    const falla = (e: any) => {
      this.padronGuardando.set(false);
      const msg = e?.error?.message ?? 'No se pudo guardar.';
      this.padronErr.set(msg);
      // ⭐ El 409 de quincenas pagadas no es un error: es una pregunta. Se convierte en el
      // bloque de confirmación en vez de un mensaje rojo que no ofrece salida.
      const m = /cambia (\d+) quincena\(s\) YA PAGADA\(S\) por \$([\d.,]+) \(([^)]+)\)/.exec(msg);
      if (m) this.padronAviso.set({ quincenas: Number(m[1]), pagado: `$${m[2]}`, detalle: m[3] });
    };

    const edit = this.padronEditando();
    if (!edit) {
      this.api.commissionPadronAlta({
        route_code: this.fRuta().trim(),
        nomina_banco: Number(this.fNomina()),
        activo_desde: String(this.fDesde()),
        zona: this.fZona(), chofer_nombre: this.fChofer(),
        supervisor_nombre: this.fSupervisor(), notes: this.fNotas(),
        ...(this.fFamilia() ? { familia: this.fFamilia() as FamiliaTabulador } : {}),
      }).subscribe({ next: (f) => listo(`Ruta ${f.route_code} dada de alta.`), error: falla });
      return;
    }
    this.api.commissionPadronEditar(edit.id, {
      zona: this.fZona(), chofer_nombre: this.fChofer(),
      supervisor_nombre: this.fSupervisor(), nomina_banco: Number(this.fNomina()),
      activo: this.fActivo(), activo_desde: this.fDesde(), activo_hasta: this.fHasta(),
      notes: this.fNotas(), confirmar: this.fConfirmar(),
    }).subscribe({
      next: (r) => listo(this.fActivo()
        ? `Ruta ${r.fila.route_code} actualizada.`
        : `Ruta ${r.fila.route_code} de baja desde el ${this.dia(String(this.fHasta()))}.`),
      error: falla,
    });
  }

}
