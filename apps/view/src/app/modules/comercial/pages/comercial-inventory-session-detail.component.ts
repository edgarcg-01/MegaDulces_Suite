import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { TooltipModule } from 'primeng/tooltip';
import { SelectButtonModule } from 'primeng/selectbutton';
import { MultiSelectModule } from 'primeng/multiselect';
import { SelectModule } from 'primeng/select';
import { MessageService, ConfirmationService } from 'primeng/api';
import { Subject } from 'rxjs';
import { auditTime, debounceTime } from 'rxjs/operators';
import { ComercialService, InventoryCountItem, InventorySupervisorProgress, AssignableUser, InventoryInterruptions, InventoryCountSession, InventoryRackBoard } from '../comercial.service';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { CantidadFisicaDirective } from '../../../shared/directives/cantidad-fisica.directive';
import { InventoryCutActComponent } from '../components/inventory-cut-act.component'; // [ICR.Z0.4] acta de corte
import { InventorySupervisorPanelComponent } from '../components/inventory-supervisor-panel.component'; // [ICR.Z1.6] supervisor + compuerta
import { InventoryGateApi } from '../components/inventory-gate.api';
import { InventoryTrailComponent } from '../components/inventory-trail.component'; // [ICR.Z.A3] rastro por renglón (G)
import { cancelacionDelHistorial, nombreDelEstado, renglonesDelHistorial } from './historial-del-folio.logic'; // [ICR.R3d]
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { InventoryMonitorSocketService } from '../inventory-monitor-socket.service';
import { AuthService } from '../../../core/services/auth.service';
import { bloquearRecargaAutomatica } from '../../../core/services/recarga-segura';
import { Permission } from '../../../core/constants/permissions';
import { CODIGO_SUPERVISOR_DEL_13_13, METODO_13_13 } from '../components/trece-mas-trece.api';
import { warehouseName } from '@megadulces/contracts';
import { motivoHttp } from '../../almacen/shared/http-motivo';

/**
 * `[ICR.T0]` Largo mínimo del motivo que pide esta pantalla para «avanzar igual» y para
 * «cancelar». El servidor exige 10 al avanzar y 4 al cancelar (4 por el Andén, que ya pedía eso);
 * acá se pide 10 en los dos para que la misma persona no vea dos reglas en la misma pantalla.
 */
export const MOTIVO_MINIMO_PANTALLA = 10;

/**
 * Cuántos caracteres le faltan al motivo (0 = ya alcanza). Cuenta con `trim().length`, sin juntar
 * los espacios de en medio: igual que el servidor y que el Andén, para que lo que esta pantalla
 * deja pasar nunca lo rechace el servidor.
 */
export function faltanAlMotivo(texto: string | null | undefined): number {
  return Math.max(0, MOTIVO_MINIMO_PANTALLA - String(texto ?? '').trim().length);
}

/**
 * `[ICR.T0]` ¿La fase del folio ya no es la del panel de faltantes abierto? Pura, para probarse
 * sin montar el componente. Sin panel abierto, o sin saber alguna de las dos fases, no hay cambio.
 */
export function faseCambioConElPanelAbierto(
  faseDelPanel: number | null | undefined,
  faseActual: number | null | undefined,
  panelAbierto: boolean,
): boolean {
  if (!panelAbierto || faseDelPanel == null || faseActual == null) return false;
  return Number(faseDelPanel) !== Number(faseActual);
}

/** `[ICR.Z1.6]` ¿La pantalla va ciega? Mientras se cuenta, y mientras no se sabe el estado. Pura. */
export function esCiego(status: string | null | undefined): boolean {
  return status == null || status === 'open' || status === 'counting';
}

/**
 * ⛔ `[ICR.Z1.6]` ¿El siguiente avance es a revisión de un total sin el acta de ESTA vuelta? Lo dice
 * el SERVIDOR (el bloqueo `sin_acta_de_cobertura` de `getProgress`, la misma lectura que
 * `advancePass`), no la pantalla. El paso 1→2 del doble conteo ciego no pide acta. Pura.
 */
export function actaDeVueltaPendiente(
  p: Pick<InventorySupervisorProgress, 'status' | 'current_pass' | 'blind_double_count' | 'bloqueos'> | null | undefined,
): boolean {
  if (!p || p.status !== 'counting') return false;
  const aRevision = !(Number(p.current_pass) === 1 && p.blind_double_count);
  return aRevision && (p.bloqueos ?? []).some((b) => b.code === 'sin_acta_de_cobertura');
}

/** `[ICR.T0]` Las notas del folio, una por línea y sin renglones vacíos. */
export function notasDelFolio(notas: string | null | undefined): string[] {
  return String(notas ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
}

/**
 * `[ICR.UI.17]` Quién canceló el folio, cuándo y por qué, desarmado de su nota
 * (`[Cancelado] <quién> · <AAAA-MM-DD HH:MM> · Motivo: <motivo>`, la escribía `cancelCount` hasta D26,
 * 2026-12-15; desde entonces la cancelación vive en el historial y esto es el respaldo de los folios viejos). Manda
 * la ÚLTIMA línea de cancelación. Una nota de antes de `[ICR.T0]` (sin ese formato) da `null`: la
 * pantalla dice entonces sólo «Cancelado», sin inventar quién. Pura.
 */
export interface CancelacionDelFolio { quien: string; cuando: string; motivo: string | null }
export function cancelacionDelFolio(notas: string | null | undefined): CancelacionDelFolio | null {
  const linea = notasDelFolio(notas).filter((l) => l.startsWith('[Cancelado]')).at(-1);
  if (!linea) return null;
  const cuerpo = linea.slice('[Cancelado]'.length).trim();
  const corte = cuerpo.indexOf(' · Motivo: ');
  const cabeza = corte >= 0 ? cuerpo.slice(0, corte) : cuerpo;
  const motivo = corte >= 0 ? cuerpo.slice(corte + ' · Motivo: '.length).trim() || null : null;
  const [quien = '', cuando = ''] = cabeza.split(' · ');
  if (!quien.trim()) return null;
  const f = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})$/.exec(cuando.trim());
  return { quien: quien.trim(), cuando: f ? `${f[3]}/${f[2]} ${f[4]}` : cuando.trim(), motivo };
}

/**
 * ⛔ `[ICR.UI.17]` ¿Las discrepancias y el valor en riesgo de este folio ya se CALCULARON? Sólo en
 * revisión y después: `discrepancies` cuenta los renglones en estado `discrepancy`, que nadie pone
 * hasta «Calcular discrepancias» (o el avance a revisión). Antes de eso el servidor manda 0 y la tira
 * publicaba «Discrepancias 0 · $0» sobre un folio con teórico 742 y 6 contados. Un folio cancelado
 * no llegó a cerrar: tampoco. Pura.
 */
export function discrepanciasCalculadas(status: string | null | undefined): boolean {
  return status === 'review' || status === 'ready_to_reconcile' || status === 'reconciled';
}

/**
 * `[ICR.UI.17]` El estado de una jornada en palabras. Cancelar el folio no cierra las jornadas: sin
 * esto, un folio cancelado mostraba a su gente «Contando». Pura.
 */
export function estadoDeJornada(status: string | null | undefined, folioCerrado: boolean): string {
  if (status === 'finished') return 'Terminó';
  return folioCerrado ? 'Sin cerrar' : 'Contando';
}

/** Qué decisión pide motivo: saltarse la cobertura de una fase, o tirar el folio. */
export type ModoMotivo = 'avanzar' | 'cancelar';

/** Entrada del feed en vivo del supervisor: un conteo individual recién hecho. */
interface LiveCountEntry {
  seq: number;
  username: string;
  product_name: string;
  sku: string;
  qty: number;
  slot: string;
  at: string;
}

/**
 * Detalle del folio para supervisor/reconciliador (Fase I.3): tablero (avance,
 * discrepancias, valor en riesgo) + tabla de items con teórico/varianza +
 * acciones (calcular discrepancias, resolver item, reconciliar, cancelar).
 */
