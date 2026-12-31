import { ChangeDetectionStrategy, Component, DestroyRef, Injector, NgZone, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { irConservandoPanel } from '../../../core/panel/ir-conservando-panel';
import { Subscription } from 'rxjs';
import { AlertsSocketService, CommercialAlert } from '../command-center/alerts-socket.service';
import { FindingsService } from '../../finanzas/findings.service';
import { ActionsService } from '../../finanzas/actions.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { DataScopeService } from '../../../core/services/data-scope.service';
import { encuestarVisible, type PararEncuesta } from '../../../core/utils/poll-visible';
import { ServiceDeskService } from '../../servicio/service-desk.service';
import { EtiquetasService } from '../../tienda/etiquetas.service';
import { avisoDePrecio } from '../../tienda/aviso-precio';
import { DesktopNoticeService } from '../../../core/services/desktop-notice.service';
import { ComprasService } from '../../compras/compras.service';
import { EntradasService } from '../../compras/entradas.service';
import { ReceivingClaimsService } from '../../compras/receiving-claims.service';
import { CobrosClientesApi } from '../../finanzas/cobros-clientes.service';
import { warehouseName } from '@megadulces/contracts/http/warehouse-order';

interface FeedItem { type: string; severity: 'info' | 'warn' | 'critical'; title: string; message: string; at: number; route?: string }

/**
 * Notificaciones de finanzas TEMPORALMENTE desactivadas (2026-08): la bandeja de hallazgos
 * está en recalibración; el badge de "críticos" traía cientos de hallazgos sin triar (ruido).
 * Con esto la campana no muestra ni cuenta nada de finanzas (sección, badge y alertas
 * finance_finding del feed en vivo). Volver a `true` cuando el flujo esté bien estructurado.
 */
const FINANCE_NOTIF_ENABLED = false;

/**
 * CxP (Fase CXP.1) — Centro de Notificaciones del header. Campana única que reúne
 * lo que necesita atención SIN entrar a cada pantalla:
 *   · Cuenta autoritativa (poll 60s): hallazgos críticos + acciones HITL por aprobar
 *     (de Maat/CxP) → badge. Solo si el usuario ve finanzas (evita 403).
 *   · Feed en vivo (WS /alerts): cualquier alerta que llega (finance_finding,
 *     pedidos, stock, db_health…) con un pulso "hay algo nuevo".
 *
 * Read-state en localStorage: al abrir marca leído y apaga el pulso; el badge es un
 * conteo VIVO de pendientes (no se apaga hasta que se resuelvan). Autónomo como el
 * HealthAlertToast: se monta una vez en el header. No desconecta el socket en destroy
 * (lo administra el toast hermano; misma vida del layout).
 */
@Component({
  selector: 'app-notifications-bell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CommonModule],
  template: `
    <div class="relative">
      <button
        type="button"
        (click)="toggle()"
        class="p-2 rounded-lg hover:bg-surface-hover transition-colors text-content-muted relative
               focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--focus-ring)]"
        [class.text-content-active]="attentionCount() > 0"
        aria-label="Notificaciones"
        aria-haspopup="dialog"
        [attr.aria-expanded]="open()"
      >
        <i class="pi pi-bell text-lg" [class.animate-pulse]="hasNew()" aria-hidden="true"></i>
        @if (attentionCount() > 0) {
          <span
            class="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold leading-none
                   flex items-center justify-center"
            [style.background]="criticos() > 0 ? 'var(--bad-fg)' : 'var(--action)'"
            style="color:#fff"
            aria-hidden="true"
          >{{ attentionCount() > 99 ? '99+' : attentionCount() }}</span>
        } @else if (hasNew()) {
          <span class="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full animate-pulse" style="background:var(--action)" aria-hidden="true"></span>
        }
      </button>

      @if (open()) {
        <div class="fixed inset-0 z-[40]" (click)="close()" aria-hidden="true"></div>
        <div
          class="absolute right-0 top-full mt-2 w-[360px] max-w-[92vw] bg-surface-sidebar border border-divider rounded-xl shadow-lg z-[50] overflow-hidden"
          role="dialog"
          aria-label="Centro de notificaciones"
        >
          <header class="flex items-center justify-between px-4 py-3 border-b border-divider">
            <span class="text-sm font-semibold text-content-main">Notificaciones</span>
            @if (canSeeFinance()) {
              <a routerLink="/finanzas/hallazgos" (click)="close()" class="text-xs text-[color:var(--action)] hover:underline">Ver hallazgos</a>
            }
          </header>

          @if (canSeeFinance()) {
            <div class="px-2 py-2 border-b border-divider grid grid-cols-1 gap-1">
              <a routerLink="/finanzas/hallazgos" (click)="close()" class="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-surface-hover text-left transition-colors">
                <i class="pi pi-flag text-base" [style.color]="criticos() > 0 ? 'var(--bad-fg)' : 'var(--content-muted, currentColor)'" aria-hidden="true"></i>
                <span class="flex-1 min-w-0">
                  <span class="block text-sm text-content-main">{{ criticos() }} crítico(s) · {{ pendientes() }} pendiente(s)</span>
                  <span class="block text-xs text-content-muted">Hallazgos de Maat</span>
                </span>
                @if (montoRiesgo() > 0) { <span class="text-xs font-semibold text-content-main tabular-nums">{{ money(montoRiesgo()) }}</span> }
              </a>
              <a routerLink="/finanzas/hallazgos" fragment="acciones" (click)="close()" class="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-surface-hover text-left transition-colors">
                <i class="pi pi-check-square text-base" [style.color]="accionesPend() > 0 ? 'var(--action)' : 'var(--content-muted, currentColor)'" aria-hidden="true"></i>
                <span class="flex-1 min-w-0">
                  <span class="block text-sm text-content-main">{{ accionesPend() }} acción(es) por aprobar</span>
                  <span class="block text-xs text-content-muted">Cuentas por Pagar / Tesorería (HITL)</span>
                </span>
                <i class="pi pi-angle-right text-content-muted" aria-hidden="true"></i>
              </a>
            </div>
          }

          <!-- [PQ.35] Lo que espera a quien autoriza compras. Un renglón, siempre a la vista (también en
               cero: «no hay nada» es una respuesta), y lleva a donde se aprueba: «Lo pedido» en Pedido. -->
          @if (rqActivo()) {
            <div class="px-2 py-2 border-b border-divider">
              <a routerLink="/compras/pedido" [queryParams]="{ lo_pedido: 1 }" (click)="close()"
                 class="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-surface-hover text-left transition-colors">
                <i class="pi pi-inbox text-base" [style.color]="(rqN() ?? 0) > 0 ? 'var(--action)' : 'var(--content-muted, currentColor)'" aria-hidden="true"></i>
                <span class="flex-1 min-w-0">
                  <span class="block text-sm text-content-main">{{ rqN() === null ? 'Requisiciones: sin medir' : rqN() + ' requisición(es) por aprobar' }}</span>
                  <span class="block text-xs text-content-muted">Compras · tú las autorizas</span>
                </span>
                @if (rqMonto() > 0) { <span class="text-xs font-semibold text-content-main tabular-nums">{{ money(rqMonto()) }}</span> }
                <i class="pi pi-angle-right text-content-muted" aria-hidden="true"></i>
              </a>
            </div>
          }

          <!-- [CAU.1.6] Un cobro que la Suite registró en Kepler y Kepler no timbró en 48 h: un cobro sin CFDI que hay que
               cancelar en Kepler. Sólo aparece cuando hay alguno (o cuando no se pudo leer): casi siempre es cero.
               [CAU.8.6] Lleva a Crédito › Cobros de clientes, que dejó de ser una vista de Bancos. -->
          @if (stActivo() && ((stN() ?? 0) > 0 || stFallo())) {
            <div class="px-2 py-2 border-b border-divider">
              <a routerLink="/finanzas/credito/cobros-clientes" (click)="close()"
                 class="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-surface-hover text-left transition-colors">
                <i class="pi pi-exclamation-triangle text-base" style="color: var(--bad-fg)" aria-hidden="true"></i>
                <span class="flex-1 min-w-0">
                  <span class="block text-sm text-content-main">{{ stN() === null ? 'Cobros sin timbre: sin medir' : stN() + ' cobro(s) de clientes sin timbre' }}</span>
                  <span class="block text-xs text-content-muted">Crédito · cancélalos en Kepler y regístralos a mano</span>
                </span>
                <i class="pi pi-angle-right text-content-muted" aria-hidden="true"></i>
              </a>
            </div>
          }

          <!-- [PQ.112.19] Lo que no cuadró al recibir y Compras no ha decidido. Se cuenta en el servidor: quien no tenía la Suite
               abierta cuando llegó el aviso igual lo ve al entrar. Con cero no ocupa lugar. -->
          @if (rcActivo() && ((rcN() ?? 0) > 0 || rcFallo())) {
            <div class="px-2 py-2 border-b border-divider">
              <a routerLink="/compras/reclamos" [queryParams]="{ status: 'open' }" (click)="close()"
                 class="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-surface-hover text-left transition-colors">
                <i class="pi pi-inbox text-base" style="color: var(--warn-fg)" aria-hidden="true"></i>
                <span class="flex-1 min-w-0">
                  <span class="block text-sm text-content-main">{{ rcN() === null ? 'Reclamos de recepción: sin medir' : rcN() === 1 ? '1 reclamo de recepción por decidir' : rcN() + ' reclamos de recepción por decidir' }}</span>
                  <span class="block text-xs text-content-muted">Compras · lo que no cuadró con el vale</span>
                </span>
                <i class="pi pi-angle-right text-content-muted" aria-hidden="true"></i>
              </a>
            </div>
          }

          <!-- [PQ.112.23] Órdenes que no avanzan y avisos de la recepción (DR46): aparte de los reclamos, porque se resuelven distinto. -->
          @if (rcActivo() && rwN() > 0) {
            <div class="px-2 py-2 border-b border-divider">
              <a routerLink="/compras/reclamos" [queryParams]="{ status: 'open' }" (click)="close()"
                 class="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-surface-hover text-left transition-colors">
                <i class="pi pi-truck text-base" style="color: var(--warn-fg)" aria-hidden="true"></i>
                <span class="flex-1 min-w-0">
                  <span class="block text-sm text-content-main">{{ rwN() === 1 ? '1 aviso de recepción por atender' : rwN() + ' avisos de recepción por atender' }}</span>
                  <span class="block text-xs text-content-muted">Compras · órdenes detenidas, camiones sin orden</span>
                </span>
                <i class="pi pi-angle-right text-content-muted" aria-hidden="true"></i>
              </a>
            </div>
          }

          <!-- [RE.83] Lo que se le devolvió a mi sucursal y sigue sin papel nuevo. Siempre a la vista para
               quien sube facturas (también en cero), y lleva a la bandeja donde se vuelve a subir. -->
          @if (devActivo() && !devOficina()) {
            <div class="px-2 py-2 border-b border-divider">
              <a routerLink="/compras/revision-facturas" [queryParams]="{ bandeja: 'devueltas' }" (click)="close()"
                 class="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-surface-hover text-left transition-colors">
                <i class="pi pi-replay text-base" [style.color]="(devN() ?? 0) > 0 ? 'var(--warn-fg)' : 'var(--content-muted, currentColor)'" aria-hidden="true"></i>
                <span class="flex-1 min-w-0">
                  <span class="block text-sm text-content-main">{{ devN() === null ? 'Facturas devueltas: sin medir' : devN() + ' factura(s) devuelta(s) por corregir' }}</span>
                  <span class="block text-xs text-content-muted">Compras · vuelve a subir el papel correcto</span>
                </span>
                <i class="pi pi-angle-right text-content-muted" aria-hidden="true"></i>
              </a>
            </div>
          }

          <div class="max-h-[46vh] overflow-y-auto">
            @if (feed().length === 0) {
              <p class="px-4 py-6 text-center text-xs text-content-muted">Sin novedades en tiempo real.</p>
            } @else {
              <ul class="divide-y divide-[color:var(--c-divider,var(--border-color))]">
                @for (it of feed(); track it.at) {
                  <li>
                    <button type="button" (click)="goFeed(it)" class="w-full flex items-start gap-3 px-4 py-2.5 hover:bg-surface-hover text-left transition-colors">
                      <i class="pi {{ icon(it) }} text-sm mt-0.5" [style.color]="sevColor(it.severity)" aria-hidden="true"></i>
                      <span class="flex-1 min-w-0">
                        <span class="block text-sm text-content-main truncate">{{ it.title }}</span>
                        <span class="block text-xs text-content-muted line-clamp-2">{{ it.message }}</span>
                      </span>
                      <span class="text-[10px] text-content-muted whitespace-nowrap mt-0.5">{{ ago(it.at) }}</span>
                    </button>
                  </li>
                }
              </ul>
            }
          </div>

          @if (puedeActivarEscritorio()) {
            <button type="button" (click)="activarEscritorio()" class="w-full flex items-center gap-2 px-4 py-2 text-xs text-[color:var(--action)] hover:bg-surface-hover border-t border-divider text-left transition-colors">
              <i class="pi pi-desktop" aria-hidden="true"></i>
              <span>Avisarme también con una notificación de Windows cuando llegue algo que me toca atender y esta pestaña no se vea</span>
            </button>
          }

          @if (!connected()) {
            <div class="px-4 py-1.5 text-[10px] text-content-muted border-t border-divider status-bad">
              <span class="status-dot" aria-hidden="true"></span> Sin conexión en tiempo real
            </div>
          }
        </div>
      }
    </div>
  `,
})
export class NotificationsBellComponent implements OnInit, OnDestroy {
  private readonly socket = inject(AlertsSocketService);
  private readonly findingsSvc = inject(FindingsService);
  private readonly actionsSvc = inject(ActionsService);
  private readonly auth = inject(AuthService);
  private readonly perms = inject(PermissionsService);
  private readonly router = inject(Router);
  private readonly dataScope = inject(DataScopeService);
  private readonly serviceDesk = inject(ServiceDeskService);
  private readonly etiquetas = inject(EtiquetasService);
  private readonly escritorio = inject(DesktopNoticeService);
  private readonly compras = inject(ComprasService);
  private readonly entradas = inject(EntradasService);

  readonly open = signal(false);
  readonly criticos = signal(0);
  readonly pendientes = signal(0);
  readonly montoRiesgo = signal(0);
  readonly accionesPend = signal(0);
  readonly feed = signal<FeedItem[]>([]);
  readonly connected = this.socket.connected;
  private readonly lastReadAt = signal<number>(Number(localStorage.getItem('cxp_notif_read_at') || 0));
  private readonly newSince = signal(false);

  readonly canSeeFinance = computed(() =>
    FINANCE_NOTIF_ENABLED &&
    (this.perms.isAdmin() || this.auth.user()?.permissions?.[Permission.FINANCE_AI_CHAT] === true));
  /**
   * Quién ve los avisos de FEED (Kepler/ContPAQi trajo movimientos): quien tiene el
   * módulo de Bancos. Independiente de FINANCE_NOTIF_ENABLED (ese flag apaga los
   * hallazgos ruidosos de Maat, no estos avisos de feed).
   */
  readonly canSeeFinanceFeed = computed(() =>
    this.perms.isAdmin() || this.auth.user()?.permissions?.[Permission.FINANCE_BANK_VER] === true);

  // ── `[RE.27.C]` La cola de órdenes de entrada ────────────────────────────
  //
  // Estos avisos se filtran por DOS ejes, no uno. El permiso dice si le
  // corresponde el oficio; el alcance dice si le corresponde ESA sucursal.
  //
  // El segundo no es adorno: `COMPRAS_ENTRADAS_VALIDAR` lo tienen 25 personas y
  // casi todas ven la red entera, así que sin el filtro de alcance el aviso de
  // Padre Hidalgo le llega a los 25. Una alerta que le llega a todos no la
  // atiende nadie — que es, textualmente, el estado del que sale esta fase
  // (26 pueden validar, 3 lo hicieron alguna vez).
  /**
   * `[PV.4]` Quién ve los avisos de TIPO de póliza: quien tiene Contabilidad, que es
   * quien arma y sube las pólizas. Tipo propio a propósito: NO entra por
   * `finance_finding`, que la campana descarta entero mientras FINANCE_NOTIF_ENABLED
   * esté en false — un aviso que entra por ahí hoy no le llega a nadie.
   *
   * Y el `if` explícito hace falta: sin él el tipo cae en el default, que deja pasar,
   * o sea le llegaría a TODOS. Un aviso mal ruteado se ignora igual que uno que falta.
   */
  private readonly canSeeTipoPoliza = computed(() =>
    this.perms.isAdmin() || this.auth.user()?.permissions?.[Permission.FISCAL_CONTAB_VER] === true);

  private readonly canValidarEntradas = computed(() =>
    this.perms.isAdmin() || this.auth.user()?.permissions?.[Permission.COMPRAS_ENTRADAS_VALIDAR] === true);
  private readonly canCapturarEntradas = computed(() =>
    this.perms.isAdmin() || this.auth.user()?.permissions?.[Permission.COMPRAS_ENTRADAS_GESTIONAR] === true);

  /**
   * Sucursales del alcance del usuario. `null` mientras no se resuelva y para
   * quien las ve todas — en los dos casos NO se filtra, por motivos opuestos:
   * el de alcance total tiene que verlas, y esconder un aviso porque el alcance
   * todavía no cargó sería perderlo sin dejar rastro. Un aviso de más se ignora;
   * uno de menos no existe.
   */
  private readonly misSucursales = signal<Set<string> | null>(null);
  readonly attentionCount = computed(() => this.criticos() + this.accionesPend() + (this.rqN() ?? 0) + (this.devN() ?? 0) + (this.stN() ?? 0) + (this.rcN() ?? 0) + this.rwN());

  /**
   * `[PQ.112.19]` Reclamos de recepción sin decidir, a quien tiene la llave de decidirlos (Compras). Sin `isAdmin()`: el
   * god-mode la tiene, y lo de Compras no es su trabajo del día. El aviso del momento llega aparte, por el socket.
   */
  readonly rcActivo = computed(() => !this.perms.isAdmin() && this.perms.has(Permission.COMPRAS_COSTO_DECIDIR));
  readonly rcN = signal<number | null>(null);
  /** `[PQ.112.23]` Lo demás que la recepción le dejó a Compras. Si no se pudo leer, lo dice el renglón de los reclamos. */
  readonly rwN = signal(0);
  readonly rcFallo = signal(false);
  private rcNegado = false;
  private pararReclamos: PararEncuesta | null = null;

  /**
   * `[CAU.1.6]` Cobros de clientes que la Suite registró y Kepler no timbró en 48 h. A quien tiene la llave de atenderlos
   * (Crédito y Cobranza y Tesorería). La cuenta la hace el servidor al leer, sin cron. El servicio se pide al
   * inyector sólo si la persona tiene la llave: quien no la tiene no carga nada de Bancos.
   */
  readonly stActivo = computed(() => this.perms.has(Permission.FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE));
  readonly stN = signal<number | null>(null);
  readonly stFallo = signal(false);
  private stNegado = false;
  private pararSinTimbre: PararEncuesta | null = null;
  private readonly injector = inject(Injector);

  /**
   * [RE.83] Facturas devueltas (Edgar, 2026-11-19: «cada que se devuelve hay que notificar a los
   * usuarios que pueden subir de cada sucursal»).
   *
   * - A quién: a quien tiene la CLAVE COMPRAS_ENTRADAS_GESTIONAR; el servidor recorta a las sucursales
   *   donde puede SUBIR. Sin isAdmin(): el god-mode puede subir en todas y el aviso de cada
   *   devolución de la red le sería ruido.
   * - De dónde: las devueltas mismas (goods-receipts/devueltas), no un aviso en memoria: si nadie
   *   tenía la Suite abierta al devolver, la campana igual lo dice al entrar.
   * - Cuándo: cada 60 s con la pestaña visible, y en cuanto el servidor empuja entradas_devuelta
   *   (al devolver o al «Avisar a la sucursal»). La llave de cada aviso es la devuelta + la hora del último
   *   aviso: un recordatorio manual vuelve a sonar.
   */
  readonly devActivo = computed(() => !this.perms.isAdmin() && this.auth.user()?.permissions?.[Permission.COMPRAS_ENTRADAS_GESTIONAR] === true);
  /** null = todavía no se pudo medir (se dice «sin medir», nunca 0). */
  readonly devN = signal<number | null>(null);
  readonly devOficina = signal(false); // la plantilla lo lee: `private` daba TS2341 y tumbaba el build de view
  private devVisto: Set<string> | null = null;

  /**
   * `[PQ.35]` Requisiciones por aprobar (Edgar, 2026-10-29: «que se entere cuando llega una
   * requisición; ella es la única que puede aceptar»).
   *
   * - **A quién:** a quien tiene la CLAVE `COMPRAS_REQUISICIONES_AUTORIZAR` (hoy 3 personas, por
   *   persona en `identity.user_permissions`). ⛔ Sin `isAdmin()`: el god-mode puede aprobar en una
   *   emergencia, pero el aviso a 8 superadmins sería ruido que nadie atiende.
   * - **De dónde:** las requisiciones pendientes mismas (`requisitions/por-aprobar`), no una tabla de
   *   avisos: no se puede perder ni desfasar de lo que de verdad falta.
   * - **Cada cuánto:** cada 60 s y ⚠️ AUNQUE la pestaña no se vea. Es la excepción a
   *   `encuestarVisible` a propósito: el aviso de Windows existe para cuando la pestaña está atrás, y
   *   con la encuesta pausada nunca saldría. Cuesta 1 consulta de ~15 ms por minuto, sólo para esas 3.
   */
  readonly rqActivo = computed(() => this.perms.has(Permission.COMPRAS_REQUISICIONES_AUTORIZAR));
  /** `null` = todavía no se pudo medir (se dice «sin medir», nunca 0). */
  readonly rqN = signal<number | null>(null);
  readonly rqMonto = signal(0);
  private rqVisto: Set<string> | null = null;
  readonly hasNew = computed(() => this.newSince());

  /**
   * `[MS.3.6]` Mesa de Servicio. Los avisos se LEEN de `servicedesk.notification_log` (canal `app`) por
   * poll, y el WebSocket sólo sirve para adelantar esa lectura. No es redundancia: lo que nace en el
   * barrido del SLA o en el auto-cierre sale del worker, que no tiene WebSocket (ADR-080), así que un
   * aviso que dependiera del push se perdería justo cuando nadie lo provocó con las manos. El log
   * es la fuente de verdad; el push, una mejora de latencia.
   */
  private readonly sdActivo = computed(() => this.perms.has(Permission.SERVICIO_REPORTAR));
  private readonly sdPuedeAtender = computed(() => this.perms.hasAny(Permission.SERVICIO_ATENDER, Permission.SERVICIO_COORDINAR));
  /** `[MS.AVISO]` Sólo a quien atiende y todavía no decidió: con el permiso ya dado o negado el botón sobra. */
  readonly puedeActivarEscritorio = computed(() => (this.sdPuedeAtender() || this.rqActivo() || this.devActivo()) && this.escritorio.permiso() === 'default');
  activarEscritorio(): void { void this.escritorio.solicitar(); }
  private sdVisto = new Set<string>();
  private sdDesde: string | undefined;

  /**
   * `[ETQ-AVISOS.2]` Avisos de cambios de precio. Mismo molde que la mesa: la fila de
   * `commercial.price_change_notices` ES la entrega y la campana la lee por poll — el cron que las
   * escribe corre en el worker, que no tiene WebSocket (ADR-080). El servidor ya recorta por el
   * alcance de sucursales de quien pregunta, así que acá no se vuelve a filtrar.
   */
  private readonly pcActivo = computed(() => this.perms.has(Permission.STORE_LABELS_VER));
  private pcVisto = new Set<string>();
  private pcDesde: string | undefined;

  private sub?: Subscription;
  private readonly destroyRef = inject(DestroyRef);
  private readonly zone = inject(NgZone);

  ngOnInit(): void {
    this.socket.connect();
    this.sub = this.socket.alert$.subscribe((a) => this.onAlert(a));
    if (this.canSeeFinance()) {
      this.refresh();
      // Esta campana vive en el header del layout, o sea corre en TODA pantalla
      // de la Suite. Con 'setInterval' pelado, cada ventana abierta sumaba 2
      // peticiones por minuto aunque nadie la estuviera mirando. Ver
      // 'core/utils/poll-visible'.
      encuestarVisible(60_000, () => this.refresh(), { destroyRef: this.destroyRef, zone: this.zone });
    }
    if (this.sdActivo()) {
      this.pollServicio();
      encuestarVisible(60_000, () => this.pollServicio(), { destroyRef: this.destroyRef, zone: this.zone });
    }
    // `[ETQ-AVISOS.2]` Los avisos de precio salen a las 07:30 y a las 14:00: un poll de 5 min alcanza.
    if (this.pcActivo()) {
      this.pollPrecios();
      encuestarVisible(300_000, () => this.pollPrecios(), { destroyRef: this.destroyRef, zone: this.zone });
    }
    if (this.rqActivo()) {
      this.pollRequisiciones();
      // Era el único `setInterval` pelado que quedaba acá, justo lo que advierte el comentario de
      // arriba: seguía pidiendo con la pestaña escondida. Medido el 2026-11-28 en una pestaña de
      // `/almacen/ubicaciones/asignacion` abierta 49 minutos sin tocar nada: 114 llamadas a la API,
      // y 108 no eran de esa pantalla — 49 de ellas, éstas. En sucursal, con celular y datos, eso
      // es batería y plan que se van en una cifra que nadie está mirando.
      encuestarVisible(60_000, () => this.pollRequisiciones(), { destroyRef: this.destroyRef, zone: this.zone });
    }
    // `[CAU.1.6]` Cuenta horas (el aviso empieza a las 48): cada 5 min alcanza.
    if (this.stActivo()) {
      this.pollSinTimbre();
      this.pararSinTimbre = encuestarVisible(300_000, () => this.pollSinTimbre(), { destroyRef: this.destroyRef, zone: this.zone });
    }
    // `[PQ.112.19]` El aviso del momento llega por el socket; esto es para lo que quedó de antes.
    if (this.rcActivo()) {
      this.pollReclamos();
      this.pararReclamos = encuestarVisible(300_000, () => this.pollReclamos(), { destroyRef: this.destroyRef, zone: this.zone });
    }
    if (this.devActivo()) {
      this.pollDevueltas();
      this.pararDevueltas = encuestarVisible(60_000, () => this.pollDevueltas(), { destroyRef: this.destroyRef, zone: this.zone });
    }
    // `[RE.27.C]` Alcance de sucursales para filtrar los avisos de entradas. Va
    // cacheado en el servicio (una llamada por sesión) y es best-effort: si no
    // responde, `null` deja pasar todo en vez de silenciar la campana.
    if (this.canValidarEntradas() || this.canCapturarEntradas()) {
      this.dataScope.dim('warehouse').subscribe({
        next: (d) => this.misSucursales.set(
          !d || d.mode === 'all' ? null : new Set((d.options || []).map((o) => String(o.value))),
        ),
        error: () => this.misSucursales.set(null),
      });
    }
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    // La encuesta se corta sola con el DestroyRef.
    // el socket lo administra HealthAlertToast (hermano de layout) — no desconectar aquí.
  }

  /** Trae los avisos nuevos de la mesa y los suma al feed. Best-effort: un fallo no calla la campana. */
  private pollServicio(): void {
    this.serviceDesk.notifications(this.sdDesde).subscribe({
      next: (rows) => {
        const nuevos = rows.filter((n) => !this.sdVisto.has(n.id));
        if (!nuevos.length) return;
        for (const n of nuevos) this.sdVisto.add(n.id);
        // `since` avanza al más reciente que ya se vio; el servidor devuelve estrictamente posteriores.
        this.sdDesde = rows.reduce((m, n) => (n.created_at > m ? n.created_at : m), this.sdDesde ?? '');
        const items: FeedItem[] = nuevos.map((n) => ({
          type: 'service_desk', severity: n.severity, title: n.title, message: n.message,
          at: Date.parse(n.created_at) || Date.now(), route: this.rutaServicio(n.event, n.request_id),
        }));
        this.feed.update((f) => [...items, ...f].sort((a, b) => b.at - a.at).slice(0, 20));
        // Sólo pulsa por lo posterior a la última vez que abrieron la campana (no por el histórico al cargar).
        if (items.some((i) => i.at > this.lastReadAt())) this.newSince.set(true);
      },
      // Best-effort: un fallo de red no calla la campana, vuelve a intentar en el siguiente ciclo.
      error: () => undefined,
    });
  }

  /** Trae los avisos de cambios de precio nuevos y los suma al feed. Best-effort: un fallo no calla la campana. */
  private pollPrecios(): void {
    this.etiquetas.notices(this.pcDesde).subscribe({
      next: (rows) => {
        const nuevos = rows.filter((n) => !this.pcVisto.has(n.id));
        if (!nuevos.length) return;
        for (const n of nuevos) this.pcVisto.add(n.id);
        // `since` avanza al más reciente que ya se vio; el servidor devuelve estrictamente posteriores.
        this.pcDesde = rows.reduce((m, n) => (n.created_at > m ? n.created_at : m), this.pcDesde ?? '');
        const items: FeedItem[] = nuevos.map((n) => {
          const a = avisoDePrecio(n);
          return { type: 'price_changes', severity: a.severity, title: a.title, message: a.message, at: Date.parse(n.created_at) || Date.now(), route: a.route };
        });
        this.feed.update((f) => [...items, ...f].sort((a, b) => b.at - a.at).slice(0, 20));
        // Sólo pulsa por lo posterior a la última vez que abrieron la campana (no por el histórico al cargar).
        if (items.some((i) => i.at > this.lastReadAt())) this.newSince.set(true);
      },
      // Best-effort: un fallo de red no calla la campana, vuelve a intentar en el siguiente ciclo.
      error: () => undefined,
    });
  }

  /**
   * `[PQ.35]` Lee lo que espera aprobación. La PRIMERA lectura sólo siembra lo ya visto (no avisa por
   * lo que ya estaba al abrir la Suite: eso lo dice el contador). De ahí en adelante, cada folio nuevo
   * entra al feed y, si la pestaña no se ve, sale el aviso de Windows. Best-effort: un fallo no calla
   * la campana, y el contador queda en «sin medir» hasta la primera lectura buena.
   */
  private pollRequisiciones(): void {
    this.compras.porAprobar().subscribe({
      next: (r) => {
        this.rqN.set(r.n); this.rqMonto.set(r.monto);
        const primera = this.rqVisto === null;
        const visto = this.rqVisto ?? new Set<string>();
        const nuevas = r.recientes.filter((x) => !visto.has(x.id));
        for (const x of r.recientes) visto.add(x.id);
        this.rqVisto = visto;
        if (primera || !nuevas.length) return;
        const items: FeedItem[] = nuevas.map((x) => ({
          type: 'requisicion_por_aprobar', severity: 'info',
          title: `Requisición por aprobar · ${x.folio}`,
          message: `${x.sucursal ?? 'Sin sucursal'} · ${x.que} · ${this.money(x.total_cost)}${x.pidio ? ` · la mandó ${x.pidio}` : ''}${x.de_sucursal ? ' (pedido de sucursal)' : ''}`,
          at: Date.parse(x.created_at) || Date.now(), route: '/compras/pedido?lo_pedido=1',
        }));
        this.feed.update((f) => [...items, ...f].sort((a, b) => b.at - a.at).slice(0, 20));
        this.newSince.set(true);
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          const t = nuevas.length === 1 ? items[0].title : `${nuevas.length} requisiciones por aprobar`;
          this.escritorio.mostrar(t, nuevas.length === 1 ? items[0].message : `Total pendiente: ${this.money(r.monto)}`,
            () => irConservandoPanel(this.router, '/compras/pedido?lo_pedido=1'), 'requisicion_por_aprobar');
        }
      },
      error: () => undefined,
    });
  }

  /**
   * `[CAU.1.6]` Lee los cobros sin timbre. Un fallo deja el renglón en «sin medir» (nunca en cero); un 403 para la
   * encuesta, como en las devueltas: el servidor dice que esta persona no puede, y reintentar no lo arregla.
   */
  private pollSinTimbre(): void {
    if (this.stNegado) { this.pararSinTimbre?.(); this.pararSinTimbre = null; return; }
    this.injector.get(CobrosClientesApi).sinTimbre().subscribe({
      next: (r) => { this.stN.set(r.cobros.length); this.stFallo.set(false); },
      error: (e: { status?: number } | null) => {
        if (e?.status === 403) { this.stNegado = true; this.stN.set(null); this.stFallo.set(false); this.pararSinTimbre?.(); this.pararSinTimbre = null; return; }
        this.stN.set(null); this.stFallo.set(true);
      },
    });
  }

  /** `[PQ.112.19]` Como los cobros sin timbre: un fallo se dice «sin medir», y un 403 para la encuesta. */
  private pollReclamos(): void {
    if (this.rcNegado) { this.pararReclamos?.(); this.pararReclamos = null; return; }
    this.injector.get(ReceivingClaimsService).undecided().subscribe({
      next: (r) => { this.rcN.set(r.undecided); this.rwN.set(r.waiting ?? 0); this.rcFallo.set(false); },
      error: (e: { status?: number } | null) => {
        this.rcN.set(null);
        this.rwN.set(0);
        this.rcNegado = e?.status === 403;
        this.rcFallo.set(!this.rcNegado);
        if (this.rcNegado) { this.pararReclamos?.(); this.pararReclamos = null; }
      },
    });
  }

  /**
   * [RE.83] Lee las devueltas. Al abrir la Suite entran al feed las que llegaron desde la última vez que se
   * abrió la campana (no sólo las que se devuelvan con la pestaña abierta); de ahí en adelante, cada
   * devuelta o recordatorio nuevo entra al feed y, si la pestaña no se ve, sale el aviso de Windows.
   */
  private pollDevueltas(): void {
    // `[OPS.PERM.1]` Si el servidor ya lo negó, no se pregunta: se para la encuesta (el primer 403 puede llegar
    // antes de que exista, porque la primera lectura corre al montar).
    if (this.devNegado) { this.pararDevueltas?.(); this.pararDevueltas = null; return; }
    this.entradas.devueltas().subscribe({
      next: (r) => {
        // Oficina (sube en todas): la campana no le muestra devueltas; la bandeja sigue a su alcance.
        if (r.de_sucursal === false) { this.devN.set(null); this.devOficina.set(true); return; }
        this.devN.set(r.n);
        const primera = this.devVisto === null;
        const visto = this.devVisto ?? new Set<string>();
        const llave = (x: { proof_id: string; aviso_at: string }) => `${x.proof_id}|${x.aviso_at}`;
        const nuevas = r.recientes.filter((x) => !visto.has(llave(x)) && (!primera || Date.parse(x.aviso_at) > this.lastReadAt()));
        for (const x of r.recientes) visto.add(llave(x));
        this.devVisto = visto;
        if (!nuevas.length) return;
        const items: FeedItem[] = nuevas.map((x) => ({
          type: 'entradas_devuelta', severity: 'warn',
          title: `Factura devuelta · ${warehouseName(x.sucursal)} · entrada ${x.folio}`,
          message: `${x.proveedor ?? 'Proveedor sin nombre'}${x.motivo ? ' · ' + x.motivo : ''}${x.devuelta_por ? ' · la devolvió ' + x.devuelta_por : ''}`,
          at: Date.parse(x.aviso_at) || Date.now(),
          route: `/compras/revision-facturas?bandeja=devueltas&suc=${encodeURIComponent(x.sucursal)}`,
        }));
        this.feed.update((f) => [...items, ...f].sort((a, b) => b.at - a.at).slice(0, 20));
        this.newSince.set(true);
        if (!primera && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          const t = nuevas.length === 1 ? items[0].title : `${nuevas.length} facturas devueltas`;
          this.escritorio.mostrar(t, nuevas.length === 1 ? items[0].message : 'Vuelve a subir el papel correcto.',
            () => irConservandoPanel(this.router, '/compras/revision-facturas?bandeja=devueltas'), 'entradas_devuelta');
        }
      },
      // Best-effort: un fallo no calla la campana; el contador queda en «sin medir» hasta la primera lectura.
      // ⛔ `[OPS.PERM.1]` Salvo un 403: el servidor dice que esta persona NO puede, y eso no se arregla
      // reintentando. Medido el 2026-12-10: `etiquetas.01` (rol sin COMPRAS_ENTRADAS_GESTIONAR) recibía un
      // 403 cada minuto exacto, toda la jornada. La pantalla creía tener el permiso y el servidor no; se deja
      // de preguntar hasta que la persona vuelva a entrar (y el aviso del servidor ya dice qué ruta negó).
      error: (e: { status?: number } | null) => {
        if (e?.status !== 403) return;
        this.devNegado = true;
        this.pararDevueltas?.();
        this.pararDevueltas = null;
      },
    });
  }

  /** `[OPS.PERM.1]` La encuesta de devueltas, para poder pararla si el servidor la niega. */
  private pararDevueltas: PararEncuesta | null = null;
  /** `[OPS.PERM.1]` El servidor contestó 403 a las devueltas: no se vuelve a preguntar en esta sesión. */
  private devNegado = false;

  /** A dónde lleva un aviso: lo que es de quien atiende, a la bandeja; lo demás, a sus solicitudes. */
  private rutaServicio(event: string, requestId: string | null): string {
    const deAtencion = event === 'nuevo_prioritario' || event === 'nueva_solicitud' || event === 'asignado' || event === 'reabierto' || event.startsWith('sla_');
    const base = deAtencion && this.sdPuedeAtender() ? '/servicio/bandeja' : '/servicio/solicitudes';
    return requestId ? `${base}?id=${requestId}` : base;
  }

  private onAlert(a: CommercialAlert): void {
    // `[MS.3.6]` El push de la mesa NO entra al feed: sólo adelanta la lectura del log (ver arriba).
    // Entrar por las dos vías duplicaría cada aviso.
    if (a.type === ('service_desk' as any)) { if (this.sdActivo()) this.pollServicio(); return; }
    // [RE.83] Igual que la mesa: el push sólo adelanta la lectura de las devueltas (si no, entraría dos veces).
    if (a.type === ('entradas_devuelta' as any)) { if (this.devActivo()) this.pollDevueltas(); return; }
    // Finanzas (hallazgos Maat) desactivado: no dejamos pasar sus alertas al feed en vivo.
    if (!FINANCE_NOTIF_ENABLED && a.type === ('finance_finding' as any)) return;
    // Aviso de FEED nuevo (Kepler/ContPAQi): solo a quien tiene el módulo de Finanzas.
    if (a.type === ('finance_feed' as any) && !this.canSeeFinanceFeed()) return;
    // `[RE.27.C]` Cola de órdenes de entrada: permiso del oficio + alcance de la sucursal.
    if (a.type === ('entradas_sla' as any) && !this.aplicaEntradas(a)) return;
    // `[PV.4]` Tipo de póliza incongruente: es trabajo de Contabilidad.
    if (a.type === ('polizas_tipo' as any) && !this.canSeeTipoPoliza()) return;
    /**
     * `[GX.26]` El vale resuelto NO se filtra acá, y es a propósito: el servidor ya lo
     * mandó al cuarto de UNA persona, así que si llegó es porque es suyo. Filtrarlo por
     * permiso además lo escondería justo a quien tiene que verlo -- el capturista, que
     * por lo general no tiene ningún permiso de Finanzas.
     */
    const at = Date.parse(a.emitted_at) || Date.now();
    this.feed.update((f) => [{ type: a.type, severity: a.severity, title: a.title, message: a.message, at, route: a.data?.route }, ...f].slice(0, 20));
    this.newSince.set(true);
    // [PQ.112.19] El aviso queda en la lista y el conteo se pone al día.
    if (['recepcion_no_cuadra', 'recepcion_detenida'].includes(a.type as string) && this.rcActivo()) this.pollReclamos();
    // Una alerta financiera implica hallazgos nuevos → refresca el conteo.
    if (a.type === ('finance_finding' as any) && this.canSeeFinance()) this.refresh();
  }

  /**
   * `[RE.27.C]` ¿Este aviso de entradas es para mí?
   *
   * Dos preguntas, en orden: el oficio (revisar pide `_VALIDAR`, capturar pide
   * `_GESTIONAR` — son trabajos distintos y muchas veces de personas distintas)
   * y la sucursal.
   */
  private aplicaEntradas(a: CommercialAlert): boolean {
    const tipo = a.data?.tipo;
    const puede = tipo === 'captura' ? this.canCapturarEntradas() : this.canValidarEntradas();
    if (!puede) return false;
    const mias = this.misSucursales();
    const suc = a.data?.sucursal ? String(a.data.sucursal) : null;
    // Sin alcance resuelto (o alcance total) no se filtra; un aviso sin sucursal
    // tampoco se esconde: no poder decidir no es motivo para callarlo.
    if (!mias || !suc) return true;
    return mias.has(suc);
  }

  private refresh(): void {
    this.findingsSvc.stats().subscribe({
      next: (s) => { this.criticos.set(s.criticos || 0); this.pendientes.set(s.pendientes || 0); this.montoRiesgo.set(s.monto_en_riesgo || 0); },
      error: () => {},
    });
    this.actionsSvc.list('pending_approval').subscribe({
      next: (rows) => this.accionesPend.set(rows?.length || 0),
      error: () => {},
    });
  }

  toggle(): void {
    const willOpen = !this.open();
    this.open.set(willOpen);
    if (willOpen) { this.markRead(); if (this.canSeeFinance()) this.refresh(); if (this.rqActivo()) this.pollRequisiciones(); if (this.devActivo() && !this.devNegado) this.pollDevueltas(); if (this.stActivo() && !this.stNegado) this.pollSinTimbre(); if (this.rcActivo() && !this.rcNegado) this.pollReclamos(); }
  }
  close(): void { this.open.set(false); }

  private markRead(): void {
    const now = Date.now();
    this.lastReadAt.set(now);
    localStorage.setItem('cxp_notif_read_at', String(now));
    this.newSince.set(false);
  }

  // Hallazgos y acciones se abren con <a routerLink>: una alerta de la campana
  // es justo lo que querés abrir AL LADO de lo que estabas haciendo (ADR-078).
  goFeed(it: FeedItem): void { this.close(); if (it.route) irConservandoPanel(this.router, it.route); }

  icon(it: FeedItem): string {
    switch (it.type) {
      case 'finance_finding': return 'pi-flag';
      case 'large_order': return 'pi-shopping-cart';
      case 'order_confirmed': case 'order_fulfilled': return 'pi-check-circle';
      case 'low_stock_critical': return 'pi-box';
      case 'vip_inactive': return 'pi-user';
      case 'db_health': return 'pi-database';
      case 'finance_feed': return 'pi-sync';
      // `[RE.27.C]` La cola de entradas: es trabajo esperando, no un dato nuevo.
      case 'entradas_sla': return 'pi-clock';
      // `[PV.4]` Tipo de póliza: es una clasificación mal puesta, no un dato nuevo.
      case 'polizas_tipo': return 'pi-tags';
      // `[GX.26]` La decisión sobre TU vale: llegó una respuesta, no una tarea.
      case 'vale_resuelto': return 'pi-verified';
      // `[MS.3.6]` Mesa de Servicio: una solicitud que se movió o que espera a alguien.
      case 'service_desk': return 'pi-ticket';
      // `[ETQ-AVISOS.2]` Cambios de precio: hay etiquetas del anaquel que quedaron viejas.
      case 'price_changes': return 'pi-tag';
      // `[PQ.35]` Una requisición espera tu autorización.
      case 'requisicion_por_aprobar': return 'pi-inbox';
      default: return 'pi-bell';
    }
  }
  sevColor(s: 'info' | 'warn' | 'critical'): string {
    return s === 'critical' ? 'var(--bad-fg)' : s === 'warn' ? 'var(--warn-fg)' : 'var(--info-fg, currentColor)';
  }
  money(n: number): string { return Number(n || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }); }
  ago(at: number): string {
    const s = Math.max(0, Math.floor((Date.now() - at) / 1000));
    if (s < 60) return 'ahora'; if (s < 3600) return `${Math.floor(s / 60)}m`;
    if (s < 86400) return `${Math.floor(s / 3600)}h`; return `${Math.floor(s / 86400)}d`;
  }
}