@Component({
  selector: 'app-comercial-inventory-session-detail',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterModule,
    ButtonModule, TableModule, TagModule, DialogModule, InputNumberModule, InputTextModule,
    ToastModule, ConfirmDialogModule, SelectButtonModule, MultiSelectModule, SelectModule,
    MetricStripComponent, TooltipModule, CantidadFisicaDirective, InventoryCutActComponent, InventorySupervisorPanelComponent,
    SidePeekComponent, InventoryTrailComponent,
  ],
  providers: [MessageService, ConfirmationService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page in">
      <p-toast></p-toast>
      <p-confirmdialog></p-confirmdialog>

      <!-- [ICR.UI.12] Mientras se cuenta, el encabezado es UN renglón: lo que importa es el panel de abajo. -->
      <header class="surf-page-head" [class.in-head--compacto]="progress()?.status === 'counting'">
        <div class="surf-page-head-text">
          <h1>{{ progress()?.folio || 'Folio' }}</h1>
          <!-- ⭐ [ICR.UI.17] Tipo «detalle»: arriba, quién es (folio y sucursal) y su estado EN PALABRAS. -->
          <p class="surf-page-sub">
            @if (sucursal(); as suc) { <span class="in-suc">{{ suc }}</span> }
            <p-tag [value]="statusLabel($safeNavigationMigration(progress()?.status))" [severity]="statusSeverity($safeNavigationMigration(progress()?.status))"></p-tag>
            @if (cancelacion(); as c) {
              <span class="in-cuando">el {{ c.cuando }}@if (c.quien) { por {{ c.quien }} }</span>
            } @else if (isTerminal() && progress()?.closed_at) {
              <span class="in-cuando">el {{ progress()?.closed_at | date: 'dd/MM HH:mm' }}</span>
            }
            <!-- [ICR.Z.PRUEBA] El ensayo se dice en el encabezado: su ajuste no va a Kepler. -->
            @if (progress()?.es_prueba) {
              <p-tag value="Prueba" severity="warn"></p-tag>
              <span class="in-prueba-nota">Su ajuste no va a Kepler.</span>
            }
          </p>
          @if (cancelacion()?.motivo; as motivo) {
            <p class="in-motivo-cancel">Motivo: {{ motivo }}</p>
          }
        </div>
        <div class="in-head-actions">
          <!-- [ICR.UI.17] Un folio cerrado no está «en vivo»: el aviso decía EN VIVO sobre un cancelado. -->
          @if (live() && !isTerminal() && progress()?.status !== 'counting') {
            <span class="in-live" title="Se actualiza solo"><span class="in-live-dot"></span> En vivo</span>
          }
          <!-- [ICR.Z.A3] [ICR.Z7] El reporte final (G) desde que hay diferencias que revisar; el ajuste a
               Kepler (E) sólo de un total ya reconciliado: antes no hay nada que generar. -->
          @if (progress()?.status === 'review' || progress()?.status === 'reconciled') {
            <a pButton [text]="true" severity="secondary" size="small" [routerLink]="['/almacen/inventory/sessions', countId, 'indicadores']"><span class="p-button-icon p-button-icon-left pi pi-chart-bar" aria-hidden="true"></span><span class="p-button-label">Reporte final</span></a>
          }
          @if (progress()?.status === 'reconciled' && progress()?.type === 'full') {
            <a pButton [text]="true" severity="secondary" size="small" [routerLink]="['/almacen/inventory/sessions', countId, 'ajuste']"><span class="p-button-icon p-button-icon-left pi pi-send" aria-hidden="true"></span><span class="p-button-label">{{ progress()?.es_prueba ? 'Ver ajuste' : 'Ajuste a Kepler' }}</span></a>
          }
          <button pButton [text]="true" severity="secondary" size="small" routerLink="/almacen/inventory/sessions"><span class="p-button-icon p-button-icon-left pi pi-arrow-left" aria-hidden="true"></span><span class="p-button-label">Volver</span></button>
          <button pButton [text]="true" severity="secondary" size="small" (click)="load()" [loading]="loading()" aria-label="Recargar el folio" pTooltip="Recargar"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span></button>
        </div>
      </header>

      <!-- ⛔ [ICR.Z1.6] (Edgar, auditoría visual 2-dic) Mientras se cuenta, NADA va arriba del panel del
           supervisor: ni el feed «En vivo», ni «Contados»/«Sin contar» (otras coberturas, por producto y
           por pasada), ni la franja de fase. El panel —ancla y «qué hacer ahora»— va justo bajo el título. -->
      <div class="in-body" [class.in-body-live]="!isTerminal() && !ciego()">
      @if (!isTerminal() && !ciego()) {
        <aside class="in-live-rail">
          <div class="in-live-head">
            <span class="in-live-title"><i class="pi pi-bolt"></i> En vivo</span>
            @if (liveFeed().length) { <span class="in-live-count">{{ liveFeed().length }}</span> }
            <p-button [icon]="feedCollapsed() ? 'pi pi-chevron-down' : 'pi pi-chevron-up'" [text]="true" severity="secondary" size="small"
                    styleClass="in-live-toggle" [attr.aria-label]="feedCollapsed() ? 'Mostrar los conteos en vivo' : 'Ocultar los conteos en vivo'"
                    (click)="feedCollapsed.set(!feedCollapsed())"></p-button>
          </div>
          @if (!feedCollapsed()) {
            <div class="in-live-body">
              @if (liveFeed().length) {
                @for (e of liveFeed(); track e.seq) {
                  <div class="in-live-row">
                    <div class="in-live-main">
                      <span class="in-live-prod">{{ e.product_name }}</span>
                      <span class="in-live-meta">{{ e.username }} · {{ e.at | date:'HH:mm:ss' }}</span>
                    </div>
                    <!-- [ICR.Z1.6] Ciego mientras se cuenta: quién y dónde, nunca cuánto. -->
                    @if (!ciego()) { <span class="in-live-qty">{{ e.qty | number: '1.0-3' }}</span> }
                    <p-tag [value]="slotLabel(e.slot)" [severity]="e.slot === 'count_2' ? 'success' : (e.slot === 'count_3' ? 'warn' : 'info')"></p-tag>
                  </div>
                }
              } @else {
                <div class="in-live-empty">
                  @if (live()) { <i class="pi pi-spin pi-spinner"></i> Esperando conteos… }
                  @else { <i class="pi pi-wifi"></i> Conectando al monitoreo… }
                </div>
              }
            </div>
          }
        </aside>
      }
      <div class="in-main">

      <!-- KPIs: sólo fuera del conteo (mientras se cuenta, la cobertura es la del panel: ubicaciones). -->
      @if (!ciego()) {
        <app-metric-strip [items]="kpiItems()" ariaLabel="Avance del conteo" />
      }

      <!--
        ⭐⭐ [ICR.Z1.6] LA PANTALLA DEL SUPERVISOR mientras se cuenta: su zona, el avance en
        UBICACIONES por vuelta, «Atiende ahora», sus personas, el mapa de anaqueles (cada uno se
        abre a su detalle) y la compuerta con sus 5 condiciones y la firma del acta. Reemplaza la
        lista de anaqueles en curso de [ICR.M54], que ahora vive dentro del mapa (con «detenido»).
        En archivo propio: este detalle lo editan otros frentes.
      -->
      @if (progress()?.status === 'counting' && esTrece()) {
        <!-- ⭐ [ICR.13+13.O6.C3] Un 13+13 no se supervisa con el panel de dos vueltas: su «Atiende ahora» leería a
             los contadores que terminaron como si esperaran su recuento. Su estado vive en su panel. -->
        <p class="in-phase-acta" role="status">
          <i class="pi pi-sitemap" aria-hidden="true"></i>
          Este folio es un inventario 13+13: su avance y lo que detiene el acta están en su panel.
          <a [routerLink]="['/almacen/inventory/sessions', countId, 'trece']">Abrir el panel 13+13</a>
        </p>
      } @else if (progress()?.status === 'counting') {
        <app-inventory-supervisor-panel [countId]=countId />
        <!-- El siguiente paso de la fase, DESPUÉS del panel. [ICR.Z1.6] Un total no pasa a revisión sin el
             acta de ESTA vuelta (409 ACTA_DE_COBERTURA_SIN_FIRMAR aunque se fuerce): el botón no se ofrece y se
             dice por qué. Sin acta pendiente ni pasada completa, no hay nada que pintar aquí. -->
        @if (actaPendiente()) {
          <p class="in-phase-acta" role="status">
            <i class="pi pi-lock" aria-hidden="true"></i>
            Falta firmar el acta de la vuelta {{ progress()?.current_pass }}.
            <a href="#compuerta-del-folio" (click)="irACompuerta($event)">Ir a la compuerta</a>
          </p>
        } @else if (canAdvance()) {
          <div class="in-phase-next">
            <p-button [label]="advanceLabel()" icon="pi pi-arrow-right" size="small" [loading]="advancing()" (click)="advancePass()"></p-button>
          </div>
        }
      }
      <!--
        ⭐⭐ [ICR.UI.9] Edgar, prueba de campo 2-dic: «la interfaz del supervisor es bastante compleja y trae
        muchas cosas repetitivas, innecesarias o complejas». MIENTRAS SE CUENTA el supervisor sólo necesita
        el panel de arriba (qué atender, avance, mapa, su gente y la compuerta). El acta de corte, las
        jornadas (repiten «Tu gente»), la lista de productos, las notas y las acciones del folio se pliegan
        aquí; en revisión y al cerrar vuelven a estar abiertas como antes.
      -->
      <!--
        ⭐ [ICR.UI.17] Plegado SÓLO mientras se cuenta (ICR.UI.9). En los demás estados es la evidencia
        del folio y se ve sin clic (regla 6): antes era un plegable abierto con un título que listaba
        cuatro cosas. El cuerpo vive una vez, en la plantilla de abajo.
      -->
      @if (progress()?.status === 'counting') {
        <details class="in-mas-del-folio" (toggle)="alAbrirMas($event)">
          <summary class="in-mas-titulo">Productos, personal y acta de corte</summary>
          <ng-container *ngTemplateOutlet="cuerpoDelFolio" />
        </details>
      } @else {
        <div class="in-cuerpo">
          <ng-container *ngTemplateOutlet="cuerpoDelFolio" />
        </div>
      }
      </div>
      </div>

      <ng-template #cuerpoDelFolio>
      <!-- [ICR.UI.17] Un folio cancelado no tiene acta que imprimir ni firmar, ni corte que vigilar en Kepler. -->
      @if (progress()?.status !== 'cancelled') {
        <app-inventory-cut-act [countId]="countId" />
      }

      <!--
        [ICR.R3d] Lo que le pasó al folio: cada cambio de estado con cuándo, quién y por qué (lo anota la base
        en cada cambio), y abajo las notas del folio ([ICR.T0]: la descripción y cada avance forzado; en los
        folios de antes del historial, también la cancelación). Un solo plegable, con su conteo.
      -->
      @if (historial().length || notasDelFolio().length) {
        <details class="in-notas in-historial">
          <summary class="in-hist-titulo">Historial del folio: {{ resumenDelHistorial() }}</summary>
          @if (historial().length) {
            <ol class="in-hist">
              @for (h of historial(); track $index) {
                <li>
                  <span class="in-hist-cuando">{{ h.cuando }}</span>
                  <span class="in-hist-que">{{ h.que }}</span>
                  <span class="in-hist-quien">{{ h.quien }}</span>
                  @if (h.motivo) { <span class="in-hist-motivo">Motivo: {{ h.motivo }}</span> }
                </li>
              }
            </ol>
          }
          @if (!historialCompleto()) {
            <p class="in-hist-nota">Sin registro de los cambios anteriores.</p>
          }
          @if (notasDelFolio().length) {
            <h3 class="in-hist-h">Notas</h3>
            <ul class="in-hist-notas">
              @for (n of notasDelFolio(); track $index) { <li>{{ n }}</li> }
            </ul>
          }
        </details>
      }

      <!--
        [ICR.M38] CUALES faltan, no cuantos. Antes el 409 decia «faltan 12» y ahi terminaba:
        quien supervisa quedaba con el folio trabado y sin forma de saber cuales ni en que
        anaquel. Con 61 renglones se recorre a ojo; con los 2,143 de un conteo total, no.
      -->
      <!-- [ICR.T0] Si la fase cambió con el panel abierto (otro supervisor avanzó, o llegó una
           recarga), la lista ya no describe el folio: se cierra y se dice en una línea. -->
      @if (avisoFase()) {
        <p class="in-fase-cambio" role="status">{{ avisoFase() }}</p>
      }
      @if (faltantes().length) {
        <div class="in-faltantes">
          <b>Faltan {{ totalFaltantes() | number }} {{ esTotal() ? 'anaqueles por cerrar' : 'productos por contar' }} en la vuelta {{ faseDelPanel() }}</b>
          @if (totalFaltantes() > faltantes().length) {
            <span class="in-faltantes-tope"> — se listan los primeros {{ faltantes().length }}</span>
          }
          <ul>
            @for (f of faltantes(); track $index) {
              <li>
                @if (f.sku) {
                  <span class="in-faltantes-rack">{{ f.rack }}</span>
                  <b>{{ f.sku }}</b> {{ f.nombre }}
                } @else {
                  {{ f.nombre }}
                }
                @if ((f.tramos ?? 0) > 1) { <span class="in-faltantes-tope"> · en {{ f.tramos }} pasillos</span> }
              </li>
            }
          </ul>
          <div class="in-faltantes-acciones">
            <button pButton size="small" severity="secondary" (click)="avanzarIgual()"><span class="p-button-label">Avanzar igual</span></button>
            <button pButton size="small" [text]="true" severity="secondary" (click)="faltantes.set([])"><span class="p-button-label">Cerrar</span></button>
          </div>
        </div>
      }

      <!-- [CNT.1] QUE FALTA PARA PODER CERRAR, antes del boton y no despues del 409.
           Medido en prod: los 6 folios que existen estan CANCELADOS -- 18,845 renglones y 9
           contados. El coverage guard de reconcile() es correcto y de diseno (un no-contado no
           es un cero), pero solo se enteraba quien apretaba el boton al final. -->
      <!-- ⛔ [ICR.Z1.1] (auditoría visual, ronda 3) En un folio TOTAL mientras se cuenta, la compuerta del
           panel ya dice qué falta; la lista y su «Van X de Y contados · lo no contado no se toma como cero»
           eran otra cobertura (por producto) y además FALSO en un total: con el cuadre a cero lo que nadie
           encontró SÍ pasa a cero, después del recuento y del acta. Se dice en una línea. -->
      @if (esTrece() && progress()?.status === 'counting') {
        <!-- ⛔ [ICR.13+13.O5] Un 13+13 tiene UNA vuelta y nada pasa a cero solo: ni la frase del folio total
             («firma el acta de cada conteo… pasa a cero después del recuento») ni la lista de bloqueos de dos
             vueltas son ciertas aquí. Lo que detiene su acta lo dice su panel (la liga está arriba). -->
      } @else if (esTotal() && progress()?.status === 'counting') {
        <p class="in-bloqueos-pie in-total-cierre">Para cerrar: firma el acta de cada conteo; lo que nadie encontró pasa a cero después del recuento.</p>
      } @else if (!isTerminal() && progress(); as pr) {
        @if (pr.bloqueos?.length) {
          <div class="in-bloqueos">
            <b>Falta para poder cerrar este folio:</b>
            <ul>
              @for (b of pr.bloqueos; track b.code) {
                <li>{{ b.mensaje }}
                  <!-- [ICR.Z1.1] Cada bloqueo nuevo de D, con UNA acción que lleva a resolverlo. -->
                  @if (b.code === 'sin_causa') {
                    <button pButton type="button" size="small" [text]="true" (click)="verDiferencias()"><span class="p-button-label">Ver diferencias</span></button>
                  } @else if (b.code === 'sin_acta_de_cobertura') {
                    <span class="in-bloqueos-pie">Se firma en la compuerta, mientras se cuenta.</span>
                  }
                </li>
              }
            </ul>
            @if (pr.total && !esTotal()) {
              <span class="in-bloqueos-pie">
                Van {{ pr.counted_once | number }} de {{ pr.total | number }} contados
                ({{ pr.coverage_pct }}%). Un folio se cierra completo o se cancela: lo no contado
                no se toma como cero.
              </span>
            }
          </div>
        } @else if (pr.puede_reconciliar) {
          <p class="in-listo">Todo contado y resuelto: el folio se puede reconciliar.</p>
        }
      }

      <!-- [ICR.Z1.10] El cierre pidió la segunda firma: otra persona con la llave de reconciliar aprueba. -->
      @if (aprobacionRequerida(); as ap) {
        <div class="in-bloqueos" role="alert">
          <b>Falta la segunda firma del ajuste.</b> {{ ap }}
          <div class="in-faltantes-acciones">
            <button pButton type="button" size="small" [disabled]="aprobando()" (click)="aprobarAjuste()"><span class="p-button-label">Aprobar ajuste</span></button>
          </div>
        </div>
      }

      <!-- Acciones -->
      @if (!isTerminal()) {
        <div class="in-actions">
          <!--
            ⛔⛔ [ICR.M32] «Calcular discrepancias» es una puerta de UN SOLO SENTIDO y por eso
            no se ofrece mientras se cuenta. computeDiscrepancies termina, sin condicion, con
            status = 'review'; advancePass exige 'counting' y NINGUN endpoint del modulo
            devuelve un folio de 'review' a 'counting'. Un clic distraido durante la primera
            vuelta deja el folio sin segunda vuelta, y la unica salida medida es cancelarlo y
            reabrirlo. Ademas [ICR.M15] ya corre la comparacion sola al avanzar de fase, asi
            que durante el conteo este boton no aportaba nada y solo agregaba riesgo.
          -->
          <!-- ⛔ [ICR.13+13.O5] (D1) En un 13+13 tampoco: es una puerta del método anterior y el servidor contesta 409 FOLIO_13_13. -->
          @if (progress()?.status === 'review' && !esTrece()) {
            <button pButton size="small" severity="secondary" [loading]="computing()" (click)="compute()"><span class="p-button-icon p-button-icon-left pi pi-calculator" aria-hidden="true"></span><span class="p-button-label">Calcular discrepancias</span></button>
          }
          <!--
            ⛔⛔ [ICR.M53] «Equipos por pasillo» SE RETIRA de la vista. No es gusto: medido en
            prod el 2026-12-01, el servicio que lo alimenta lee commercial.warehouse_aisles,
            que tiene 4 filas en TODA la base y 0 en Yurecuaro -- o sea que en esta sucursal
            la pantalla nunca pudo armar un equipo. El trabajo YA se reparte solo, por otro
            mecanismo: la cola de anaqueles ([ICR.M8b]) sobre los 56 anaqueles reales. Dos
            repartidores para un reparto, y el que se ofrecia era el muerto (ADR-056).
          -->
          <!-- [ICR.13+13.O5] (revision a ciegas, H10) En un 13+13 tampoco: el cierre que hay detras pide el acta de cobertura, que en un 13+13 no se firma (siempre 409). -->
          @if (canReconcile() && !esTrece()) {
            <button pButton size="small" [loading]="reconciling()"
                    [disabled]="bloqueado()" [pTooltip]="bloqueoResumen()"
                    (click)="confirmReconcile()"><span class="p-button-icon p-button-icon-left pi pi-check-circle" aria-hidden="true"></span><span class="p-button-label">Reconciliar</span></button>
          }
          <!--
            ⛔⛔ [ICR.M53] CANCELAR no va al lado de Reconciliar. Edgar, 2026-12-01: «el boton
            de cancelar folio esta muy a la mano y puede causar error». Y se ve en los datos:
            11 de los 13 folios que existen estan CANCELADOS. Cancelar tira el trabajo de
            varias personas y no hay camino de vuelta.
            Von Restorff al reves: la destructiva no compite con la de todos los dias. Queda
            detras de una divulgacion, y el rotulo nombra el folio que se va a cancelar.
          -->
          @if (canReconcile()) {
            @if (!verRiesgo()) {
              <button pButton size="small" [text]="true" severity="secondary" (click)="verRiesgo.set(true)"><span class="p-button-label">Más acciones</span></button>
            } @else {
              <button pButton size="small" [text]="true" severity="danger" (click)="confirmCancel()"><span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span><span class="p-button-label">Cancelar folio {{ progress()?.folio }}</span></button>
            }
          }
        </div>
      }

      <!--
        ⛔⛔ [ICR.M53] El EQUIPO no se edita mientras se cuenta. Edgar, 2026-12-01: «el equipo
        ya no se deberia poder editar, o al menos no tenerlo en la vista principal para que
        el enfoque sea otro». Y hay una razon mas dura que el enfoque: quien esta asignado
        como contador de un folio ciego no puede ver el teorico ([ICR.M52]), asi que cambiar
        el equipo a media vuelta cambia quien ve que. Se decide al abrir, y se corrige con el
        folio detenido.
      -->
      @if (canAssign() && !isTerminal() && progress()?.status !== 'counting') {
        <div class="in-assign">
          <div class="in-assign-col">
            <label>Contadores asignados</label>
            <p-multiselect [options]="counterOpts()" [(ngModel)]="selCounters" optionLabel="label" optionValue="value"
                           placeholder="Todos (folio abierto)" [filter]="true" display="chip" styleClass="in-ms"
                           appendTo="body" scrollHeight="45vh" [panelStyle]="{ maxWidth: '92vw' }"
                           (onPanelHide)="saveAssign('counter')"></p-multiselect>
            <small>Si no asignas ninguno, cualquiera con permiso de contar puede contar este folio.</small>
          </div>
          <div class="in-assign-col">
            <label>Supervisores asignados</label>
            <p-multiselect [options]="supervisorOpts()" [(ngModel)]="selSupervisors" optionLabel="label" optionValue="value"
                           placeholder="Sin asignar" [filter]="true" display="chip" styleClass="in-ms"
                           appendTo="body" scrollHeight="45vh" [panelStyle]="{ maxWidth: '92vw' }"
                           (onPanelHide)="saveAssign('supervisor')"></p-multiselect>
            <small>Responsables de este inventario (informativo).</small>
          </div>
        </div>
      }

      <!-- Bitácora de interrupciones (integridad del conteo) -->
      @if (interruptions()?.events?.length) {
        <div class="in-interrupt">
          <div class="in-interrupt-head">
            <i class="pi pi-eye-slash"></i>
            <span>Interrupciones del conteo</span>
            <small>el contador salió de la app / bloqueó el celular durante el folio</small>
          </div>
          <div class="in-interrupt-users">
            @for (u of interruptions()?.by_user; track u.user_id) {
              <div class="in-interrupt-chip" [class.in-interrupt-chip-warn]="u.count >= 3 || u.max_seconds >= 120">
                <span class="in-interrupt-user">{{ u.username || 'Contador' }}</span>
                <span class="in-interrupt-stat">{{ u.count }} {{ u.count === 1 ? 'salida' : 'salidas' }} · {{ fmtDuration(u.total_seconds) }} total · máx {{ fmtDuration(u.max_seconds) }}</span>
              </div>
            }
          </div>
          <div class="in-interrupt-timeline">
            @for (e of interruptions()?.events?.slice(0, 12); track e.id) {
              <div class="in-interrupt-row">
                <span class="in-interrupt-when">{{ e.left_at | date:'dd/MM HH:mm:ss' }}</span>
                <span class="in-interrupt-who">{{ e.username || '—' }}</span>
                <span class="in-interrupt-dur">{{ fmtDuration(e.duration_seconds) }}</span>
              </div>
            }
            <!-- [ICR.UI.17] El tope se declara: se ven las 12 más recientes. -->
            @if ((interruptions()?.events?.length ?? 0) > 12) {
              <p class="in-interrupt-mas">Se ven las 12 más recientes de {{ interruptions()?.events?.length }}.</p>
            }
          </div>
        </div>
      }

      <!-- Control de personal: jornadas de conteo -->
      @if (sessions().length) {
        <div class="in-sessions">
          <h2 class="in-sessions-head">Jornadas de conteo</h2>
          <!--
            ⛔ [ICR.UI.17] Sin la columna «Unidades»: sumaba la cantidad de productos con unidades
            distintas (piezas de uno, cajas o kilos de otro) en una sola cifra que no se puede leer.
            Lo que sí se suma son los productos. El estado, en palabras y sin color (regla 9).
          -->
          <p-table [value]="sessions()" styleClass="p-datatable-sm surf-table surf-table--sticky">
            <ng-template #header>
              <tr>
                <th scope="col">Persona</th><th scope="col" class="in-num num">Vuelta</th><th scope="col">Inició</th><th scope="col">Terminó</th><th scope="col">Estado</th>
                <th scope="col" class="in-num num">Productos</th><th scope="col" class="in-num num">Salidas de la app</th>
              </tr>
            </ng-template>
            <ng-template #body let-s>
              <tr>
                <td>{{ s.nombre || s.username || '—' }}</td>
                <td class="in-num num">{{ s.pass }}</td>
                <td>{{ s.started_at | date:'dd/MM HH:mm' }}</td>
                <td>{{ s.finished_at ? (s.finished_at | date:'dd/MM HH:mm') : '—' }}</td>
                <td>{{ estadoDeJornada(s.status, isTerminal()) }}</td>
                <td class="in-num num">{{ s.items_counted | number }}</td>
                <td class="in-num num" [class.in-var-neg]="s.interruptions > 0">{{ s.interruptions }}{{ s.interrupt_seconds ? ' (' + fmtDuration(s.interrupt_seconds) + ')' : '' }}</td>
              </tr>
            </ng-template>
          </p-table>
        </div>
      }

      <!-- Filtro -->
      <div class="in-filter">
        <div class="in-filter-row">
          <p-selectbutton [options]="filterOptions" [(ngModel)]="filter" (onChange)="load()" optionLabel="label" optionValue="value" styleClass="sb-liquid"></p-selectbutton>
          <!--
            [IC.F5] La SALIDA al tope: esta busqueda pega contra el SERVIDOR y recorre el folio
            entero ANTES del corte de 2,000, asi que alcanza lo que la lista no muestra. Un
            filtro sobre las filas ya bajadas no podria, y es el error que parece lo mismo.
          -->
          <label class="sr-only" for="in-buscar">Buscar un artículo en todo el folio</label>
          <input id="in-buscar" pInputText type="search" class="in-buscar"
                 placeholder="Busca por nombre, código de barras o ubicación"
                 [ngModel]="busqueda()" (ngModelChange)="buscar($event)" />
          @if (busqueda()) {
            <!-- El COMPONENTE p-button, no la directiva: en PrimeNG 22 la directiva ignora label y el boton sale vacio. -->
            <p-button type="button" [text]="true" size="small" icon="pi pi-times" label="Limpiar" (onClick)="limpiarBusqueda()"></p-button>
          }
        </div>
        @if (busqueda()) {
          <p class="in-tope">
            <i class="pi pi-search" aria-hidden="true"></i>
            <span>
              <strong>{{ items().length | number }}</strong> de
              <strong>{{ totalDelFolio() | number }}</strong> artículos del folio coinciden.
              @if (listaTopada()) { <strong>Hay más de los que caben: afina la búsqueda.</strong> }
            </span>
          </p>
        } @else if (listaTopada()) {
          <!--
            [IC.F5] Cruce 1: si el encabezado dice N, la lista tiene que poder llegar a N.
            La consulta se topa en 2,000 y devuelve un arreglo pelado, sin total ni has_more:
            con 3,363 articulos el supervisor no veia 1,363 y NADA se lo decia. El tope sigue
            -bajar el folio entero en cada carga no es gratis-, pero ya no encierra: el
            buscador de arriba llega a cualquiera de los que no caben.
          -->
          <p class="in-tope">
            <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
            <span>
              Se muestran <strong>{{ items().length | number }}</strong> de
              <strong>{{ totalDelFolio() | number }}</strong> artículos:
              <strong>{{ totalDelFolio() - items().length | number }}</strong> no caben en esta
              lista. Para llegar a uno de esos, <strong>búscalo arriba</strong> por nombre o SKU.
            </span>
          </p>
        }
        @if (ubicacionesFaltantes() !== null) {
          <!--
            [IC.UB1] La columna «Ubic.» se ve vacia, y sin esto nadie sabe si es que el
            producto no tiene ubicacion o si la pantalla no la trae. Ademas lleva a donde
            se arregla, con el dato que lo justifica (Q.4: el numero que denuncia, navega).
          -->
          <p class="in-ubic">
            <i class="pi pi-map-marker" aria-hidden="true"></i>
            <span>
              <strong>{{ progress()?.located | number }}</strong> de
              <strong>{{ totalDelFolio() | number }}</strong> productos tienen ubicación.
              @if (ubicacionesFaltantes()! > 0) {
                <a routerLink="/almacen/ubicaciones/asignacion">Asignar las otras
                  {{ ubicacionesFaltantes() | number }}</a>.
              }
            </span>
          </p>
        }
        <!-- [ICR.UI.17] Regla 21: la cantidad dice su unidad. Cada renglón va en la unidad de Kepler de SU
             producto (no hay una sola); siempre que haya cantidades, no sólo cuando llega la ubicación. -->
        @if (!ciego()) {
          <p class="in-ubic">Cantidades en la unidad de Kepler de cada producto.</p>
        }
      </div>

      <!-- Tabla de items -->
      <p-table [value]="items()" [loading]="loading()" styleClass="p-datatable-sm surf-table" [scrollable]="true" scrollHeight="flex">
        <ng-template #header>
          <tr>
            <th scope="col">SKU</th><th scope="col">Producto</th><th scope="col">Ubicación</th>
            <!-- [ICR.Z1.6] Ciego mientras se cuenta: ni el teórico ni las vueltas (tampoco para el capitán). -->
            @if (!ciego()) {
              <th scope="col" class="in-num num">Teórico</th><th scope="col" class="in-num num">C1</th><th scope="col" class="in-num num">C2</th><th scope="col" class="in-num num">C3</th>
              <th scope="col" class="in-num num">Final</th><th scope="col" class="in-num num">Var.</th>
            }
            <th scope="col">Estado</th><th scope="col"><span class="sr-only">Acciones</span></th>
          </tr>
        </ng-template>
        <ng-template #body let-it>
          <tr [class.in-row-disc]="it.status === 'discrepancy'">
            <td class="in-mono">{{ it.sku || '—' }}</td>
            <td class="in-name">{{ it.product_name || '—' }}</td>
            <td class="in-mono">{{ it.location || '—' }}</td>
            <!--
              [IC.F14] Un SOLO formato para la misma cantidad. Postgres manda el numérico como
              texto con sus tres decimales ("5.000"), y en México eso se lee CINCO MIL — mientras
              el campo de captura de abajo escribe "999,999" con coma. Quien veía 5.000 arriba y
              tecleaba 5,000 abajo metía mil veces más. El pipe deja "5" y "999,999" en los dos
              lados, y conserva el decimal cuando de verdad lo hay (1.5 sigue siendo 1.5).
            -->
            @if (!ciego()) {
              <td class="in-num num">{{ it.expected_qty | number: '1.0-3' }}</td>
              <td class="in-num num">{{ (it.count_1 | number: '1.0-3') ?? '—' }}</td>
              <td class="in-num num">{{ (it.count_2 | number: '1.0-3') ?? '—' }}</td>
              <td class="in-num num">{{ (it.count_3 | number: '1.0-3') ?? '—' }}</td>
              <td class="in-num num"><b>{{ (it.final_qty | number: '1.0-3') ?? '—' }}</b></td>
              <td class="in-num num" [class.in-var-neg]="it.variance != null && +it.variance < 0" [class.in-var-pos]="it.variance != null && +it.variance > 0">
                {{ it.variance != null ? (+it.variance > 0 ? '+' : '') + (it.variance | number: '1.0-3') : '—' }}
              </td>
            }
            <td><p-tag [value]="itemStatusLabel(it.status)" [severity]="itemStatusSeverity(it.status)"></p-tag></td>
            <td>
              <!--
                [IC.F3] El botón aparece donde el servidor lo va a aceptar: en discrepancia, y
                en lo ya resuelto para poder CORREGIRLO. Antes salía desde el minuto cero,
                sobre artículos que nadie había contado, en un folio de conteo ciego.
              -->
              @if (!ciego() && !isTerminal() && (it.status === 'discrepancy' || it.status === 'resolved')) {
                <button pButton [text]="true" size="small" (click)="openResolve(it)"
                  [pTooltip]="it.status === 'resolved' ? 'Corregir' : 'Resolver'"><span class="p-button-icon p-button-icon-left pi pi-pencil" aria-hidden="true"></span></button>
              }
              <!-- [ICR.Z.A3] De dónde viene la diferencia (rastro de G), también con el folio cerrado. -->
              @if (!ciego() && (it.status === 'discrepancy' || it.status === 'resolved')) {
                <button pButton [text]="true" size="small" severity="secondary" (click)="abrirRastro(it)"
                  pTooltip="De dónde viene" [attr.aria-label]="'De dónde viene ' + (it.product_name || it.sku || 'el renglón')"><span class="p-button-icon p-button-icon-left pi pi-history" aria-hidden="true"></span></button>
              }
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage>
          <!--
            [IC.F17] Tres estados distintos, tres mensajes distintos. Antes los tres decían
            «Sin items para este filtro»: ante un 403 la tabla afirmaba que el folio estaba
            vacío mientras el encabezado publicaba «Sin contar 3,363».
          -->
          <tr>
            <td [attr.colspan]="ciego() ? 5 : 11" class="in-empty">
              @if (itemsFalla() === 'sin_permiso') {
                <span class="in-empty-ttl">No puedes ver los artículos de este folio.</span>
                <span class="in-empty-sub">Tu puesto no incluye el detalle del conteo. Pídeselo a quien lo supervisa.</span>
              } @else if (itemsFalla() === 'error') {
                <span class="in-empty-ttl">No se pudieron cargar los artículos.</span>
                <span class="in-empty-sub">No es que el folio esté vacío: la consulta falló. Vuelve a cargar.</span>
              } @else {
                Ningún artículo con este filtro.
              }
            </td>
          </tr>
        </ng-template>
      </p-table>
      </ng-template>

      <!-- [ICR.Z.A3] El rastro del renglón, sin perder la lista (side-peek). -->
      <app-side-peek [(open)]="rastroAbierto" [width]="520" title="De dónde viene" [subtitle]="rastroDe()?.product_name || rastroDe()?.sku || null">
        @if (rastroDe(); as r) { <app-inventory-trail [countId]="countId" [itemId]="r.id" /> }
      </app-side-peek>

      <!-- Dialog resolver -->
      <p-dialog [(visible)]="resolveVisible" header="Resolver diferencia" [modal]="true" [style]="{ width: '420px' }">
        @if (resolveItem()) {
          <div class="in-form">
            <p class="in-resolve-name">{{ resolveItem()?.product_name }}</p>
            <p class="in-resolve-meta">Teórico: <b>{{ resolveItem()?.expected_qty | number: '1.0-3' }}</b> · C1: {{ (resolveItem()?.count_1 | number: '1.0-3') ?? '—' }} · C2: {{ (resolveItem()?.count_2 | number: '1.0-3') ?? '—' }} · C3: {{ (resolveItem()?.count_3 | number: '1.0-3') ?? '—' }}</p>
            <!--
              [IC.F24] Si alguien conto en OTRA unidad, se dice aca y no en un tooltip: es el
              dato que decide si la diferencia es real o es una conversion. Las cifras de
              arriba ya estan normalizadas a la unidad del teorico; esto declara de donde salen.
            -->
            @if (unidadesDeclaradas().length) {
              <p class="in-resolve-unidad">
                <i class="pi pi-info-circle" aria-hidden="true"></i>
                <span>Se contó en {{ unidadesDeclaradas().join(' · ') }}; las cifras de arriba ya están convertidas.</span>
              </p>
            }
            <label>Cantidad física final, en la unidad de Kepler</label>
            <p-inputnumber appCantidadFisica [(ngModel)]="resolveQty" [min]="0" styleClass="in-w-full"></p-inputnumber>
            <label>Motivo de la varianza</label>
            <p-select [options]="reasonCodes()" optionLabel="label" optionValue="code" [(ngModel)]="resolveReason" placeholder="Clasificar (opcional)" [showClear]="true" appendTo="body" styleClass="in-w-full"></p-select>
            <label>Nota (detalle libre)</label>
            <input pInputText [(ngModel)]="resolveNotes" class="in-w-full" placeholder="Opcional" />
          </div>
        }
        <ng-template #footer>
          <button pButton [text]="true" severity="secondary" (click)="resolveVisible.set(false)"><span class="p-button-label">Cancelar</span></button>
          <button pButton [loading]="resolving()" [disabled]="resolveQty() === null" (click)="saveResolve()"><span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">Guardar cantidad</span></button>
        </ng-template>
      </p-dialog>

      <!--
        [ICR.T0] UN solo dialogo para las dos decisiones que saltan una regla: avanzar con
        productos sin contar y cancelar el folio. Antes cada una era un confirm de si/no y el
        servidor no recibia ningun porque. Lo unico que la persona escribe es el motivo; quien,
        cuando y en que anaqueles faltaban lo anota el servidor solo. Foco en el campo al abrir,
        Enter confirma, Esc cierra; el boton se apaga hasta que el motivo alcanza.
        La destructiva (cancelar) va en rojo; avanzar no destruye nada y va como primaria.
      -->
      <p-dialog [visible]="motivoModo() !== null" (visibleChange)="$event || cerrarMotivo()"
                [header]="motivoModo() === 'cancelar' ? 'Cancelar folio ' + (progress()?.folio || '') : 'Avanzar con productos sin contar'"
                [modal]="true" [style]="{ width: '30rem' }" (onShow)="motivoInput.focus()">
        <div class="in-form">
          <p class="in-motivo-efecto">
            @if (motivoModo() === 'cancelar') {
              Se descarta el conteo de todo el equipo. No se ajusta ninguna existencia y no hay forma de reabrirlo.
            } @else {
              <!-- ⛔ [ICR.UI.17] Verificado contra el servidor: un no-contado no se «resuelve» (resolveItem lo
                   rechaza: hay que contarlo), y en un total lo que falta son anaqueles, no productos. -->
              @if (esTotal()) {
                Quedan {{ totalFaltantes() | number }} anaqueles sin cerrar. Lo que nadie encontró pasa a cero después del recuento.
              } @else {
                Quedan {{ totalFaltantes() | number }} productos sin contar. No se toman como cero: hay que contarlos antes de reconciliar.
              }
            }
          </p>
          <label for="in-motivo">Motivo</label>
          <input #motivoInput id="in-motivo" pInputText class="in-w-full" maxlength="500" autocomplete="off"
                 enterkeyhint="done" aria-describedby="in-motivo-pie"
                 [ngModel]="motivoTexto()" (ngModelChange)="motivoTexto.set($event)"
                 (keydown.enter)="confirmarMotivo()" />
          <small id="in-motivo-pie" class="in-motivo-pie">
            @if (faltanMotivo() > 0) { Faltan {{ faltanMotivo() }} caracteres. }
            Tu nombre y la hora se anotan solos. Enter confirma.
          </small>
        </div>
        <ng-template #footer>
          <button pButton [text]="true" severity="secondary" (click)="cerrarMotivo()"><span class="p-button-label">{{ motivoModo() === 'cancelar' ? 'No cancelar' : 'Mejor los cuento' }}</span></button>
          <button pButton [severity]="motivoModo() === 'cancelar' ? 'danger' : 'primary'"
                  [loading]="advancing() || cancelling()" [disabled]="faltanMotivo() > 0 || advancing() || cancelling()"
                  (click)="confirmarMotivo()">
            <span class="p-button-icon p-button-icon-left pi" [class.pi-times]="motivoModo() === 'cancelar'" [class.pi-arrow-right]="motivoModo() !== 'cancelar'" aria-hidden="true"></span>
            <span class="p-button-label">{{ motivoModo() === 'cancelar' ? 'Cancelar folio' : 'Avanzar igual' }}</span>
          </button>
        </ng-template>
      </p-dialog>
    </div>
  `,
  styles: [`
    /* [ICR.UI.12] Encabezado de UN renglón mientras se cuenta: folio, estado y acciones en la misma línea. */
    .in-head--compacto { flex-direction: row; align-items: center; flex-wrap: wrap; gap: .5rem 1rem; padding-bottom: .5rem; margin-bottom: .5rem; }
    .in-head--compacto .surf-page-head-text { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; }
    .in-head--compacto h1 { font-size: var(--fs-xl, 1.4rem); margin: 0; line-height: 1.2; }
    .in-head--compacto .surf-page-sub { margin: 0; display: inline-flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
    /* [ICR.UI.9] Lo que no es del supervisor mientras se cuenta, plegado: un toque para abrirlo. */
    .in-mas-del-folio { margin-top: 1rem; border-top: 1px solid var(--border); padding-top: .5rem; }
    .in-mas-titulo { min-height: 48px; display: flex; align-items: center; gap: .5rem; cursor: pointer;
      font-weight: 600; color: var(--text-muted); list-style: revert; }
    .in-mas-del-folio[open] > .in-mas-titulo { color: var(--text); margin-bottom: .5rem; }
    /* [CNT.1] Lo que falta para cerrar va ARRIBA del boton y se ve: no es una nota al pie. */
    /*
      [ICR.M32] El texto que dice QUE FALTA PARA CERRAR era el menos legible de la pantalla:
      medido sobre lo pintado, 1.95:1 contra el piso de 4.5. --warn-fg es un color de RELLENO
      (2.15:1 sobre blanco) y acá bajaba aun mas por el fondo tenido. Para texto va
      --warn-soft-fg, que es lo que el aviso de tope de este MISMO archivo ya usaba, con su
      comentario explicandolo: la leccion estaba escrita y no se habia aplicado al bloque de
      al lado. El borde y el fondo si se quedan con --warn-fg: ahi es relleno, no texto.
    */
    .in-bloqueos {
      font-size: var(--fs-sm); color: var(--warn-soft-fg); margin: 0 0 1rem;
      padding: .55rem .8rem; border-left: 3px solid var(--warn-fg);
      background: color-mix(in srgb, var(--warn-fg) 7%, transparent); border-radius: 4px;
      line-height: 1.5; max-width: 90ch;
    }
    .in-bloqueos ul { margin: .25rem 0 .25rem 1.1rem; padding: 0; }
    /*
      [ICR.M38] La lista de lo que falta contar. Usa --warn-soft-fg como texto por la misma
      razon que .in-bloqueos: el -fg pelado es color de relleno y da 1.95:1 sobre este fondo.
      El anaquel va primero y en monoespaciada porque es el dato con el que alguien CAMINA.
    */
    .in-faltantes {
      font-size: var(--fs-sm); color: var(--warn-soft-fg); margin: 0 0 1rem;
      padding: .55rem .8rem; border-left: 3px solid var(--warn-fg);
      background: color-mix(in srgb, var(--warn-fg) 7%, transparent); border-radius: 4px;
      line-height: 1.5; max-width: 90ch;
    }
    .in-faltantes ul { margin: .4rem 0; padding: 0 0 0 .2rem; list-style: none; }
    .in-faltantes li { padding: .15rem 0; }
    .in-faltantes-rack { display: inline-block; min-width: 5.5rem; font-family: var(--font-mono, monospace); font-weight: 700; }
    .in-faltantes-tope { font-size: var(--fs-xs); }
    .in-fase-cambio { margin: 0 0 1rem; font-size: var(--fs-sm); color: var(--text-muted); }
    .in-prueba-nota { margin-left: var(--sp-2); font-size: var(--fs-sm); color: var(--text-muted); }
    .in-faltantes-acciones { display: flex; gap: .5rem; margin-top: .5rem; }
    .in-bloqueos-pie { display: block; color: var(--fg-3); margin-top: .25rem; }
    .in-listo { font-size: var(--fs-xs); color: var(--ok-fg); margin: 0 0 1rem; }
    .in-head-actions { display: flex; gap: .5rem; align-items: center; }
    .in-live { display: inline-flex; align-items: center; gap: .35rem; font-size: .7rem; font-weight: 700; letter-spacing: .05em; color: var(--ok-fg); padding: .2rem .5rem; border-radius: 99px; background: color-mix(in srgb, var(--ok-fg) 14%, transparent); }
    .in-live-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--ok-fg); animation: in-pulse 1.4s ease-in-out infinite; }
    @keyframes in-pulse { 0%,100% { opacity: 1; } 50% { opacity: .3; } }
    app-metric-strip { display:block; margin-bottom: 1.25rem; }
    /* [ICR.M54] El trabajo del folio. Jerarquia por tamano y contraste, no por color. */
    .in-racks { border: 1px solid var(--border-color, #E4E4E7); border-radius: var(--radius-md, .5rem); padding: .75rem; margin-bottom: 1rem; }
    .in-racks-head { display: flex; align-items: baseline; justify-content: space-between; gap: .75rem; flex-wrap: wrap; margin-bottom: .5rem; }
    .in-racks-title { font-weight: 600; display: inline-flex; align-items: center; gap: .4rem; }
    .in-racks-title i { color: var(--action, #ea580c); }
    .in-racks-resumen { font-size: var(--fs-sm, .85rem); color: var(--text-muted, #52525B); font-variant-numeric: tabular-nums; }
    .in-racks-aviso { font-size: var(--fs-sm, .85rem); color: var(--text-muted, #52525B); margin: .25rem 0 0; }
    .in-racks-list { list-style: none; margin: 0; padding: 0; }
    .in-racks-row { display: flex; align-items: center; gap: .75rem; padding: .45rem .25rem; border-top: 1px solid var(--border-color, #E4E4E7); flex-wrap: wrap; }
    .in-racks-code { font-family: var(--font-mono, monospace); font-weight: 700; min-width: 5ch; }
    .in-racks-quien { flex: 1; min-width: 8rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .in-racks-prod, .in-racks-silencio { font-size: var(--fs-sm, .85rem); color: var(--text-muted, #52525B); font-variant-numeric: tabular-nums; }
    /* El unico color del bloque, y marca una sola cosa: alguien detenido. Nunca va solo: la palabra lo dice. */
    .in-racks-detenido .in-racks-silencio { color: var(--warn-soft-fg, #92400E); font-weight: 600; }
    .in-actions { display: flex; gap: .5rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .in-assign { display: flex; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem; padding: .85rem 1rem; background: var(--card-bg); border: 1px solid var(--surface-200,#e7e5e4); border-radius: 12px; }
    .in-assign-col { flex: 1; min-width: 240px; display: flex; flex-direction: column; gap: .3rem; }
    .in-assign-col label { font-size: .8rem; font-weight: 600; color: var(--text-muted,#78716c); }
    .in-assign-col small { color: var(--text-muted,#78716c); }
    :host ::ng-deep .in-ms { width: 100%; }
    .in-filter { margin-bottom: .75rem; }
    /*
      [IC.F5] El buscador vive al lado del filtro, que es donde la persona decide que mira.
      Se estira para que quepa el placeholder entero y baja solo en pantalla angosta.
    */
    .in-filter-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
    .in-buscar { flex: 1 1 22rem; min-width: 14rem; }
    /* [IC.UB1] Es un hecho de cobertura, no una alarma: va en texto secundario. */
    .in-ubic {
      margin: var(--sp-2) 0 0; display: flex; gap: var(--sp-2); align-items: baseline;
      color: var(--text-muted); font-size: var(--fs-sm);
    }
    .in-mono { font-family: var(--font-mono, monospace); }
    .in-name { min-width: 14rem; }
    .in-num { text-align: right; font-variant-numeric: tabular-nums; }
    .in-var-neg { color: var(--bad-fg); font-weight: 600; }
    .in-var-pos { font-weight: 600; }
    .in-row-disc { background: color-mix(in srgb, var(--orange-500, #f97316) 8%, transparent); }
    .in-empty { text-align: center; padding: 2rem; color: var(--text-muted); }
    /*
      [IC.F17] El motivo va VISIBLE, no en un tooltip: sin mouse no existe, y es justo el dato
      que distingue «el folio está vacío» de «no tienes permiso».
      (Sin acentos graves acá adentro: parten el template literal de styles. Séptima vez.)
    */
    /*
      [IC.F5] El aviso de tope. Va pegado al filtro, que es donde la persona decide qué mira,
      y usa el ambar de aviso en su variante de TEXTO (--warn-soft-fg): el -fg suelto da 2.15:1
      sobre blanco y no pasa AA.
    */
    .in-tope {
      margin: var(--sp-2) 0 0; display: flex; gap: var(--sp-2); align-items: baseline;
      color: var(--warn-soft-fg); font-size: var(--fs-sm);
    }
    .in-empty-ttl { display: block; color: var(--text-main); font-weight: 600; }
    .in-empty-sub { display: block; margin-top: var(--sp-1); color: var(--text-muted); }
    .in-form { display: flex; flex-direction: column; gap: .4rem; }
    .in-form label { font-size: .8rem; font-weight: 600; color: var(--text-muted, #78716c); margin-top: .6rem; }
    :host ::ng-deep .in-w-full { width: 100%; }
    .in-resolve-name { font-weight: 600; margin: 0; }
    .in-resolve-meta { color: var(--text-muted, #78716c); font-size: .85rem; margin: .25rem 0 0; }
    /* [ICR.T0] Diálogo del motivo: la consecuencia es lo primario; el pie, terciario. */
    .in-motivo-efecto { margin: 0; font-size: var(--fs-sm); color: var(--text-main); line-height: 1.5; }
    .in-motivo-pie { font-size: var(--fs-xs); color: var(--text-muted); }
    /* [IC.F24] Es una aclaracion del dato, no una alarma: texto secundario con su icono. */
    .in-resolve-unidad {
      margin: var(--sp-1) 0 0; display: flex; gap: var(--sp-2); align-items: baseline;
      color: var(--text-muted, #78716c); font-size: var(--fs-sm);
    }
    .in-interrupt { background: var(--card-bg); border: 1px solid var(--surface-200,#e7e5e4); border-radius: 12px; padding: .85rem 1rem; margin-bottom: 1rem; }
    .in-interrupt-head { display: flex; align-items: center; gap: .5rem; font-weight: 600; margin-bottom: .6rem; }
    .in-interrupt-head i { color: var(--orange-500,#f97316); }
    .in-interrupt-head small { font-weight: 400; color: var(--text-muted,#78716c); margin-left: auto; }
    .in-interrupt-users { display: flex; flex-wrap: wrap; gap: .5rem; margin-bottom: .6rem; }
    .in-interrupt-chip { display: flex; flex-direction: column; padding: .4rem .7rem; border-radius: 10px; background: var(--surface-100,#f5f5f4); }
    .in-interrupt-chip-warn { background: color-mix(in srgb, var(--orange-500,#f97316) 14%, transparent); }
    .in-interrupt-user { font-weight: 600; font-size: .85rem; }
    .in-interrupt-stat { font-size: var(--fs-xs); color: var(--text-muted,#78716c); font-variant-numeric: tabular-nums; }
    .in-interrupt-timeline { display: flex; flex-direction: column; }
    .in-interrupt-row { display: flex; gap: .75rem; padding: .3rem .15rem; border-top: 1px solid var(--surface-100,#f5f5f4); font-size: .8rem; }
    .in-interrupt-when { font-variant-numeric: tabular-nums; color: var(--text-muted,#78716c); min-width: 110px; }
    .in-interrupt-who { flex: 1; }
    .in-interrupt-dur { font-weight: 600; font-variant-numeric: tabular-nums; }
    .in-interrupt-mas { margin: var(--sp-1) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .in-phase { display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; padding: .7rem 1rem; margin-bottom: 1rem; border-radius: 12px; background: color-mix(in srgb, var(--action,#ea580c) 9%, transparent); }
    .in-phase-info { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; }
    .in-phase-badge { font-weight: 700; background: var(--action,#ea580c); color: #fff; padding: .15rem .6rem; border-radius: 99px; font-size: .8rem; }
    .in-phase-label { font-weight: 600; }
    .in-phase-cov { color: var(--text-muted,#78716c); font-variant-numeric: tabular-nums; }
    .in-phase-hint { color: var(--text-muted,#78716c); }
    .in-phase-acta { display: inline-flex; align-items: center; gap: var(--sp-2); color: var(--text-main); }
    .in-phase-acta a { font-weight: 600; }
    .in-phase-next { display: flex; justify-content: flex-end; margin: var(--sp-3) 0; }
    .in-sessions { margin-bottom: 1rem; }
    .in-sessions-head { font-size: var(--fs-body); font-weight: 600; margin: 0 0 var(--sp-2); }
    /* [ICR.UI.17] Encabezado del detalle: sucursal y cuándo, en texto; el estado en su etiqueta. */
    .in-suc { font-weight: 600; color: var(--text-main); }
    .in-cuando { color: var(--text-muted); font-size: var(--fs-sm); }
    .in-motivo-cancel { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-main); max-width: 90ch; }
    .in-cuerpo { margin-top: var(--sp-4); }
    /* [ICR.R3d] El historial del folio: una lista que se lee en el teléfono, sin tabla. */
    .in-historial { margin: var(--sp-4) 0; }
    .in-hist-titulo { min-height: 44px; display: flex; align-items: center; cursor: pointer; font-weight: 600;
      color: var(--text-muted); list-style: revert; }
    .in-historial[open] > .in-hist-titulo { color: var(--text-main); }
    .in-hist, .in-hist-notas { margin: 0; padding-left: var(--sp-5); display: grid; gap: var(--sp-2); font-size: var(--fs-sm); }
    .in-hist li { display: flex; flex-wrap: wrap; column-gap: var(--sp-2); }
    .in-hist-cuando { color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .in-hist-que { font-weight: 600; color: var(--text-main); }
    .in-hist-quien { color: var(--text-muted); }
    .in-hist-motivo { flex-basis: 100%; color: var(--text-main); max-width: 90ch; }
    .in-hist-nota { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .in-hist-h { font-size: var(--fs-sm); font-weight: 600; margin: var(--sp-4) 0 var(--sp-2); }

    /* Feed en vivo (#1) — productos apareciendo uno a uno. Lateral sticky en
       laptop (≥1100px), tarjeta colapsable arriba en móvil/tablet. */
    .in-body { display: grid; grid-template-columns: 1fr; gap: 1.25rem; align-items: start; }
    @media (min-width: 68.75rem) {
      .in-body-live { grid-template-columns: 1fr minmax(300px, 360px); }
      .in-body-live .in-main { grid-column: 1; grid-row: 1; }
      .in-body-live .in-live-rail { grid-column: 2; grid-row: 1; position: sticky; top: 1rem; }
    }
    .in-main { min-width: 0; }
    .in-live-rail { background: var(--card-bg, #fff); border: 1px solid var(--border-color, #E4E4E7); border-radius: var(--r-lg, 16px); overflow: hidden; }
    .in-live-head { display: flex; align-items: center; gap: .5rem; padding: .5rem .4rem .5rem .75rem; border-bottom: 1px solid var(--border-color, #E4E4E7); }
    .in-live-title { display: inline-flex; align-items: center; gap: .4rem; font-weight: 700; font-size: .9rem; color: var(--text-main, #09090B); }
    .in-live-title i { color: var(--action, #f05a28); }
    .in-live-count { font-family: var(--font-mono, monospace); font-variant-numeric: tabular-nums; font-size: var(--fs-xs); font-weight: 700; color: var(--action, #f05a28); background: color-mix(in srgb, var(--action, #f05a28) 12%, transparent); padding: .05rem .45rem; border-radius: var(--r-pill, 999px); }
    .in-live-toggle { margin-left: auto; }
    .in-live-body { max-height: 60vh; overflow-y: auto; }
    @media (max-width: 68.7488rem) { .in-live-body { max-height: 38vh; } }
    .in-live-row { display: flex; align-items: center; gap: .6rem; padding: .55rem .75rem; border-bottom: 1px solid var(--border-color, #E4E4E7); animation: in-live-in .25s var(--ease-out, ease); }
    .in-live-row:last-child { border-bottom: none; }
    .in-live-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .in-live-prod { font-weight: 600; font-size: .85rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text-main, #09090B); }
    .in-live-meta { font-size: .72rem; color: var(--text-muted, #52525B); }
    .in-live-qty { font-family: var(--font-mono, monospace); font-variant-numeric: tabular-nums; font-weight: 700; font-size: 1rem; color: var(--text-main, #09090B); }
    .in-live-empty { padding: 1.5rem .75rem; text-align: center; color: var(--text-muted, #52525B); font-size: .85rem; }
    @keyframes in-live-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) { .in-live-row { animation: none; } }
  `],
})
export class ComercialInventorySessionDetailComponent {
  private readonly svc = inject(ComercialService);
  private readonly gateApi = inject(InventoryGateApi);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);
  private readonly route = inject(ActivatedRoute);
  /** `[ICR.M28]` Para mandar al contador a SU pantalla en vez de dibujarle la del supervisor. */
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly monitor = inject(InventoryMonitorSocketService);

  live = this.monitor.connected;

  // Feed en vivo: conteos apilados al instante (uno a uno) para el supervisor.
  liveFeed = signal<LiveCountEntry[]>([]);
  feedCollapsed = signal(false);
  private feedSeq = 0;

  countId = this.route.snapshot.paramMap.get('id')!;
  progress = signal<InventorySupervisorProgress | null>(null);

  /**
   * ⛔⛔ `[IC.F18]` **Por qué el avance no está, cuando no está.** `null` = se pudo leer.
   *
   * Hasta el 2026-11-26 los KPIs hacían `?? 0` y un **403 se publicaba como CEROS**: a quien sólo
   * tiene `VER` —prevención, cuyo oficio ES el descuadre— la pantalla le mostraba «Cobertura 0.0 %
   * · Contados 0/0 · Sin contar 0 · Discrepancias 0 · Valor en riesgo $0» sobre un folio con
   * **3,363 artículos sin contar**. Eso no se lee como «no tengo permiso»: se lee como
   * **inventario contado y cuadrado**. Medido en vivo (`inventario-fisico.md` §9d, F18).
   *
   * Es la regla 11 del proyecto y el ADR-056: lo que no se pudo medir **se declara**, nunca se
   * dibuja como cero ni como verde.
   */
  avanceFalla = signal<'sin_permiso' | 'error' | null>(null);
  /** Lo mismo para la tabla de artículos (`[IC.F17]`): vacío ≠ sin permiso ≠ error. */
  itemsFalla = signal<'sin_permiso' | 'error' | null>(null);

  readonly kpiItems = computed<MetricStripItem[]>(() => {
    const p = this.progress();
    const falla = this.avanceFalla();
    // ⛔ Sin dato NO es cero. `no_medido` además inhabilita el tono, así que no queda un
    // indicador en verde ni en rojo afirmando algo que nadie midió.
    if (falla || !p) {
      const nota = falla === 'sin_permiso'
        ? 'No tienes permiso para ver el avance de este folio. Pídeselo a quien lo supervisa.'
        : 'No se pudo leer el avance. Vuelve a cargar.';
      return ['Contados', 'Sin contar', 'Discrepancias', 'Valor en riesgo a costo sin IVA'].map(
        (label): MetricStripItem => ({
          label, value: '—', format: 'text', state: 'no_medido', stateNote: nota,
        }),
      );
    }
    /*
      ⛔⛔ `[ICR.M32]` **Esta tira decía 100 % justo cuando faltaba la mitad del trabajo.**

      Medido el 2026-12-01 simulando la segunda vuelta de un folio ciego: publicaba
      «COBERTURA 100.0 % · CONTADOS 61/61 · SIN CONTAR 0», y lo único que la contradecía eran
      catorce píxeles grises que decían «0 % cubierto».

      La causa: `coverage_pct` y `uncounted` del servidor miran **sólo `count_1`**. Entrar a la
      fase 2 exige, por definición, tener los 61 primeros conteos — así que la tira marca el
      100 % exactamente en el momento en que arranca la mitad que falta.

      ⭐ Es el MISMO defecto que `[ICR.M23]` arregló en la lista de folios y que nunca se portó
      acá. Dos pantallas del mismo hecho con universos distintos: la lista decía «0 / 122» del
      folio que el detalle llamaba «0/61», y ninguna declaraba que contaban cosas distintas.
      Quien supervisa lee esta tira para decidir si el conteo puede cerrar.

      El servidor ya manda lo que hace falta (`counted_pass`, `current_pass`,
      `blind_double_count`); sólo había que usarlo.
    */
    const vueltas = p.blind_double_count ? 2 : 1;
    const vuelta = Number(p.current_pass) || 1;
    // ⛔ (integración, 2-dic) Sin dato es «—», nunca 0 (auditoría de diseño).
    const sinDato = (label: string): MetricStripItem => ({ label, value: '—', format: 'text', state: 'no_medido', stateNote: 'El servidor no mandó este dato.' });
    if (p.total == null || p.counted_once == null) return [sinDato('Contados'), sinDato('Sin contar')];
    const total = p.total;
    const trabajoTotal = total * vueltas;
    // Lo hecho = la primera vuelta entera + lo que lleve la segunda (si ya arrancó). Sin
    // `counted_pass` (deploy viejo) en la vuelta 2, lo de esa vuelta no se sabe: se toma lo de la 1.
    const hechoEstaVuelta = p.counted_pass != null ? p.counted_pass : vuelta >= 2 ? 0 : p.counted_once;
    const trabajoHecho = p.counted_once + (vuelta >= 2 ? hechoEstaVuelta : 0);
    const faltanEstaVuelta = Math.max(0, total - hechoEstaVuelta);
    const sufijo = vueltas === 2 ? ` (vuelta ${vuelta} de 2)` : '';

    /*
      ⛔ (integración, 2-dic; auditoría de diseño) UNA cobertura por página: la de «Ubicaciones
      cerradas» del panel del supervisor (la que firma el acta). El «Cobertura %» de aquí y el
      «N % cubierto» de la fase eran otras dos, de otro universo (productos), y se quitaron.
    */
    const items: MetricStripItem[] = [
      {
        label: 'Contados',
        value: `${trabajoHecho}/${trabajoTotal}`,
        format: 'text',
        stateNote: vueltas === 2 ? 'Productos, sobre las dos vueltas del conteo ciego.' : 'Productos del folio.',
      },
      {
        // ⛔ «Sin contar» es de la VUELTA EN CURSO: es lo que le falta a la gente hoy, no lo
        // que le faltó a la primera vuelta —que en la segunda es siempre cero y por eso mentía—.
        label: `Sin contar${sufijo}`,
        value: faltanEstaVuelta,
        tone: faltanEstaVuelta > 0 && !this.isTerminal() ? 'bad' : 'default',
      },
    ];
    // ⛔ [ICR.Z1.6] Ciego mientras se cuenta: ni discrepancias ni valor (delatan el teórico).
    if (this.ciego()) return items;
    // ⛔ [ICR.UI.17] Antes de revisión el servidor manda 0 porque NADIE calculó: «Discrepancias 0 · $0»
    // se leía como un folio cuadrado. Sin calcular es «—» (regla 19), y un cancelado no llegó a cerrar.
    if (!discrepanciasCalculadas(p.status)) {
      const nota = p.status === 'cancelled' ? 'El folio se canceló.' : 'Se calculan al pasar a revisión.';
      const sinCalcular = (label: string): MetricStripItem => ({ label, value: '—', format: 'text', state: 'no_medido', stateNote: nota });
      items.push(sinCalcular('Discrepancias'), sinCalcular('Valor en riesgo a costo sin IVA'));
      return items;
    }
    const sinCosto = Number(p.resolved_sin_costo) || 0;
    // ⛔ [ICR.UI.17] (revisión con ojos nuevos) El servidor sólo suma lo RESUELTO: con discrepancias
    // abiertas, «$0» no es el riesgo del folio. Se dice de qué universo es.
    const abiertas = Number(p.discrepancies) || 0;
    const subValor = [
      abiertas > 0 ? `sólo lo resuelto; faltan ${abiertas}` : '',
      sinCosto > 0 ? `${sinCosto} sin costo: no suman` : '',
    ].filter(Boolean).join(' · ');
    items.push(
      p.discrepancies == null
        ? sinDato('Discrepancias')
        : { label: 'Discrepancias', value: p.discrepancies, tone: p.discrepancies > 0 ? 'warn' : 'default' },
      p.value_at_variance == null
        ? sinDato('Valor en riesgo a costo sin IVA')
        : {
          label: 'Valor en riesgo a costo sin IVA', value: +p.value_at_variance, format: 'currency',
          // [ICR.UI.17] Lo que no tiene costo suma $0 en el servidor: se dice cuántos son.
          ...(subValor ? { sub: subValor } : {}),
        },
    );
    return items;
  });
  /**
   * ⛔ `[ICR.Z1.6]` **Ceguera del conteo** (auditoría de diseño, 2-dic): mientras se cuenta —o sin
   * saber aún el estado— esta pantalla no muestra cantidades (teórico, vueltas, final, diferencia,
   * discrepancias, valor ni la cantidad del feed), tampoco al capitán. Se ven en revisión.
   */
  readonly ciego = computed(() => esCiego(this.progress()?.status));
  /** `[ICR.13+13.O6.C3]` El folio es un 13+13: su supervisión vive en `/trece`, no en el panel de dos vueltas. */
  readonly esTrece = computed(() => this.progress()?.method === METODO_13_13);
  /** `[ICR.Z1.1]` Folio total: cierra con cuadre a cero (`type = 'full'`, lo dice el servidor en `getProgress`). */
  readonly esTotal = computed(() => this.progress()?.type === 'full');
  /**
   * `[ICR.UI.17]` La sucursal del folio, por NOMBRE (regla 17). Si el resolvedor no conoce el código,
   * manda el nombre del catálogo; sin ninguno de los dos (deploy viejo), no se pinta nada.
   */
  readonly sucursal = computed<string | null>(() => {
    const p = this.progress();
    if (!p?.warehouse_code) return p?.warehouse_name || null;
    const n = warehouseName(p.warehouse_code);
    return n !== p.warehouse_code ? n : (p.warehouse_name || n);
  });
  /**
   * `[ICR.UI.17]` Quién canceló, cuándo y por qué. ⭐ `[ICR.R3d]` Del historial de estados; si el folio es de
   * antes del historial (11-dic-2026), de la nota que escribía el servidor (D28: sin relleno).
   */
  readonly cancelacion = computed(() => {
    const p = this.progress();
    if (p?.status !== 'cancelled') return null;
    return cancelacionDelHistorial(p.historial) ?? cancelacionDelFolio(p.notes);
  });
  /** `[ICR.R3d]` Los cambios de estado del folio en palabras, viejo → nuevo. */
  readonly historial = computed(() => renglonesDelHistorial(this.progress()?.historial));
  /** `[ICR.R3d]` Sólo se declara incompleto lo que el servidor dice incompleto (un deploy viejo no manda nada). */
  readonly historialCompleto = computed(() => this.progress()?.historial_completo !== false);
  readonly resumenDelHistorial = computed(() => {
    const c = this.historial().length;
    const n = this.notasDelFolio().length;
    return [c ? `${c} ${c === 1 ? 'cambio' : 'cambios'}` : '', n ? `${n} ${n === 1 ? 'nota' : 'notas'}` : '']
      .filter(Boolean).join(' · ');
  });
  readonly estadoDeJornada = estadoDeJornada;
  items = signal<InventoryCountItem[]>([]);

  /**
   * ⛔ `[IC.F5]` **El tope de la lista se DECLARA.** `listItems` corta en 2,000 y devuelve un
   * arreglo pelado —sin `total` ni `has_more`—, así que el front no podía avisarlo ni queriendo.
   * Medido el 2026-11-25 en `INV-2026-00010`: **2,000 de 3,363**, y como la consulta ordena
   * `discrepancy → pending → el resto` y después por nombre, lo que quedaba afuera era **todo el
   * final del alfabeto** y **los artículos ya resueltos** (eso era `F6`: no se excluían, se
   * caían por el tope — los dos son el mismo defecto).
   *
   * ⭐ No hace falta cambiar el contrato para decir la verdad: el total ya viene en `progress`.
   * El tope exacto de 2,000 es inequívoco, porque es el `limit` del servicio.
   */
  readonly TOPE_LISTA = 2000;

  /**
   * ⛔⛔ `[IC.UB1]` **La columna «Ubic.» mostraba una constante.**
   *
   * Medido en prod el 2026-11-27: `public.products.location` tiene **un solo valor distinto**
   * en los 11,816 productos que la traen, la cadena `Z000`, y el folio la copiaba al abrir —
   * **3,005 de los 3,364 artículos de `INV-2026-00010`** la decían. Una columna llena, con
   * cara de dato, que no ubicaba nada.
   *
   * Ahora la ubicación sale del catálogo de `/almacen/ubicaciones` (fase UB, ADR-090), y la
   * cobertura real es **39 de 3,364**. Bajar de 3,005 a 39 es el punto: lo que no está
   * asignado se ve vacío, y esta línea dice cuánto falta y dónde se asigna.
   *
   * `null` cuando el servidor no manda el campo (deploy viejo): no se dibuja un cero, que
   * sería afirmar «ninguno tiene ubicación».
   */
  readonly ubicacionesFaltantes = computed<number | null>(() => {
    const p = this.progress();
    if (!p || p.located == null) return null;
    return Math.max(0, (p.total ?? 0) - p.located);
  });
  readonly totalDelFolio = computed(() => this.progress()?.total ?? 0);
  readonly listaTopada = computed(() => {
    const n = this.items().length;
    // Sólo se afirma el recorte cuando se puede PROBAR: la lista vino llena hasta el tope y el
    // folio declara más. Sin `progress` (403) no se inventa un aviso: de eso habla F18.
    return n >= this.TOPE_LISTA && this.totalDelFolio() > n;
  });
  loading = signal(false);
  computing = signal(false);
  /** `[ICR.T0]` Las notas del folio (`getProgress().notes`), una entrada por línea. Sin notas, nada. */
  readonly notasDelFolio = computed(() => notasDelFolio(this.progress()?.notes));

  /** `[ICR.M54]` El tablero de anaqueles: el trabajo del folio, que la pantalla no mostraba. */
  readonly tablero = signal<InventoryRackBoard | null>(null);
  /** Los anaqueles tomados AHORA, los que llevan mas tiempo callados primero. */
  readonly enCurso = computed(() =>
    (this.tablero()?.racks ?? [])
      .filter((r) => r.status === 'taken' && r.pass === (this.tablero()?.current_pass ?? r.pass))
      .sort((a, b) => (b.minutos_sin_capturar ?? 1e9) - (a.minutos_sin_capturar ?? 1e9)),
  );

  /**
   * ⭐ `[ICR.M54]` Cuantos minutos de silencio son «detenido». **15**, y el numero se declara
   * en vez de esconderse en un `if`: medido el 2026-12-01 sobre la bitacora de la primera
   * simulacion, 113 capturas de 3 personas en una jornada -- el ritmo normal deja huecos de
   * minutos, no de cuartos de hora. Si en campo resulta otro, se cambia aca y se dice.
   */
  static readonly MINUTOS_PARA_DETENIDO = 15;
  detenido(r: { minutos_sin_capturar: number | null }): boolean {
    return (r.minutos_sin_capturar ?? 0) >= ComercialInventorySessionDetailComponent.MINUTOS_PARA_DETENIDO;
  }
  /** `[ICR.M53]` Si ya se pidieron las acciones de riesgo (cancelar). Arranca cerrada. */
  readonly verRiesgo = signal(false);
  reconciling = signal(false);

  /**
   * [CNT.1] El boton se apaga cuando el servidor dice que no se puede cerrar. No es una regla
   * del frontend: `bloqueos` sale del MISMO metodo que `reconcile()` usa para rechazar.
   * ⚠️ Si el backend no manda el campo (deploy viejo), NO se bloquea: un `undefined` no puede
   * apagar un boton que antes funcionaba.
   */
  bloqueado(): boolean {
    // ⛔⛔ [IC.F11] FAIL-CLOSED cuando no se pudo leer el avance.
    //
    // Medido el 2026-11-25: **cuanto MENOS permiso tenía la persona, más habilitado se le veía
    // el botón.** Quien sí puede reconciliar recibe `bloqueos` y el botón se apaga ✅; a quien
    // recibe **403** le quedaba `progress = null` → `undefined` → `Array.isArray` falso →
    // **habilitado**. Una cuenta con sólo `VER` lo apretó, confirmó «No se puede deshacer» y
    // mandó el POST (lo rechazó el servidor, pero en silencio — ver F19).
    //
    // ⚠️ Se respeta la intención de `[CNT.1]`: un **deploy viejo que no manda el campo** sigue
    // sin bloquear. Lo que cambia es el otro caso, que antes no se distinguía: **no haber podido
    // leer el avance NO es "no hay bloqueos", es "no sé nada"**, y ahí se cierra.
    if (this.avanceFalla() !== null || this.progress() === null) return true;
    const b = this.progress()?.bloqueos;
    return Array.isArray(b) && b.length > 0;
  }

  bloqueoResumen(): string {
    const falla = this.avanceFalla();
    if (falla === 'sin_permiso')
      return 'No puedes cerrar este folio: tu puesto no incluye la reconciliación.';
    if (falla === 'error' || this.progress() === null)
      return 'No se pudo leer el avance del folio, así que no se puede cerrar. Vuelve a cargar.';
    const b = this.progress()?.bloqueos;
    if (!Array.isArray(b) || !b.length) return '';
    return 'No se puede cerrar todavia: ' + b.map((x) => x.mensaje).join(' ');
  }
  resolving = signal(false);

  filter = signal<string>('all');

  /**
   * `[IC.F5]` El texto que se busca EN EL SERVIDOR. Va con `debounceTime` porque cada pausa
   * dispara una consulta sobre 3,364 renglones; sin eso, escribir «oblea» serían cinco.
   */
  busqueda = signal<string>('');
  private readonly busquedaTecleada = new Subject<void>();

  buscar(texto: string): void {
    this.busqueda.set(texto ?? '');
    this.busquedaTecleada.next();
  }

  limpiarBusqueda(): void {
    this.buscar('');
  }
  /**
   * [IC.F6] Los estados que EXISTEN, no los que suponiamos.
   *
   * Medido en prod el 2026-11-27 sobre los 7 folios con articulos: los unicos estados vivos
   * son pending (22,197), counted (9) y resolved (3). discrepancy: CERO, porque nadie llego
   * nunca a calcular. El filtro ofrecia «Discrepancias» y «Pendientes», y ninguna de las dos
   * formas de ver trabajo YA HECHO.
   *
   * Y no era que estuvieran escondidas: listItems ordena discrepancy -> pending -> el resto y
   * corta en 2,000, asi que en INV-2026-00010 (3,364 articulos, 3,361 pendientes) lo contado y
   * lo resuelto caen SIEMPRE despues del corte. Sin filtro por estado eran inalcanzables; con
   * el, el servidor devuelve 3 filas. Eso cierra F6, y es lo que vuelve alcanzable el boton
   * «Corregir» de F3: resolver un articulo lo mandaba a un lugar al que nadie podia ir.
   *
   * El orden es por cuanta decision pide cada estado, no por el ciclo de vida: decidir ahora,
   * revisar lo decidido, lo que ya cuadro, lo que nadie toco.
   */
  filterOptions = [
    { label: 'Todos', value: 'all' },
    { label: 'Discrepancias', value: 'discrepancy' },
    { label: 'Resueltos', value: 'resolved' },
    { label: 'Contados', value: 'counted' },
    { label: 'Pendientes', value: 'pending' },
  ];

  /**
   * `[IC.F24]` Las unidades que declararon los contadores de ESTE artículo, sin repetir.
   * Vacío cuando los tres contaron en la nativa (o no declararon): entonces no se dice nada,
   * porque no hay nada que aclarar.
   */
  readonly unidadesDeclaradas = computed<string[]>(() => {
    const it = this.resolveItem();
    if (!it) return [];
    const us = [it.count_1_unit, it.count_2_unit, it.count_3_unit].filter(
      (u): u is string => typeof u === 'string' && u.length > 0,
    );
    return Array.from(new Set(us));
  });

  resolveVisible = signal(false);
  resolveItem = signal<InventoryCountItem | null>(null);
  resolveQty = signal<number | null>(null);
  resolveNotes = signal<string>('');
  resolveReason = signal<string | null>(null);
  reasonCodes = signal<{ code: string; label: string }[]>([]);

  isTerminal = computed(() => {
    const s = this.progress()?.status;
    return s === 'reconciled' || s === 'cancelled';
  });

  canReconcile = computed(() => this.auth.user()?.permissions?.[Permission.COMMERCIAL_INVENTORY_RECONCILIAR] === true);
  canAssign = computed(() => this.auth.user()?.permissions?.[Permission.COMMERCIAL_INVENTORY_ASIGNAR] === true);

  counterOpts = signal<{ label: string; value: string }[]>([]);
  supervisorOpts = signal<{ label: string; value: string }[]>([]);
  selCounters = signal<string[]>([]);
  selSupervisors = signal<string[]>([]);

  interruptions = signal<InventoryInterruptions | null>(null);
  sessions = signal<InventoryCountSession[]>([]);
  advancing = signal(false);

  // Botón de avance de fase: solo en 'counting' y con la pasada actual 100% cubierta.
  canAdvance = computed(() => {
    const p = this.progress();
    return !!p && p.status === 'counting' && p.pass_coverage_pct != null && p.pass_coverage_pct >= 100;
  });
  /** `[ICR.Z.A3]` El renglón cuyo rastro está abierto en el side-peek. */
  rastroDe = signal<InventoryCountItem | null>(null);
  rastroAbierto = signal(false);
  abrirRastro(it: InventoryCountItem): void {
    this.rastroDe.set(it);
    this.rastroAbierto.set(true);
  }
  /** ⛔ `[ICR.Z1.6]` Sin acta de esta vuelta, el botón de avanzar a revisión no se ofrece (`actaDeVueltaPendiente`). */
  actaPendiente = computed(() => actaDeVueltaPendiente(this.progress()));
  /** Lleva a la compuerta del panel del supervisor y le pasa el foco (teclado y lector de pantalla). */
  async irACompuerta(ev: Event): Promise<void> {
    ev.preventDefault();
    const destino = document.getElementById('compuerta-del-folio');
    if (!destino) return;
    const quieto = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    await destino.scrollIntoView({ behavior: quieto ? 'auto' : 'smooth', block: 'start' });
    destino.focus({ preventScroll: true });
  }
  advanceLabel = computed(() => {
    const p = this.progress();
    if (p && p.current_pass === 1 && p.blind_double_count) return 'Avanzar a Fase 2 (conteo ciego)';
    return 'Cerrar conteo y revisar';
  });

  constructor() {
    this.load();
    this.busquedaTecleada
      .pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadItems());
    this.loadInterruptions();
    this.loadSessions();
    this.loadReasons();

    // Monitoreo en vivo: cada evento del folio refresca el tablero (debounced
    // para no recargar en cada escaneo de una ráfaga).
    this.monitor.connect(this.countId);
    // ⛔ `[ICR.Z1.31]` Yurécuaro 2-dic: con ~25 contadores escaneando, «recargar 800 ms después de cada
    // evento» bajaba la lista entera (~1 MB) casi cada segundo por supervisor; con el internet de la tienda
    // fallaba («Error al cargar avance / items») y la pantalla parecía reiniciarse. A lo más cada 10 s.
    this.monitor.event$
      .pipe(auditTime(10_000), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.load();
        this.loadSessions();
        this.loadInterruptions();
      });

    // Feed en vivo (sin debounce): cada conteo aparece al instante en el panel,
    // reusando los eventos 'count' que el backend ya emite por escaneo.
    this.monitor.event$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((e) => {
        if (e.type !== 'count') return;
        this.liveFeed.update((f) => [{
          seq: ++this.feedSeq,
          username: e['username'] || 'Contador',
          product_name: e['product_name'] || e['sku'] || '—',
          sku: e['sku'] || '',
          qty: Number(e['qty'] ?? 0),
          slot: e['slot'] || 'count_1',
          at: e.at,
        }, ...f].slice(0, 50));
      });
    // `[ICR.Z1.33]` La pantalla del folio tampoco se recarga sola con el folio abierto (ver el conteo).
    const soltarRecarga = bloquearRecargaAutomatica('folio-de-inventario');
    this.destroyRef.onDestroy(() => { soltarRecarga(); this.monitor.disconnect(); });
  }

  private loadReasons() {
    this.svc.inventoryVarianceReasons()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (r) => this.reasonCodes.set(r), error: () => { /* no crítico */ } });
  }

  private loadInterruptions() {
    this.svc.inventoryInterruptions(this.countId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (r) => this.interruptions.set(r), error: () => { /* no crítico */ } });
  }

  private loadSessions() {
    this.svc.inventorySessions(this.countId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (r) => this.sessions.set(r), error: () => { /* no crítico */ } });
  }

  /**
   * ⭐⭐ `[ICR.M38]` **«Faltan 12» no sirve si no se puede llegar a esos 12.**
   *
   * Edgar, cerrando el ensayo: *«no deja cerrar porque marca que faltan productos, pero
   * dejemos cerrar con advertencia, o que diga dónde están los productos o lo que falta»*.
   *
   * El servidor ahora devuelve la LISTA (SKU, nombre y anaquel) con el 409, y acá se pinta en
   * vez de un aviso con un número. La salida no es sólo informar: se puede **avanzar igual**,
   * a propósito, y el diálogo dice qué significa eso.
   *
   * ⛔ Forzar mueve la FASE, nunca el ajuste de existencias: `reconcile` tiene su propia
   * compuerta y sigue frenado mientras haya un renglón sin valor final. Lo que se evita es que
   * un folio quede trabado toda la noche por tres productos que ya nadie va a ir a buscar; lo
   * que no se pierde es que esos tres sigan declarados como NO CONTADOS.
   */
  readonly faltantes = signal<{ sku: string | null; nombre: string | null; rack: string | null; tramos?: number }[]>([]);
  readonly totalFaltantes = signal(0);
  /**
   * `[ICR.T0]` La fase a la que se refiere el panel de faltantes, guardada cuando el servidor lo
   * ARMÓ (viene en el 409). «Avanzar igual» manda ésta, no la que haya en pantalla al hacer clic:
   * una recarga por socket puede haber cambiado la fase con el panel viejo todavía abierto.
   */
  readonly faseDelPanel = signal<number | null>(null);
  /** `[ICR.T0]` La línea que explica por qué se cerró el panel solo. */
  readonly avisoFase = signal<string | null>(null);

  advancePass(forzar = false, motivo?: string) {
    if (this.advancing()) return; // idempotencia visual: el doble clic no manda dos avances
    // `[ICR.T0]` La fase que la persona DECIDIÓ avanzar: la del panel si es «avanzar igual», la
    // de la pantalla si es el botón normal. Si el folio ya no está ahí, el servidor responde 409.
    const desdeFase = forzar ? (this.faseDelPanel() ?? undefined) : (this.progress()?.current_pass ?? undefined);
    if (forzar && desdeFase === undefined) return; // sin panel armado no hay nada que forzar
    this.advancing.set(true);
    this.avisoFase.set(null);
    this.svc.inventoryAdvancePass(this.countId, forzar, motivo, desdeFase)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.advancing.set(false);
          this.cerrarMotivo();
          this.motivoTexto.set(''); // se mandó: lo escrito ya está guardado en el folio
          this.faltantes.set([]); this.totalFaltantes.set(0); this.faseDelPanel.set(null);
          this.toast.add({
            severity: 'success',
            summary: r.next === 'review' ? 'Conteo cerrado — en revisión' : `Fase ${r.current_pass} habilitada`,
          });
          this.load();
        },
        error: (e) => {
          this.advancing.set(false);
          if (e?.error?.code === 'FASE_INCOMPLETA') {
            this.faltantes.set(e.error.faltantes ?? []);
            this.totalFaltantes.set(Number(e.error.total_sin_contar) || 0);
            this.faseDelPanel.set(Number(e.error.fase) || desdeFase || null);
            return; // el panel de abajo lo explica; un toast rojo no agrega nada
          }
          if (e?.error?.code === 'FASE_YA_AVANZO') {
            // Otro supervisor avanzó primero: lo que se iba a decidir ya no aplica.
            this.cerrarMotivo();
            this.faltantes.set([]); this.totalFaltantes.set(0); this.faseDelPanel.set(null);
            this.toast.add({ severity: 'info', summary: 'El folio ya avanzó', detail: e.error.message });
            this.load();
            return;
          }
          this.toast.add({ severity: 'warn', summary: 'No se pudo avanzar', detail: motivoHttp(e, 'avanzar el folio') });
        },
      });
  }

  /**
   * `[ICR.M38]` Avanzar sabiendo que quedan sin contar. `[ICR.T0]` Ya no es un sí/no: abre el
   * diálogo del motivo, que el servidor exige y guarda en el folio.
   */
  avanzarIgual() {
    this.abrirMotivo('avanzar');
  }

  /** `[ICR.T0]` Qué decisión está pidiendo motivo ahora; `null` = diálogo cerrado. */
  readonly motivoModo = signal<ModoMotivo | null>(null);
  readonly motivoTexto = signal('');
  readonly faltanMotivo = computed(() => faltanAlMotivo(this.motivoTexto()));
  cancelling = signal(false);

  /** La última decisión para la que se escribió un motivo. */
  private ultimoModo: ModoMotivo | null = null;

  /**
   * Abre el diálogo. Lo escrito se CONSERVA si es la misma decisión: quien cerró con Esc (o tras
   * un rechazo del servidor) y vuelve, no reescribe el motivo. Se limpia sólo al cambiar de
   * decisión o cuando el servidor ya lo guardó.
   */
  private abrirMotivo(modo: ModoMotivo) {
    if (this.ultimoModo !== modo) this.motivoTexto.set('');
    this.ultimoModo = modo;
    this.motivoModo.set(modo);
  }

  cerrarMotivo() {
    this.motivoModo.set(null);
  }

  /** Enter o el botón: manda la decisión con su motivo. No hace nada mientras el motivo no alcanza. */
  confirmarMotivo() {
    const modo = this.motivoModo();
    if (!modo || this.faltanMotivo() > 0 || this.advancing() || this.cancelling()) return;
    const motivo = this.motivoTexto().trim();
    if (modo === 'avanzar') this.advancePass(true, motivo);
    else this.cancelar(motivo);
  }

  fmtDuration(s: number | null): string {
    const sec = s || 0;
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    return `${m}m ${sec % 60}s`;
  }

  /** `[ICR.UI.17]` El personal para asignar se pide UNA vez, y sólo cuando el bloque se ve. */
  private asignacionesPedidas = false;

  /**
   * `[ICR.UI.17]` Lo que sólo sirve con el folio abierto se pide DESPUÉS de saber su estado.
   * Medido el 2026-12-08 en un folio cancelado: el tablero de anaqueles volvía 409 en cada carga
   * y el personal para asignar se pedía aunque su bloque no se pintara.
   */
  private cargarLoQueDependeDelEstado(status: string | undefined) {
    const abierto = !!status && status !== 'reconciled' && status !== 'cancelled';
    // `[ICR.M54]` El tablero va con cada carga del folio abierto. Best-effort: si falla, la pantalla
    // sigue sirviendo; lo que no hace es dibujar un tablero vacio como si no hubiera nadie.
    if (abierto) {
      this.svc.rackBoard(this.countId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (b) => this.tablero.set(b), error: () => this.tablero.set(null) });
    } else {
      this.tablero.set(null);
    }
    // La misma condición que pinta el bloque de asignar (plantilla: canAssign && !isTerminal && no counting).
    if (abierto && status !== 'counting' && this.canAssign() && !this.asignacionesPedidas) {
      this.asignacionesPedidas = true;
      this.loadAssignments();
    }
  }

  private loadAssignments() {
    const opt = (u: AssignableUser) => ({ label: u.nombre || u.username, value: u.id });
    this.svc.inventoryAssignableUsers('counter').pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (us) => this.counterOpts.set(us.map(opt)) });
    this.svc.inventoryAssignableUsers('supervisor').pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (us) => this.supervisorOpts.set(us.map(opt)) });
    this.svc.inventoryListAssignments(this.countId).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (as) => {
          this.selCounters.set(as.filter((a) => a.assignment_role === 'counter').map((a) => a.user_id));
          this.selSupervisors.set(as.filter((a) => a.assignment_role === 'supervisor').map((a) => a.user_id));
        },
      });
  }

  saveAssign(role: 'counter' | 'supervisor') {
    const ids = role === 'counter' ? this.selCounters() : this.selSupervisors();
    this.svc.inventorySetAssignments(this.countId, role, ids)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => this.toast.add({ severity: 'success', summary: `Asignados ${r.count} ${role === 'counter' ? 'contadores' : 'supervisores'}` }),
        error: (e) => this.toast.add({ severity: 'warn', summary: 'No se guardó la asignación', detail: motivoHttp(e, 'asignar al personal') }),
      });
  }

  load() {
    this.loading.set(true);
    this.avanceFalla.set(null);
    this.itemsFalla.set(null);
    this.svc.inventorySupervisorProgress(this.countId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          this.progress.set(p);
          this.cargarLoQueDependeDelEstado(p?.status);
          this.avanceFalla.set(null);
          // `[ICR.T0]` Si la fase cambió con el panel de faltantes abierto, esa lista ya no es la
          // del folio: se cierra (y el diálogo de «avanzar igual» con ella) y se dice por qué.
          if (faseCambioConElPanelAbierto(this.faseDelPanel(), p?.current_pass, this.faltantes().length > 0)) {
            this.faltantes.set([]); this.totalFaltantes.set(0);
            this.faseDelPanel.set(null);
            if (this.motivoModo() === 'avanzar') this.cerrarMotivo();
            this.avisoFase.set('La fase cambió; revisa de nuevo.');
          }
        },
        // ⛔ [IC.F18] El progreso NO se queda en null en silencio: si queda, los KPIs
        // pintaban `?? 0` y la pantalla afirmaba un inventario cuadrado. Se declara.
        error: (e) => {
          /*
            ⭐⭐ `[ICR.M28]` **Esta pantalla no es la del contador: si es él, se lo lleva a la suya.**

            Edgar, 2026-12-01, mirando lo que le salía a David: *«muestra una interfaz que no
            debería ser de contador»*. El servidor ya lo frenaba —`[ICR.M27]`, todos los KPIs en
            NO MEDIDO— pero la pantalla igual se dibujaba entera: «Reconciliar», «Cancelar
            folio» y el selector de contadores donde podía **quitarse a sí mismo** y así ver el
            teórico. O sea que la ceguera se saltaba sola, y encima el botón más destructivo del
            módulo quedaba a un clic de alguien que vino a contar.

            Se reconoce por `code`, no por el texto del mensaje: cambiar una palabra en el
            servidor no puede romper esto en silencio.
          */
          // `[ICR.13+13.O6.C3]` El supervisor de un 13+13 hace su tercer conteo: esta pantalla le revelaría el
          // teórico y el servidor la niega (C3-3). Su pantalla es la del 13+13.
          if (e?.error?.code === CODIGO_SUPERVISOR_DEL_13_13) {
            this.router.navigate(['/almacen/inventory/sessions', this.countId, 'trece'], { replaceUrl: true });
            return;
          }
          if (e?.error?.code === 'ERES_CONTADOR_DE_ESTE_FOLIO') {
            this.toast.add({
              severity: 'info',
              summary: 'Este folio lo estás contando',
              detail: 'Te llevamos a tu pantalla de conteo.',
            });
            this.router.navigate(['/almacen/inventory/count']);
            return;
          }
          this.progress.set(null);
          this.avanceFalla.set(e?.status === 403 ? 'sin_permiso' : 'error');
          this.toast.add({
            severity: 'error',
            summary: e?.status === 403 ? 'No tienes permiso para ver el avance' : 'No se cargó el avance del folio',
          });
        },
      });

    // `[ICR.Z1.31]` Mientras se cuenta, la tabla de productos está plegada: no se baja (≈1 MB) hasta abrirla.
    if (this.progress()?.status !== 'counting' || this.tablaAbierta) this.loadItems();
  }

  /** `[ICR.Z1.31]` La tabla de productos se pidió (se abrió «Más del folio»). */
  private tablaAbierta = false;
  alAbrirMas(ev: Event): void {
    const abierta = (ev.target as HTMLDetailsElement | null)?.open === true;
    if (abierta && !this.tablaAbierta) { this.tablaAbierta = true; this.loadItems(); }
    else if (!abierta) this.tablaAbierta = false;
  }

  /**
   * `[IC.F5]` Los artículos se recargan solos al buscar, SIN volver a pedir el avance: con
   * `load()` entero, cada pausa del teclado dispararía además un GET de progreso.
   */
  private loadItems() {
    this.loading.set(true);
    const status = this.filter() === 'all' ? undefined : this.filter();
    this.svc.inventoryCountItems(this.countId, status, this.busqueda().trim() || undefined)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (its) => { this.items.set(its); this.itemsFalla.set(null); this.loading.set(false); },
        // ⛔ [IC.F17] Sin esto la tabla decía «Sin items para este filtro» ante un 403,
        // mientras el encabezado publicaba «SIN CONTAR 3,363». Dos verdades a la vez.
        error: (e) => {
          this.loading.set(false);
          this.items.set([]);
          this.itemsFalla.set(e?.status === 403 ? 'sin_permiso' : 'error');
          this.toast.add({
            severity: 'error',
            summary: e?.status === 403 ? 'No tienes permiso para ver los artículos' : 'No se cargaron los artículos',
          });
        },
      });
  }

  compute() {
    this.computing.set(true);
    this.svc.inventoryComputeDiscrepancies(this.countId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.computing.set(false);
          this.toast.add({ severity: 'info', summary: 'Discrepancias calculadas', detail: `${r.resolved} resueltos · ${r.discrepancies} discrepancias` });
          this.load();
        },
        error: (e) => { this.computing.set(false); this.toast.add({ severity: 'warn', summary: 'No se calcularon las discrepancias', detail: motivoHttp(e, 'calcular las discrepancias') }); },
      });
  }

  confirmReconcile() {
    this.confirm.confirm({
      header: 'Reconciliar inventario',
      message: 'Esto ajusta la existencia a lo contado y genera los movimientos. No se puede deshacer. ¿Continuar?',
      acceptLabel: 'Reconciliar', rejectLabel: 'Cancelar',
      accept: () => this.reconcile(),
    });
  }

  reconcile() {
    this.reconciling.set(true);
    this.svc.inventoryReconcile(this.countId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.reconciling.set(false);
          this.toast.add({ severity: 'success', summary: `Folio ${r.folio} reconciliado`, detail: `${r.items_adjusted} productos ajustados` });
          this.load();
        },
        error: (e) => {
          this.reconciling.set(false);
          // [ICR.Z1.10] Por monto, el cierre pide una segunda persona: se dice y se ofrece la firma.
          if (e?.error?.code === 'APROBACION_REQUERIDA') {
            this.aprobacionRequerida.set(e?.error?.message || 'Otra persona con la llave de reconciliar tiene que aprobarlo.');
            return;
          }
          this.toast.add({ severity: 'warn', summary: 'No se reconcilió', detail: motivoHttp(e, 'reconciliar el folio') });
        },
      });
  }

  /** `[ICR.Z1.10]` El mensaje del 409 `APROBACION_REQUERIDA`; `null` = no hace falta (o ya se aprobó). */
  readonly aprobacionRequerida = signal<string | null>(null);
  readonly aprobando = signal(false);

  /** `[ICR.Z1.10]` La segunda firma (`POST :id/approve-adjustment`). La da OTRA persona: el servidor lo valida. */
  aprobarAjuste(): void {
    if (this.aprobando()) return;
    this.aprobando.set(true);
    this.gateApi.approveAdjustment(this.countId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.aprobando.set(false);
        this.aprobacionRequerida.set(null);
        this.toast.add({ severity: 'success', summary: 'Ajuste aprobado', detail: 'Quien reconcilia ya puede cerrar.' });
        this.load();
      },
      error: (e) => { this.aprobando.set(false); this.toast.add({ severity: 'warn', summary: 'No se aprobó', detail: motivoHttp(e, 'aprobar el ajuste') }); },
    });
  }

  /** `[ICR.Z1.8]` «Toda diferencia con causa»: la lista filtrada en las diferencias. */
  verDiferencias(): void {
    this.filter.set('discrepancy');
    this.load();
  }

  /** `[ICR.T0]` Cancelar pide el motivo en el mismo diálogo (antes: sí/no sin porqué). */
  confirmCancel() {
    this.abrirMotivo('cancelar');
  }

  private cancelar(motivo: string) {
    this.cancelling.set(true);
    this.svc.inventoryCancelCount(this.countId, motivo)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.cancelling.set(false);
          this.cerrarMotivo();
          this.motivoTexto.set('');
          this.verRiesgo.set(false);
          this.toast.add({ severity: 'info', summary: r?.folio ? `Folio ${r.folio} cancelado` : 'Folio cancelado' });
          this.load();
        },
        // El diálogo se queda abierto con lo escrito: el motivo no se vuelve a teclear.
        error: (e) => {
          this.cancelling.set(false);
          this.toast.add({ severity: 'warn', summary: 'No se canceló', detail: motivoHttp(e, 'cancelar el folio') });
        },
      });
  }

  openResolve(it: InventoryCountItem) {
    this.resolveItem.set(it);
    this.resolveQty.set(it.final_qty != null ? +it.final_qty : (it.count_1 != null ? +it.count_1 : null));
    this.resolveNotes.set(it.notes || '');
    this.resolveReason.set(it.reason_code || null);
    this.resolveVisible.set(true);
  }

  saveResolve() {
    const it = this.resolveItem();
    const qty = this.resolveQty();
    if (!it || qty === null) return;
    this.resolving.set(true);
    this.svc.inventoryResolveItem(this.countId, it.id, { final_qty: qty, notes: this.resolveNotes() || undefined, reason_code: this.resolveReason() || undefined })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.resolving.set(false);
          this.resolveVisible.set(false);
          this.toast.add({ severity: 'success', summary: 'Diferencia resuelta' });
          this.load();
        },
        error: (e) => { this.resolving.set(false); this.toast.add({ severity: 'warn', summary: 'No se guardó la diferencia', detail: motivoHttp(e, 'resolver la diferencia') }); },
      });
  }

  statusLabel(s?: string): string {
    return nombreDelEstado(s);
  }
  statusSeverity(s?: string): 'success' | 'info' | 'warn' | 'danger' | 'secondary' {
    if (s === 'reconciled') return 'success';
    if (s === 'cancelled') return 'secondary';
    if (s === 'review' || s === 'ready_to_reconcile') return 'warn';
    return 'info';
  }
  itemStatusLabel(s: string): string {
    return { pending: 'Pendiente', counted: 'Contado', discrepancy: 'Discrepancia', resolved: 'Resuelto' }[s] || s;
  }
  /** `[ICR.UI.17]` Regla 9: sólo lo que está mal y pide algo lleva color (la discrepancia). El resto, neutro. */
  itemStatusSeverity(s: string): 'success' | 'info' | 'warn' | 'danger' | 'secondary' {
    return s === 'discrepancy' ? 'danger' : 'secondary';
  }

  slotLabel(slot: string): string {
    if (slot === 'count_2') return '2do';
    if (slot === 'count_3') return 'reconteo';
    return '1er';
  }
}
