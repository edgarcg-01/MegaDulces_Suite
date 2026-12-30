import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  Renderer2,
  computed,
  effect,
  inject,
  signal,
  DOCUMENT
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, NavigationEnd, Router, RouterModule, UrlTree } from '@angular/router';
import { MenuModule } from 'primeng/menu';
import type { Menu } from 'primeng/menu';
import type { MenuItem } from 'primeng/api';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs/operators';
import { AuthService } from '../../../core/services/auth.service';
import { branchName } from '../../../core/constants/store-branches';
import { PermissionsService } from '../../../core/services/permissions.service';
import { ThemeService } from '../../../core/services/theme.service';
import { DataUpdateService } from '../../../core/services/data-update.service';
import { WebSocketService } from '../../../core/services/websocket.service';
import { HapticService } from '../../../core/services/haptic.service';
import { CountFocusService } from '../../../core/services/count-focus.service';
import { Permission } from '../../../core/constants/permissions';
// `[SN.4]` El proyecto y el espacio activos salen del mapa de la suite (ADR-061), no de una
// union hardcodeada + cadena de `startsWith`. Es lo que permite la migaja Espacio › Proyecto ›
// Página con las etiquetas de negocio de la spec ("Configuración de la suite", "Punto de Venta").
import { LANDING_ROUTE, resolveProjectForUrl } from '../../../core/constants/suite-map';
import { construirMigas, type Miga } from './layout-crumbs';
import { ordenarParaBarraMovil } from './layout-barra-movil';
import { ModoDetalle, MultitareaService } from '../../../core/services/multitarea.service';
// WMS.1 — fuente única de áreas/tabs del proyecto Almacén: el sidebar deriva
// sus items de acá para que nunca se desincronice de la barra de tabs.
import { ALMACEN_AREAS, almacenLandingCandidates, resolveAlmacenArea } from '../../almacen/almacen-tabs';
import type { PageTab } from '../../../shared/components/page-tabs/page-tabs.component';
import { areaDeLaUrl, pestanaVisible, primeraPestanaVisible, urlEnPestanas } from '../../../shared/components/page-tabs/pestanas-de-area';
import { GASTOS_TABS } from '../../finanzas/gastos-tabs';
import { RECLUTAMIENTO_TABS } from '../../rh/reclutamiento-tabs';
import { PAGOS_VIAJE_TABS } from '../../logistica/pagos-viaje-tabs';
import { COSTO_UNIDAD_TABS } from '../../logistica/costo-unidad-tabs';
import { CAJA_TABS } from '../../finanzas/caja-tabs';
import { PAGOS_TABS } from '../../finanzas/pagos-tabs';
import { CORTES_ARQUEOS_TABS, CORTES_ARQUEOS_LABEL } from '../../finanzas/cortes-arqueos-tabs';
import { BANCOS_CONCILIACION_TABS, BANCOS_CONCILIACION_LABEL } from '../../finanzas/bancos-conciliacion-tabs';
import { DEUDA_PROVEEDORES_TABS, DEUDA_PROVEEDORES_LABEL } from '../../finanzas/deuda-proveedores-tabs';
import { LIBROS_CONTABLES_TABS, LIBROS_CONTABLES_LABEL } from '../../finanzas/libros-contables-tabs';
import { MAAT_TABS, MAAT_LABEL } from '../../finanzas/maat-tabs';
import { REPORTES_GENERALES_TABS } from '../../comercial/reports-tabs';
import { RUTA_DIRECTA_TABS, RUTA_DIRECTA_LABEL } from '../../comercial/ruta-directa-tabs';
import { ANALYTICS_TABS, ANALYTICS_LABEL } from '../../comercial/analytics-tabs';
import { CUSTOMERS_TABS } from '../../comercial/customers-tabs';
import { PRECIOS_APARTADO_TABS, PRECIOS_APARTADO_LABEL } from '../../comercial/precios-apartado-tabs';
import { VENDEDORES_TABS, VENDEDORES_LABEL } from '../../comercial/vendedores-tabs';
import { VENTAS_RENTABILIDAD_TABS, VENTAS_RENTABILIDAD_LABEL } from '../../comercial/ventas-rentabilidad-tabs';
import { PROMOS_TABS } from '../../comercial/promos-tabs';
import { TELEMARKETING_TABS } from '../../comercial/telemarketing-tabs';
import { CATALOGO_TABS } from '../../compras/catalogo-tabs';
import { APLICACION_LABEL, APLICACION_ROUTE, ORDEN_COMPRA_LABEL, ORDEN_COMPRA_TABS, ORDEN_ENTRADA_LABEL, ORDEN_ENTRADA_TABS, PEDIDO_LABEL, PEDIDO_TABS, VALE_ENTRADA_LABEL, VALE_ENTRADA_TABS } from '../../compras/cadena-compra-tabs';
import { PARAMETROS_COMPRA_TABS, PARAMETROS_COMPRA_LABEL } from '../../compras/parametros-compra-tabs';
import { PROVEEDORES_TABS, PROVEEDORES_LABEL } from '../../compras/proveedores-tabs';
import { ALERTAS_ABASTO_TABS, ALERTAS_ABASTO_LABEL } from '../../compras/alertas-abasto-tabs';
import { PAGO_PROVEEDOR_TABS, PAGO_PROVEEDOR_LABEL } from '../../compras/pago-proveedor-tabs';
import { COSTOS_COMPRA_TABS, COSTOS_COMPRA_LABEL } from '../../compras/costos-compra-tabs';
import { ANALISIS_TABS } from '../../tienda/analisis/analisis-tabs';
import { ARQUEO_TABS } from '../../tienda/arqueo-tabs';
import { ETIQUETAS_TABS } from '../../tienda/etiquetas-tabs';
import { HealthAlertToastComponent } from './health-alert-toast.component';
import { NotificationsBellComponent } from './notifications-bell.component';

/** Clave interna de proyecto de este layout: indexa los `*NavGroups` escritos a mano (deuda SN). */
type LayoutProject = 'trademk' | 'mkt' | 'comercial' | 'admin' | 'logistica' | 'tienda' | 'reparto' | 'finanzas' | 'contabilidad' | 'almacen' | 'compras' | 'telemarketing' | 'desarrolladores' | 'servicio' | 'rh' | 'sucursal' | 'tareas' | 'vales';

/** `AuthzProject.id` → clave interna. Lo que no está acá (whatsapp) cae al default. */
const PROJECT_KEY: Readonly<Record<string, LayoutProject>> = {
  trade: 'trademk',
  pdv: 'tienda',
  comercial: 'comercial',
  admin: 'admin',
  logistica: 'logistica',
  reparto: 'reparto',
  finanzas: 'finanzas',
  contabilidad: 'contabilidad',
  almacen: 'almacen',
  compras: 'compras',
  // `[E.13]` El id del árbol es `televenta` (histórico) y la clave interna `telemarketing`,
  // que es como se llama el canal en el ERP y en la URL. Sin esta entrada el proyecto caía
  // al default `trademk` y el sidebar le habría mostrado el nav de Trade Marketing.
  televenta: 'telemarketing',
  desarrolladores: 'desarrolladores',
  servicio: 'servicio',
  rh: 'rh',
  // `[AB.46]` Pendientes de sucursal: módulo propio.
  sucursal: 'sucursal',
  // `[MDT.3]` Tareas por puesto (migración de MDTask): sin esta entrada caería al nav de Trade.
  tareas: 'tareas',
  // `[MDT.3.4]` Vales de servicio (migración de MDTask): sin esta entrada caería al nav de Trade.
  vales: 'vales',
  // `[MKT.20]` MKT es proyecto propio desde `[MKT.0]` (2026-09-28), pero aquí faltaba: caía al default
  // `trademk` y Mercadotecnia veía el menú de Auditoría en ruta (Dashboard, Captura Diaria, Mapas…).
  mkt: 'mkt',
};

interface NavItem {
  label: string;
  icon: string;
  route: string;
  /**
   * Ausente = **sin compuerta**: lo ve cualquiera con sesión. Sólo para items cuya RUTA
   * tampoco pide permiso (`canActivate: []`); si la ruta gatea y el item no, el menú
   * ofrece una puerta que rebota. Hoy el único caso es «Gastos» (`[GX.17]`).
   */
  permission?: Permission;
  /**
   * Si está set, el item es visible si el usuario tiene CUALQUIERA de estas
   * perms (OR). Reemplaza a `permission` para el gate. Útil en superficies
   * que sirven a dos roles (ej. Movimientos: inventario o prevención).
   */
  anyOf?: Permission[];
  /**
   * `[RH.13.5]` Si el usuario tiene CUALQUIERA de estas, el item NO sale: lo que abre ya vive dentro de otra pantalla
   * que esa persona sí ve (Incidencias y Relojes dentro de Asistencia). Quien no la ve —Contabilidad con
   * Incidencias— conserva su entrada. Pesa más que `anyOf`, también para el god-mode (que ve la pantalla que lo contiene).
   */
  exceptAnyOf?: Permission[];
  /**
   * `[PAS.3.1]` Sólo con la llave EXPLÍCITA: el god-mode no la abre (espeja `@SinGodMode()` del servidor).
   * Sin esto un admin vería la entrada y la pantalla le daría «sin acceso».
   */
  explicit?: boolean;
  /**
   * Si es `true`, `routerLinkActive` solo matchea cuando la URL es
   * exactamente `route` (no sub-rutas). Necesario para `/dashboard`, que
   * como root sería prefix de TODAS las otras rutas.
   */
  exact?: boolean;
  /**
   * Fase WMS.1 — item de **área** del proyecto Almacén. Se marca activo cuando
   * la URL resuelve a esta área, no por prefijo del propio `route`: un área
   * cubre rutas que NO comparten prefijo (`/almacen/warehouses`,
   * `/almacen/dead-stock`, `/almacen/inventory-health`…).
   *
   * Usa el MISMO resolvedor que la barra de tabs (`resolveAlmacenArea`, prefijo
   * más largo). Con prefijos sueltos, `/almacen/inventory` marcaba
   * **Inventario** y **Conteo** a la vez, porque `/almacen/inventory/sessions`
   * también empieza con `/almacen/inventory/`.
   */
  activeAreaKey?: string;
  /**
   * `[GX.80]` Item de un **área con pestañas** (ej. «Gastos»): UNA entrada en el menú para varias
   * pantallas que se cambian con la barra de arriba. Con `tabs`:
   *  · se ve si la persona ve AL MENOS una pestaña — la misma regla que la barra
   *    (`pestanas-de-area.ts`), así el menú nunca ofrece un área en la que no puede entrar;
   *  · lleva a la PRIMERA pestaña que la persona ve (`route` queda sólo como valor por omisión);
   *  · se marca activo en cualquiera de las pantallas del área, no sólo en la de su `route`.
   */
  tabs?: readonly PageTab[];
  /**
   * `[MOV]` Lugar en la **barra inferior del celular** (1 = primero). Sin esto, la barra toma
   * los primeros 4 del menú en su orden de escritorio. Se pone SÓLO con uso medido **en
   * celular**; los items sin `movil` rellenan en el orden del menú.
   *
   * ⛔ La medida es por DISPOSITIVO: `commercial.portal_telemetry_events` (ruta + user agent),
   * en persona-días. NO `analytics.ui_usage`, que no sabe de qué aparato vino la llamada: con
   * ella el Arqueo entró primero en Tienda y en celular se abre 9 persona-días contra 685 en
   * computadora (2026-11-13). La barra sólo existe en el celular.
   */
  movil?: number;
}

/**
 * ⛔ `[NAV.1]` **Acá vivía `navDeTabs`, que APLANABA la barra de un sub-módulo en N items de
 * sidebar. Se retiró el 2026-10-12 porque resolvía el problema correcto con la forma
 * equivocada, y la forma equivocada tenía un costo visible.**
 *
 * Su diagnóstico sigue siendo cierto y hay que conservarlo: medido el 2026-10-09 sobre los 14
 * archivos `*-tabs.ts`, **81 pantallas vivían SÓLO en una pestaña** y no aparecían en ningún
 * sidebar — *una pantalla que no está en el sidebar, para quien no conoce la pestaña, no
 * existe* (`[AU.3]`/`[AU.4]`). Derivar en vez de copiar era lo correcto.
 *
 * ⭐ Lo que estaba mal era el DESTINO de la derivación. Proyectar cada pestaña a un renglón
 * propio puso al padre y a sus hijas como hermanos en la misma lista: «Control de margen»
 * (`/comercial/precios`) junto a «Motor», «Competencia» y «Experimentos»
 * (`/comercial/precios/*`), cuatro renglones para un sub-módulo. Medido el 2026-10-12: el
 * sidebar ofrecía **155 items visibles y 30 de ellos eran hijos de otro que ya estaba ahí**.
 *
 * La forma correcta ya existía en este mismo archivo desde `[GX.80]`: **`NavItem.tabs`** — UNA
 * entrada que se ve si la persona ve al menos una pestaña, lleva a la primera que puede ver
 * (`conDestino`) y queda activa en cualquiera de ellas. Alcance idéntico, un renglón.
 *
 * ⚠️ Si alguna vez hace falta volver a aplanar, la pregunta previa es *¿esta pantalla es un
 * sub-módulo o una pestaña de otro?* — y si es pestaña, su entrada es la de su padre.
 */

@Component({
  selector: 'app-layout',
  standalone: true,
  imports: [CommonModule, RouterModule, MenuModule, HealthAlertToastComponent, NotificationsBellComponent],
  templateUrl: './layout.component.html',
  styleUrls: ['./layout.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LayoutComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private perms = inject(PermissionsService);
  private router = inject(Router);
  /** `[MT.5]` La ruta del ÁREA: es el nivel donde vive el outlet `panel`. */
  private readonly rutaDelArea = inject(ActivatedRoute);

  themeService = inject(ThemeService);
  private renderer = inject(Renderer2);
  private document = inject(DOCUMENT);
  private dataUpdateService = inject(DataUpdateService);
  private wsService = inject(WebSocketService);
  private haptic = inject(HapticService);
  private countFocus = inject(CountFocusService);

  // Modo foco del conteo físico: oculta todo el chrome de navegación.
  countFocusActive = this.countFocus.active;

  // ── Auth ──────────────────────────────────────────────────────────
  user = this.authService.user;

  /**
   * Qué se muestra al lado del rol. Para el personal de tienda, su SUCURSAL; para
   * el resto, la zona de trade marketing.
   *
   * Antes siempre mostraba `zona`, y a una cajera de Padre Hidalgo le decía
   * "CAJERO · LA PIEDAD RD" — que es su zona comercial, pero ella lo lee como su
   * tienda. Poner el nombre equivocado de la sucursal arriba de una pantalla donde
   * se sella efectivo es peor que no poner nada.
   */
  readonly contexto = computed(() => {
    const u = this.user();
    return u?.warehouse_code ? branchName(u.warehouse_code) : (u?.zona || '');
  });

  // ── UI state ─────────────────────────────────────────────────────
  /** Drawer móvil abierto (overlay). En desktop no aplica. */
  sidebarOpen = signal(false);

  /**
   * Estado de hover/focus del sidebar en desktop. Conjuntamente con
   * `sidebarFocused` componen `sidebarExpanded`. Tener dos signals separados
   * evita que el sidebar se colapse mientras el usuario navega con Tab
   * (focus dentro) aunque haya salido del hover físico del mouse.
   */
  sidebarHover = signal(false);
  sidebarFocused = signal(false);

  /**
   * Modalidad del último input del usuario (teclado vs pointer). Necesario
   * para emular `:focus-visible` en TS: cuando el usuario CLICKEA un nav-item,
   * el `<a>` retiene focus tras la navegación y nuestro `(focusin)` disparaba
   * `sidebarFocused = true`, dejando el sidebar pegado expandido aunque
   * sacaras el mouse. Con esta flag, solo expandimos por focus si el focus
   * vino de Tab/Shift+Tab (teclado real).
   */
  private keyboardFocus = false;

  /** Menú del avatar de usuario en el topbar (sincronizado con onShow/onHide). */
  userMenuOpen = signal(false);
  /** `[MT.3]` Multitarea: la accion y la preferencia del boton del header. */
  readonly multitarea = inject(MultitareaService);

  private readonly mobileMql =
    typeof window !== 'undefined'
      ? window.matchMedia('(max-width: 1023.98px)')
      : null;

  isMobile = signal(this.mobileMql?.matches ?? false);

  private readonly mobileMqlListener = (e: MediaQueryListEvent): void => {
    this.isMobile.set(e.matches);
  };

  /**
   * "Expandido" = se muestran labels + secciones completas.
   * - Mobile: lo controla el drawer (`sidebarOpen`)
   * - Desktop: hover sobre el sidebar O focus de teclado dentro
   * Patrón VS Code/Discord: el sidebar mantiene su rail de iconos siempre
   * visible y se expande SOBRE el contenido (no empuja).
   */
  sidebarExpanded = computed(() => {
    if (this.isMobile()) return this.sidebarOpen();
    return this.sidebarHover() || this.sidebarFocused();
  });

  // ── Data Update / WS ──────────────────────────────────────────────
  wsConnected = this.wsService.connected;

  // ── Router-aware signal — alimenta `currentPageTitle` y permite
  // resaltado del item activo con `routerLinkActive` en el template.
  private currentUrl = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  // ── Effects ──────────────────────────────────────────────────────
  constructor() {
    effect(() => {
      if (this.themeService.isMonochrome()) {
        this.renderer.addClass(this.document.body, 'theme-monochrome');
      } else {
        this.renderer.removeClass(this.document.body, 'theme-monochrome');
      }
    });
  }

  /**
   * `[SW.2]` **El tiempo real se enciende sólo donde sus eventos significan algo.**
   *
   * `LayoutComponent` es UNA sola y la comparten **13 árboles de rutas** (dashboard, comercial,
   * finanzas, presupuesto, contabilidad, compras, almacén, tienda, logística, admin, reparto…).
   * Como `ngOnInit` llamaba a `dataUpdateService.init()` sin mirar dónde está el usuario, **entrar
   * a cualquiera de las 13 abría una conexión socket.io** con toda su maquinaria de reconexión.
   *
   * ⛔ Y lo que ese socket escucha son **eventos de CAPTURA** (`capture:created/synced/deleted`):
   * auditoría de ruta, o sea el mundo de `/dashboard`. En `/comercial/tickets`, en Finanzas o en
   * Compras esa conexión no puede traer nada que la pantalla use — es costo sin destinatario.
   *
   * Reportado por 0Sistemas mirando la traza de red de `/comercial/tickets`.
   *
   * ⚠️ El banner «hay capturas nuevas» **no se pierde**: vive donde viven las capturas. Lo que se
   * evita es prometerlo —y pagar la conexión— en 12 proyectos que no las tienen.
   */
  private tiempoRealAplica(): boolean {
    return this.router.url.startsWith('/dashboard');
  }

  ngOnInit(): void {
    // `[MT.5]` ⛔ Acá se registraba ESTA ruta (el área) como el nivel del outlet
    // `panel`. Ya no: el outlet se mudó a la raíz y lo registra el shell. Si el
    // layout siguiera registrando la suya, pisaría la del shell —el padre corre
    // primero— y los enlaces al panel volverían a armarse un nivel adentro, que
    // es exactamente lo que hacía que el split muriera al cambiar de área.
    // ⛔ La condición va acá y no dentro de `init()`: el servicio es `providedIn: 'root'` y lo
    // usan otros; el que sabe en qué pantalla está el usuario es la shell, no el servicio.
    if (this.tiempoRealAplica()) this.dataUpdateService.init();
    this.mobileMql?.addEventListener('change', this.mobileMqlListener);
  }

  ngOnDestroy(): void {
    // `destroy()` se llama igual: es idempotente y no cuesta nada, y así no hay que recordar
    // en qué rama se encendió. Encender condicional y apagar incondicional es el lado seguro.
    this.dataUpdateService.destroy();
    this.mobileMql?.removeEventListener('change', this.mobileMqlListener);
    // `[MT.5]` Se apaga al salir: el panel vive en la raíz y sobrevive a este layout.
    // Dejarlo prendido haría que el kiosco de un área se le pegara a la pantalla siguiente.
    this.multitarea.declararKiosco(false);
  }

  /**
   * `[MT.5]` El kiosco lo deduce el layout —de cuántos items le quedan en el nav— y lo
   * necesita el panel, que vive en la raíz y no ve esa cuenta. Se declara en vez de pasarse
   * por input porque entre los dos ya no hay relación de padre a hijo.
   */
  private readonly declararKiosco = effect(() => this.multitarea.declararKiosco(this.isRestricted()));

  /**
   * `[SW.2]` El punto de «conectado en tiempo real» sólo se pinta donde hay tiempo real. Antes se
   * mostraba en las 13, y en 12 de ellas decía **rojo permanente** — un indicador que siempre
   * está en falla enseña a ignorar los indicadores.
   */
  readonly muestraTiempoReal = computed(() => this.tiempoRealAplica());

  // `[HF.1]` `dismissPendingUpdate()` se fue con su botón: sólo apagaba su propio
  // indicador. El motivo completo está donde vivía el botón, en la plantilla.

  // ── Listeners ────────────────────────────────────────────────────
  /**
   * Escape listener: short-circuit en el primer check, evita procesar la
   * tecla cuando el sidebar mobile no está abierto. Esto importa porque
   * Angular registra UN listener por instancia del component a nivel del
   * `document` — sin el short-circuit, cada tecla del usuario en un form
   * pasa por la lógica de modo/sidebar inútilmente.
   */
  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (!this.sidebarOpen() || !this.isMobile()) return;
    this.closeSidebar();
  }

  /**
   * Trackers de modalidad del input. Cualquier keydown de Tab marca al
   * usuario como "navegando con teclado"; cualquier pointerdown lo desmarca
   * (y además colapsa el sidebar si estaba abierto por focus, para que el
   * hover sea quien decida desde ese momento).
   */
  @HostListener('document:keydown', ['$event'])
  onAnyKeydown(e: KeyboardEvent): void {
    if (e.key === 'Tab') this.keyboardFocus = true;
  }

  @HostListener('document:pointerdown')
  onAnyPointerDown(): void {
    this.keyboardFocus = false;
    // Si veníamos con sidebarFocused (Tab previo) y ahora el usuario tomó
    // el mouse, devolvemos el control al hover — sin esto, el sidebar
    // quedaba pegado abierto al alternar entre teclado y mouse.
    if (this.sidebarFocused()) this.sidebarFocused.set(false);
  }

  // ── Sidebar ───────────────────────────────────────────────────────
  /** Solo aplica en mobile (drawer). En desktop el hover decide. */
  openSidebar(): void {
    this.sidebarOpen.set(true);
  }
  closeSidebar(): void {
    this.sidebarOpen.set(false);
  }

  /**
   * Hover handlers — solo activan en desktop. En mobile el sidebar es
   * drawer controlado por sidebarOpen, así que ignoramos el hover ahí.
   *
   * `onSidebarFocusIn` se gatea por `keyboardFocus`: si el focus vino de
   * un click (pointerdown previo bajó la flag a false), NO mantenemos el
   * sidebar expandido — solo el hover decide. Esto soluciona el bug en
   * que clickear un nav-item dejaba el `<a>` con focus y el sidebar pegado
   * abierto aunque el mouse saliera.
   */
  onSidebarEnter(): void {
    if (!this.isMobile()) this.sidebarHover.set(true);
  }
  onSidebarLeave(): void {
    if (!this.isMobile()) this.sidebarHover.set(false);
  }
  onSidebarFocusIn(): void {
    if (!this.isMobile() && this.keyboardFocus) this.sidebarFocused.set(true);
  }
  onSidebarFocusOut(): void {
    if (!this.isMobile()) this.sidebarFocused.set(false);
  }

  // ── Nav items por proyecto ────────────────────────────────────────
  // Cada proyecto tiene su propio set. El shell elige cuál mostrar según
  // el URL prefix actual (/dashboard, /comercial, /admin).
  // Sección "Trade": auditoría de ejecución en ruta (exhibiciones, scoring, reportes).
  private tradeMkNavItems: NavItem[] = [
    { label: 'Dashboard',         icon: 'pi pi-th-large',      route: '/dashboard',                      permission: Permission.REPORTES_VER_PROPIO,   exact: true },
    { label: 'Venta al detalle',  icon: 'pi pi-chart-line',    route: '/dashboard/ventas-detalle',       permission: Permission.STORE_ANALYTICS_VER   },
    { label: 'Captura Diaria',    icon: 'pi pi-pencil',        route: '/dashboard/captures',             permission: Permission.VISITAS_REGISTRAR     },
    { label: 'Reportes',          icon: 'pi pi-chart-bar',     route: '/dashboard/reports',              permission: Permission.REPORTES_VER_PROPIO   },
    { label: 'Seguimiento',       icon: 'pi pi-chart-line',    route: '/dashboard/seguimiento',          permission: Permission.VER_SEGUIMIENTO       },
    { label: 'Mapa de Campo',     icon: 'pi pi-map',           route: '/dashboard/field-map',            permission: Permission.RUTAS_VER             },
    { label: 'Auditoría de ruta', icon: 'pi pi-check-circle',  route: '/dashboard/route-audit',          permission: Permission.RUTAS_VER             },
    { label: 'Mapa Comercial',    icon: 'pi pi-map-marker',    route: '/dashboard/commercial-map',       permission: Permission.COMMERCIAL_MAP_VER    },
    { label: 'Supervisor IA',     icon: 'pi pi-sparkles',      route: '/dashboard/supervisor-ai',        permission: Permission.SUPERVISOR_AI_VER     },
    { label: 'Asignación Diaria', icon: 'pi pi-calendar-plus', route: '/dashboard/daily-assignments',    permission: Permission.USUARIOS_ASIGNAR_RUTA },
    { label: 'Tiendas',           icon: 'pi pi-building',      route: '/dashboard/stores',               permission: Permission.TIENDAS_VER           },
  ];

  /**
   * `[MKT.20]` El menú de MKT: una sola entrada (antes vivía en el de Auditoría en ruta, `[NAV.1]`).
   * Las secciones se cambian desde la lista de la propia pantalla (`app-page-tabs` variante menú).
   * `[MKT.67]` (2026-12-03, pendiente del PM): ahora son Ranking · Acuerdos · Sell-out, cada una con su entrada.
   */
  private mktNavItems: NavItem[] = [
    // `[PAM.1.5]` R1.1 El calendario del mes va primero: es donde converge el trabajo de Mercadotecnia.
    {
      label: 'Calendario', icon: 'pi pi-calendar', route: '/mkt/calendario',
      anyOf: [Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR],
    },
    // `[MKT.57]` Entra por /mkt: el inicio manda a la primera pantalla que la persona ve (el Ranking para
    // Mercadotecnia), no a /mkt/promotions, que está vacía.
    // `[MKT.67]` (2026-12-03, pendiente del PM): de «Promociones MKT» sólo queda el Ranking, y la entrada dice eso.
    { label: 'Ranking', icon: 'pi pi-trophy', route: '/mkt/ranking', tabs: PROMOS_TABS },
    // `[PAM.1.7]` R1.3 Lo que cada proveedor compromete en su año, junto a los acuerdos que lo firman. Las dos
    // claves de su ruta y de la API: quien sube evidencia de su plaza no entra al plan.
    {
      label: 'Planes', icon: 'pi pi-briefcase', route: '/mkt/planes',
      anyOf: [Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR],
    },
    // `[MKT.67]` «Acuerdos» (MKTN001 + expediente, donde está «Nueva promoción») con entrada propia. Las tres
    // audiencias de su ruta (`app.routes.ts`): Mercadotecnia ve/gestiona y la plaza sube su evidencia.
    {
      label: 'Acuerdos', icon: 'pi pi-file-edit', route: '/mkt/acuerdos',
      anyOf: [Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR, Permission.MKT_AGREEMENT_EVIDENCE_SUBIR],
    },
    // `[MKT.69]` (PM, 2026-12-04): el sell-out se queda en el módulo de MKT. Es la MISMA pantalla de Comercial ›
    // Reportes de venta montada en `/mkt/sell-out` (sin copia): Mercadotecnia no sale de su menú. Antes ([MKT.60])
    // este renglón mandaba a `/comercial/sell-out` y cambiaba el menú lateral a Comercial.
    { label: 'Sell-out', icon: 'pi pi-chart-bar', route: '/mkt/sell-out', permission: Permission.COMMERCIAL_SELLOUT_VER },
  ];

  private tradeMkAdminItems: NavItem[] = [
    { label: 'Catálogos',   icon: 'pi pi-sliders-h',  route: '/dashboard/admin/catalogs/conceptos',   permission: Permission.CATALOGO_GESTIONAR    },
    { label: 'Planograma',  icon: 'pi pi-list',       route: '/dashboard/admin/planograma',           permission: Permission.PLANOGRAMAS_GESTIONAR },
  ];

  // Comercial agrupado por dominio (el shell renderiza una sección por grupo).
  // ⭐ `[NAV.8]` (2026-10-27, pedido de Edgar: «rediseñemos también los módulos de /comercial/»):
  // de 18 renglones a 11, para que el sidebar quepa sin scroll (~1,262 px → ~926 px), las mismas
  // pantallas. Uso medido (telemetría de la suite, 30 días, 750 visitas): Reportes de venta 554 ·
  // Ruta Directa 100 · Centro de Control 36 · Pedidos 18 · Rentabilidad 15; cinco renglones con 0.
  // Lo que se plegó, cada pestaña con SU permiso (la entrada se ve si ves alguna, y lleva a la
  // primera visible): Precios = Listas + Control de margen · Vendedores = Cartera + Cierre de ruta +
  // Ventas de vendedor · Ventas y rentabilidad · Analítica comercial absorbe al Centro de Control
  // (era la misma pantalla que su pestaña «En vivo») y a Razonamiento. Las barras las pintan las
  // páginas ANTES de plegar (lección de `[NAV.2]`); cada conjunto tiene nombre propio (`[AUD-A5]`).
  // `[NAV.8.2]` Facturación entra como renglón (con la barra que pinta su página) y Empuje (Thot)
  // pasa a pestaña de Analítica: siguen siendo 11.
  private comercialNavGroups: { title: string; items: NavItem[] }[] = [
    {
      // `[NAV.8.2]` Se llamaba «Ventas», igual que el proyecto que la migaja pone entre el espacio y
      // la página («Comercial / Ventas / Ruta Directa»): parecía que Ruta Directa vivía en este grupo.
      title: 'Venta y clientes',
      items: [
        { label: 'Pedidos',           icon: 'pi pi-file-edit',  route: '/comercial/orders',         permission: Permission.COMMERCIAL_ORDERS_VER },
        // [NAV.1] Clientes y Clientes 360 son la misma ficha en dos vistas: una entrada, dos pestañas.
        { label: 'Clientes', icon: 'pi pi-users', route: '/comercial/customers', tabs: CUSTOMERS_TABS },
        // `[ALC]` Alta de clientes: la captura la caja, los encargados y los vendedores; el crédito lo
        // decide Crédito y Cobranza en la misma bandeja (por eso cualquiera de las llaves); `_VER`
        // `[ALC.0.6]` sólo consulta.
        { label: 'Alta de clientes', icon: 'pi pi-user-plus', route: '/comercial/alta-clientes',
          anyOf: [Permission.COMMERCIAL_ALTA_CLIENTES, Permission.COMMERCIAL_ALTA_CLIENTES_CREDITO, Permission.COMMERCIAL_ALTA_CLIENTES_VER] },
        // `[ALC.10.4.1]` Cuánto falta para la meta del catálogo; de aquí se llega a decidir y a corregir.
        { label: 'Avance de clientes', icon: 'pi pi-chart-bar', route: '/comercial/avance-clientes',
          anyOf: [Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER] },
        // `[ALC.7.3]` Lo que dice cada sucursal de un mismo cliente. Pide la llave de escritura en
        // Kepler porque lo que abre es el dictamen de Crédito y Cobranza, no una consulta.
        { label: 'Fichas que no coinciden', icon: 'pi pi-exclamation-triangle', route: '/comercial/fichas-que-no-coinciden',
          anyOf: [Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER] },
        // [TK.2] Va en Ventas y no en Reportes: no es un reporte, es la consulta de UN documento
        // para reimprimírselo al cliente que lo está pidiendo. Al lado de "Documentos"
        // (Reportes) hay solape aparente, pero aquél lista facturas de telemarketing con su
        // cartera y éste busca cualquier folio de cualquier canal — por eso tienen permisos
        // distintos.
        { label: 'Tickets',           icon: 'pi pi-receipt',    route: '/comercial/tickets',        permission: Permission.COMMERCIAL_TICKETS_VER },
        // `[NAV.8.2]` Facturación de telemarketing (+ Expedientes) con la MISMA barra que pinta su
        // página. Antes era la pestaña «Facturación TM» de Reportes de venta, y al abrirla el
        // sidebar quedaba en Reportes y la barra saltaba a la de Telemarketing. Es la misma entrada
        // que tiene el sidebar de Telemarketing.
        // `[AX.16]` La página vive en `/telemarketing/documentos`: la entrada se conserva acá porque
        // es por donde la encuentran los 10 roles que la ven sin operar el canal (vendedor_ruta,
        // encargado_tienda, credito_cobranza…); al abrirla el sidebar pasa a Telemarketing.
        { label: 'Facturación', icon: 'pi pi-file', route: '/telemarketing/documentos', tabs: TELEMARKETING_TABS },
      ],
    },
    {
      // [CAT.1] Se llamaba "Catálogo", pero el catálogo se fue a Compras y adentro quedaron sólo
      // precios y promos. Un grupo llamado Catálogo sin catálogo adentro manda a la gente a
      // buscarlo justo donde ya no está.
      title: 'Precios y promociones',
      items: [
        // `[NAV.8]` Listas de precios + Control de margen (`[PR.V2]`: Motor · Competencia ·
        // Experimentos) en UNA entrada. ⛔ Con `tabs`, `hasPermFor` ignora `permission`/`anyOf`
        // y deriva la visibilidad de las pestañas: no se escribe un gate que el código no consulta.
        { label: PRECIOS_APARTADO_LABEL, icon: 'pi pi-tag', route: '/comercial/pricing', tabs: PRECIOS_APARTADO_TABS },
        // ⚠️ `/comercial/promotions` sólo redirige a `/mkt/promotions`, que pinta la barra de MKT:
        // no se puede plegar en un apartado de Comercial sin pintarle otra barra a una página ajena.
        // `[MKT.60]` Opción B (2026-12-03, pendiente del PM): el regreso a MKT va a `/mkt` (su inicio manda a cada quien a lo
        // que ve: el Ranking a Mercadotecnia), no a `/mkt/promotions`, la página vacía. Revertir si el PM no lo aprueba.
        { label: 'Promociones',       icon: 'pi pi-gift',         route: '/mkt', permission: Permission.COMMERCIAL_PROMOTIONS_VER },
        // `[NAV.8.2]` «Empuje (Thot)» es ahora pestaña de Analítica comercial, con el resto de Thot.
      ],
    },
    {
      title: 'Ruta y vendedores',
      items: [
        // `[NAV.8]` Cartera de ventas + Cierre de ruta + Ventas de vendedor: 1 visita entre las
        // tres en 30 días. [MCP.3.7] «Visitas del día» sigue siendo la primera vista de Cartera.
        { label: VENDEDORES_LABEL, icon: 'pi pi-sitemap', route: '/comercial/cartera', tabs: VENDEDORES_TABS },
        // ⭐ UNA entrada para las SIETE pantallas de Ruta Directa, con el patrón de `[GX.80]`:
        // lleva a la primera que la persona puede ver y queda activa en cualquiera de ellas.
        // Primero las puse como siete items sueltos dentro de «Reportes» y era la forma
        // equivocada dos veces: no son reportes, y no son siete cosas — son un sub-módulo,
        // la misma operación mirada por siete lados. La tira de arriba es la que mueve entre
        // ellas, y por eso cada una de esas pantallas la pinta.
        // ⛔ [AUD-A5] Se llamaba «Ventas por ruta», que es el nombre de UNA de sus siete
        // pestañas. Medido en prod el 2026-10-20: estando en `/comercial/comisiones` la migaja
        // decía «Comercial / Ventas / **Ventas por ruta**» — porque `currentPageTitle()`
        // resuelve por `isNavActive()` y devuelve la etiqueta del ítem, no la de la pestaña.
        // O sea que el eslabón con `aria-current="page"` nombraba otra pantalla.
        //
        // ⭐ El arreglo no es parchear `currentPageTitle`: es que el ítem diga lo que agrupa.
        // El propio archivo de las pestañas ya lo tenía escrito — «el sub-módulo **Ruta
        // Directa**, que cuelgan de Ventas por ruta» y «ahora hay un nombre para el conjunto»—
        // pero el conjunto se quedó con el nombre de su primera parte. La ruta NO cambia.
        { label: RUTA_DIRECTA_LABEL, icon: 'pi pi-directions', route: '/comercial/ventas-por-ruta', tabs: RUTA_DIRECTA_TABS },
        // [MV.3] Monitoreo vecinal: vendedores, surtidores y cajeras de la preventa vecinal.
        { label: 'Monitoreo vecinal', icon: 'pi pi-eye', route: '/comercial/monitoreo-vecinal', permission: Permission.COMMERCIAL_MONITOREO_VECINAL_VER },
      ],
    },
    {
      title: 'Reportes',
      items: [
        // [NAV.1] Los reportes de venta general en UNA entrada: Sell-Out, Análisis, Salidas.
        // `[NAV.8.2]` Facturación TM salió de esta barra: tiene su propia entrada en «Venta y clientes».
        { label: 'Reportes de venta', icon: 'pi pi-chart-bar', route: '/comercial/sell-out', tabs: REPORTES_GENERALES_TABS },
        // `[NAV.8]` Rentabilidad + Ventas generales + Sucursales Wincaja.
        { label: VENTAS_RENTABILIDAD_LABEL, icon: 'pi pi-percentage', route: '/comercial/rentabilidad', tabs: VENTAS_RENTABILIDAD_TABS },
        // [NAV.1] La analítica comercial (en vivo, Thot, histórico ERP, curaduría) en UNA entrada.
        // `[NAV.8]` «En vivo» (el Centro de Control) va primero y absorbe su renglón suelto;
        // `[NAV.8.2]` + Empuje (Thot).
        { label: ANALYTICS_LABEL, icon: 'pi pi-chart-line', route: '/comercial/command-center', tabs: ANALYTICS_TABS },
      ],
    },
  ];

  private adminNavItems: NavItem[] = [
    // `[AU.1]` Con `USUARIOS_GESTIONAR` el ítem no se pintaba para las 10 personas
    // que tienen `USUARIOS_VER`: aunque la ruta abriera, no tenían por dónde llegar.
    { label: 'Personas', icon: 'pi pi-users',  route: '/admin/users', permission: Permission.USUARIOS_VER },
    // `[AU.3]`/`[AU.4]` Estaban sólo como pestañas: una pantalla que no está en el
    // sidebar, para quien no conoce la pestaña, no existe.
    { label: 'Puestos',  icon: 'pi pi-sitemap', route: '/admin/puestos', permission: Permission.USUARIOS_VER },
    { label: 'Responsabilidades', icon: 'pi pi-flag', route: '/admin/responsabilidades', permission: Permission.USUARIOS_VER },
    // `[OBS.0.5]` Desde que buzon sale el correo que manda la Suite. Pide GESTIONAR y no VER:
    // la pantalla es para decidir, y mostrarsela a quien no puede asignar es ofrecer un callejon.
    { label: 'Buzones de correo', icon: 'pi pi-envelope', route: '/admin/buzones', permission: Permission.USUARIOS_GESTIONAR },
    { label: 'Promotores de marca', icon: 'pi pi-id-card', route: '/admin/promotores', permission: Permission.COMMERCIAL_PROMOTERS_GESTIONAR },
    // La ruta pide `ROLES_VER`; con `ROLES_CONFIGURAR` el ítem no se pintaba para
    // quien sí puede abrirla.
    { label: 'Roles',    icon: 'pi pi-shield', route: '/admin/roles', permission: Permission.ROLES_VER },
    { label: 'Pregúntale a la Suite', icon: 'pi pi-comments', route: '/admin/agente-suite', permission: Permission.PLATFORM_AGENTE_PREGUNTAR, explicit: true },
    // `[TOR.3]` Reemplazan a «Salud DB»: Sistemas (servidores Kepler) y Desarrollo (nuestra infraestructura).
    { label: 'Torre de Sistemas',   icon: 'pi pi-server', route: '/admin/torre/sistemas',   permission: Permission.PLATFORM_HEALTH_VER },
    { label: 'Torre de Desarrollo', icon: 'pi pi-code',   route: '/admin/torre/desarrollo', permission: Permission.PLATFORM_HEALTH_VER },
  ];

  private logisticaNavGroups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Operación',
      items: [
        { label: 'Dashboard',    icon: 'pi pi-th-large',  route: '/logistica/dashboard',      permission: Permission.LOGISTICS_SHIPMENTS_VER },
        { label: 'Embarques',    icon: 'pi pi-truck',     route: '/logistica/shipments',      permission: Permission.LOGISTICS_SHIPMENTS_VER },
        // [EMB.56] La hoja de ruta del chofer (la única pantalla del rol `chofer`).
        { label: 'Guía de reparto', icon: 'pi pi-print',  route: '/logistica/guia-reparto',   permission: Permission.LOGISTICS_GUIA_REPARTO_VER },
        { label: 'Planeador',    icon: 'pi pi-compass',   route: '/logistica/planner',        permission: Permission.LOGISTICS_SHIPMENTS_VER },
        { label: 'Mis entregas', icon: 'pi pi-mobile',    route: '/logistica/my-assignments', permission: Permission.LOGISTICS_SHIPMENTS_VER },
        { label: 'Guías',        icon: 'pi pi-file-edit', route: '/logistica/guides',         permission: Permission.LOGISTICS_GUIDES_VER },
      ],
    },
    {
      title: 'Flota y personal',
      items: [
        { label: 'Rastreo',       icon: 'pi pi-map-marker', route: '/logistica/tracking', permission: Permission.LOGISTICS_FLEET_VER },
        { label: 'Flotilla',      icon: 'pi pi-car',        route: '/logistica/fleet',    permission: Permission.LOGISTICS_FLEET_VER },
        // [EMB.43] Una sola entrada para las tres pestañas (Por completar · Por persona · Tarifas).
        { label: 'Pagos de viaje', icon: 'pi pi-dollar', route: '/logistica/pagos/viajes', tabs: PAGOS_VIAJE_TABS },
        { label: 'Liquidaciones', icon: 'pi pi-wallet',     route: '/logistica/payroll',  permission: Permission.LOGISTICS_PAYROLL_VER },
      ],
    },
    {
      title: 'Costos y reportes',
      items: [
        { label: 'Costos',        icon: 'pi pi-money-bill', route: '/logistica/costs',     permission: Permission.LOGISTICS_EXPENSES_VER },
        { label: 'Gasto de ruta', icon: 'pi pi-car',        route: '/logistica/gasto-ruta', permission: Permission.LOGISTICS_ROUTE_EXPENSES_VER },
        // [FCU.3] Reemplaza la hoja «TRANSPORTES 2026»: una entrada, cinco pestañas.
        { label: 'Costo por unidad', icon: 'pi pi-truck', route: '/logistica/costo-unidad/unidades', tabs: COSTO_UNIDAD_TABS },
        { label: 'Traspasos',     icon: 'pi pi-sync',       route: '/logistica/traspasos', permission: Permission.LOGISTICS_TRANSFERS_VER },
        { label: 'Reportes',      icon: 'pi pi-chart-bar',  route: '/logistica/reports',   permission: Permission.LOGISTICS_SHIPMENTS_VER },
        { label: 'Configuración', icon: 'pi pi-cog',        route: '/logistica/config',    permission: Permission.LOGISTICS_CONFIG_GESTIONAR },
      ],
    },
  ];

  /**
   * Chequeo por CLAVE EXACTA del permiso + god-mode de plataforma.
   *
   * Ya no consulta reglas de CASL por `subject`. Ese paso era estrictamente MAS permisivo que
   * el chequeo exacto: varias claves comparten subject, asi que un item que pide
   * COMMERCIAL_ORDERS_CONFIRMAR se mostraba a quien solo tenia ORDERS_VER — nav visible que el
   * API rechaza con 403.
   *
   * El god-mode va PRIMERO: un superadmin debe ver TODO el nav sin depender de
   * que cada permiso nuevo esté mapeado en `permToSubject` ni backfilleado como
   * clave literal en su JSONB (+ re-login). Sin esto, cada item nuevo (ej.
   * Etiquetas / STORE_LABELS_VER) quedaba invisible para el superadmin hasta
   * backfillear la clave — el mismo trap que ya resuelven `permissionGuard` y
   * `projects.component`. Las perms commercial siguen sin subject CASL, por eso
   * el fallback al record legacy se mantiene.
   */
  private hasPermFor(item: NavItem): boolean {
    if (item.explicit) return item.permission ? this.perms.hasExplicit(item.permission) : false;
    if (item.exceptAnyOf?.length) {
      const legacyEx = this.user()?.permissions;
      if (this.perms.isAdmin() || item.exceptAnyOf.some((p) => legacyEx?.[p] === true)) return false;
    }
    if (this.perms.isAdmin()) return true;
    // `[GX.80]` Un área con pestañas se ve si la persona ve al menos una de ellas.
    if (item.tabs) return item.tabs.some((t) => pestanaVisible(t, (p) => this.canPerm(p)));
    const legacy = this.user()?.permissions;
    // Gate OR: si el item declara `anyOf`, basta con una de esas perms.
    if (item.anyOf?.length) {
      return item.anyOf.some((p) => (legacy ? legacy[p] === true : false));
    }
    // Sin `anyOf` y sin `permission` el item no tiene compuerta. Sin esta línea caería en
    // `legacy[undefined]` → `false`, o sea que un item declarado para todos se escondería
    // de TODOS menos del god-mode — invisible y sin error.
    if (!item.permission) return true;
    return legacy ? legacy[item.permission] === true : false;
  }

  /**
   * Igual que `hasPermFor` pero para un permiso suelto (sin NavItem). Lo usa el
   * getter de áreas de Almacén (WMS.1) para elegir el primer tab accesible.
   */
  private canPerm(p: Permission): boolean {
    if (this.perms.isAdmin()) return true;
    const legacy = this.user()?.permissions;
    return legacy ? legacy[p] === true : false;
  }

  /**
   * Resaltado del sidebar por **área** (WMS.1). `routerLinkActive` solo matchea
   * el `route` del propio item; un área cubre rutas de prefijos distintos, así
   * que el template hace OR entre las dos señales.
   *
   * Delega en `resolveAlmacenArea` —**el mismo** resolvedor de la barra de
   * tabs— para que sidebar y tabs no puedan discrepar. Exactamente **un** item
   * de área queda activo a la vez.
   */
  /** `[NAV.7]` El área con pestañas del menú que se queda con la URL actual (ver `areaDeLaUrl`). */
  private readonly areaActiva = computed(() =>
    areaDeLaUrl(this.currentUrl(), this.navGroups().flatMap((g) => g.items.flatMap((i) => (i.tabs ? [i.tabs] : [])))),
  );

  isNavActive(item: NavItem): boolean {
    // `[GX.80]` Un área con pestañas está activa en cualquiera de sus pantallas. `[NAV.7]` Si dos áreas contienen
    // la URL (la ruta de una es prefijo de la otra), se enciende sólo la de la ruta más larga.
    if (item.tabs) {
      const gana = this.areaActiva();
      return urlEnPestanas(this.currentUrl(), item.tabs) && (!gana || gana === item.tabs);
    }
    if (!item.activeAreaKey) return false;
    return resolveAlmacenArea(this.currentUrl())?.key === item.activeAreaKey;
  }

  /**
   * Proyecto activo. `[SN.4]` Sale del árbol (`resolveProjectForUrl`, por SEGMENTO: `/administracion`
   * no es `/admin`; un proyecto con `route: ''` nunca casa) y se traduce a la clave interna de este
   * componente, que sigue siendo la misma union: los `*NavGroups` se indexan por ella. Default =
   * trade marketing, como antes — `isRestricted()` depende de ese default para las URLs sin
   * proyecto (`/sin-acceso`, 404). (`/telemarketing` SÍ monta este layout: el botón de la Mesa de Servicio lo
   * hereda; ver `servicio/entradas.spec.ts`.)
   */
  private currentProject = computed<LayoutProject>(() => {
    const id = resolveProjectForUrl(this.currentUrl())?.id;
    return (id && PROJECT_KEY[id]) || 'trademk';
  });

  /**
   * Migaja sin la página: Espacio › Proyecto, deduplicando cuando coinciden (Configuración de la
   * suite es espacio y proyecto a la vez; repetirlo sería ruido).
   */
  crumbs = computed<Miga[]>(() => construirMigas(this.currentUrl()));

  private tiendaNavGroups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Operación',
      items: [
        // `[PDV.31]` La caja de mostrador va primero: es la tarea del mostrador. Modo práctica hasta D0/D1.
        { label: 'Caja', icon: 'pi pi-shopping-cart', route: '/tienda/caja', permission: Permission.STORE_LIVE_VER,
          anyOf: [Permission.STORE_LIVE_VER, Permission.STORE_ARQUEO_CAPTURAR] },
        // `[MOV]` Barra del celular en Tienda, medida en celular (persona-días, 30 días al 2026-11-13):
        // Verificador 22 · Monitor en vivo 22 · Arqueo 9 · Faltantes 4 (empate a 4 con Sucursales,
        // Caducidades y Etiquetas: gana la captura de piso, la única que se usa más en celular que
        // en computadora junto con Sucursales). Caja 1 y Ritmo del día 1 quedan en «Más».
        { label: 'Verificador de precios', icon: 'pi pi-barcode', route: '/tienda/verificador', permission: Permission.STORE_PRICE_CHECK_VER, movil: 1 },
        { label: 'Monitor en vivo', icon: 'pi pi-bolt',       route: '/tienda/live',     permission: Permission.STORE_LIVE_VER, movil: 2 },
        { label: 'Sucursales',      icon: 'pi pi-building',    route: '/tienda/branches', permission: Permission.STORE_LIVE_VER },
        { label: 'Ritmo del día',   icon: 'pi pi-chart-line', route: '/tienda/pace',     permission: Permission.STORE_LIVE_VER },
        // [MCP.71] D-71.9: la encargada abre aquí la caja de la ruta; con esa llave sola, la entrada también le aparece.
        { label: 'Cajas abiertas',  icon: 'pi pi-inbox',      route: '/tienda/cajas',    permission: Permission.STORE_LIVE_VER,
          anyOf: [Permission.STORE_LIVE_VER, Permission.PREVENTA_ABRIR_CAJA_KEPLER] },
        // `[FLT.11]` Va en Operación y no en Análisis: es captura de mostrador, se usa con el
        // cliente enfrente. `anyOf` porque la cajera sólo tiene CAPTURAR — con el gate en VER el
        // item no le aparecería en el menú, que es el mismo defecto que tuvo Caducidades.
        { label: 'Lista de faltantes', icon: 'pi pi-flag',    route: '/tienda/faltantes', permission: Permission.STORE_STOCKOUT_VER,
          anyOf: [Permission.STORE_STOCKOUT_VER, Permission.STORE_STOCKOUT_CAPTURAR], movil: 4 },
        // `[CB.132.3]` Con qué número deposita la tienda el efectivo de un día de venta. Va en Operación y en la
        // barra del celular: se abre con el dinero en la mano, de camino al banco, no desde una computadora.
        { label: 'Depósito de efectivo', icon: 'pi pi-wallet', route: '/tienda/deposito', permission: Permission.STORE_DEPOSITO_REFERENCIA_VER, movil: 5 },
      ],
    },
    {
      title: 'Análisis y control',
      items: [
        // [NAV.1] El análisis de tienda en UNA entrada: su padre era también la pestaña «Tráfico».
        { label: 'Análisis de ventas', icon: 'pi pi-chart-bar', route: '/tienda/analisis-semanal', tabs: ANALISIS_TABS },
        // Una sola entrada: adentro son pestanas (ARQUEO_TABS). El acto de contar y
        // la vista por persona son el mismo tema, no dos modulos.
        // [NAV.1] Arqueo y Por cajera: una entrada, dos pestañas.
        { label: 'Arqueo de caja', icon: 'pi pi-eye-slash', route: '/tienda/arqueo', tabs: ARQUEO_TABS, movil: 3 },
        // `anyOf`: el colaborador de sucursal solo tiene CAPTURAR — con el gate
        // en VER, la pantalla donde trabaja no le aparecía en el menú.
        { label: 'Caducidades',        icon: 'pi pi-clipboard', route: '/tienda/caducidades',      permission: Permission.COMMERCIAL_EXPIRY_VER,
          anyOf: [Permission.COMMERCIAL_EXPIRY_VER, Permission.COMMERCIAL_EXPIRY_CAPTURAR] },
        // [NAV.1] Etiquetas y Cambios de precio: una entrada, dos pestañas.
        { label: 'Etiquetas', icon: 'pi pi-tag', route: '/tienda/etiquetas', tabs: ETIQUETAS_TABS },
        // `[PDV.QR]` El QR con que la encargada autoriza en la caja. Primero en su barra del celular SIN uso medido: Edgar lo pidió de acceso rápido (2026-12-23).
        { label: 'Autorizar en caja', icon: 'pi pi-qrcode', route: '/tienda/autorizar', permission: Permission.STORE_POS_AUTORIZAR, movil: 0 },
        // `[PDV.DIS]` Lo que las cajas piden autorizar a distancia, para el jefe de zona y Dirección (diseño firmado por Edgar, 2026-12-26).
        { label: 'Solicitudes de caja', icon: 'pi pi-inbox', route: '/tienda/solicitudes-caja', permission: Permission.STORE_POS_AUTORIZAR },
        // `[PDV.PV]` DM: ventas, tickets, turnos y cortes de las cajas de la Suite, para quien supervisa (diseño firmado por Edgar, 2026-12-26).
        { label: 'Punto de venta', icon: 'pi pi-desktop', route: '/tienda/punto-de-venta', permission: Permission.STORE_POS_PANEL_VER },
        // `[PDV.AUT]` AUT.3 R2: el límite de efectivo de las cajas, para quien supervisa (DL2).
        { label: 'Límites de la gaveta', icon: 'pi pi-wallet', route: '/tienda/limites-gaveta', permission: Permission.STORE_POS_LIMITE_FIJAR },
        // `[PDV.VAL]` R2: los pedidos de factura que dejan los clientes desde el QR del ticket, para quien factura en la sucursal.
        { label: 'Facturas pedidas', icon: 'pi pi-file-edit', route: '/tienda/facturas-pedidas', permission: Permission.STORE_POS_FACTURA_ATENDER },
      ],
    },
  ];

  // Finanzas (egresos contables, CxP). Crece aquí lo contable — no en Ventas.
  /**
   * `[E.13]` Telemarketing. Los mismos destinos que tenía la barra superior del shell propio,
   * en el mismo orden — reestructurar es mover, no rediseñar: lo que ya funcionaba no se tira.
   *
   * Dos grupos porque son dos oficios distintos: el trabajo del turno (a quién llamo ahora) y
   * lo que sale del canal (qué se ofreció, qué se facturó). Facturación va gateada por SU permiso
   * (vía `tabs`) — un enlace que lleva a un rebote es peor que no mostrarlo.
   *
   * `[AX.16]` Facturación ya es de ESTE proyecto (`/telemarketing/documentos`); antes salía a
   * `/comercial/documentos`, de otro proyecto.
   */
  private telemarketingNavGroups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Mi turno',
      items: [
        { label: 'Resumen', icon: 'pi pi-chart-bar', route: '/telemarketing/dashboard', permission: Permission.COMMERCIAL_TELEVENTA_OPERATE },
        { label: 'Cola priorizada', icon: 'pi pi-list', route: '/telemarketing/queue', permission: Permission.COMMERCIAL_TELEVENTA_OPERATE },
        { label: 'Mis activos', icon: 'pi pi-bookmark', route: '/telemarketing/my', permission: Permission.COMMERCIAL_TELEVENTA_OPERATE },
      ],
    },
    {
      title: 'Lo que sale del canal',
      items: [
        { label: 'Cotizaciones', icon: 'pi pi-calculator', route: '/telemarketing/cotizaciones', permission: Permission.COMMERCIAL_QUOTES_VER },
        // [NAV.1] Facturación y Expedientes: una entrada, dos pestañas. Facturación estaba suelta Y era su primera pestaña.
        { label: 'Facturación', icon: 'pi pi-file', route: '/telemarketing/documentos', tabs: TELEMARKETING_TABS },
        // [CSU.51] El pago de sus clientes que llegó al banco: es la misma pantalla de Finanzas, en su lista.
        { label: 'Depósitos por identificar', icon: 'pi pi-question-circle', route: '/finanzas/depositos-por-identificar', permission: Permission.FINANCE_BANK_IDENTIFICAR_CLIENTES },
      ],
    },
  ];

  // `[NAV.7]` (2026-10-26) **El sidebar de Finanzas cabe sin scroll**, con el mismo método que
  // Compras (`[NAV.6]`). Eran 17 renglones en 5 grupos (~1,254 px); ahora 10 en 4 (~878 px), que caben
  // en un 1920×1080 al 100 %. Los grupos siguen el camino del dinero (docs/FLUJO_VENTA_A_COBRO.md y
  // docs/FLUJO_COMPRA_A_PAGO.md): lo que ENTRA → dónde se GUARDA → lo que SALE → cómo se REGISTRA.
  //
  // Cómo se plegó: cada conjunto con más de una pantalla es UNA entrada con su barra (`tabs:`), y la
  // barra la pintan TODAS sus páginas antes de quitar sus renglones (`[NAV.2]` lo hizo al revés).
  // Cada pestaña conserva su permiso. Quedan como renglón propio las de uso alto (30 días: Gastos 810
  // visitas, Caja 517, Crédito 67) y Control (histórico), que se retira en CG.16 y no se mezcla con Caja.
  // `PAGOS_TABS` tiene TRES pestañas desde `[PGP.20]` (2026-10-27): «Cuentas de pago» llegó de
  // Compras y se puso a la derecha del Calendario. ⛔ Sigue en pie lo que fijó `[PGP.7]`: sólo entra
  // lo que es PASO del ciclo vivo de pago. La deuda a proveedor va aparte (ver `deuda-proveedores-tabs`),
  // y esta entró por ser el paso siguiente —sin la cuenta no se prepara la transferencia—, no por tema.
  // Uso: telemetría de la suite (visitas = persona+sesión+día; proxy: dónde se cargó la página o se dejó
  // la pestaña).
  private finanzasNavGroups: { title: string; items: NavItem[] }[] = [
    {
      // [CSU.2] El lado ingreso (decisión de Francisco, 2026-10-05): lo que vendieron las cajas y lo
      // que deben/pagaron los clientes.
      title: 'Ingresos',
      items: [
        // `[NAV.7]` Cortes / Sucursales + Cuadre de movimientos: la misma caja de sucursal, del corte
        // al arqueo ciego (ver `cortes-arqueos-tabs.ts`).
        { label: CORTES_ARQUEOS_LABEL, icon: 'pi pi-shop', route: '/finanzas/cortes-sucursales', tabs: CORTES_ARQUEOS_TABS },
        /**
         * UNA entrada para Cartera y Cobranza: son las dos mitades del mismo oficio (lo
         * que te deben / lo que te pagaron) y adentro se cambia con el selector. `anyOf`
         * porque exigen permisos distintos; la ruta la protege `carteraEntryGuard`, que
         * lleva a su mitad a quien sólo tiene una — no lo rebota.
         */
        { label: 'Crédito', icon: 'pi pi-address-book', route: '/finanzas/cartera',
          permission: Permission.FINANCE_RECEIVABLES_VER,
          anyOf: [Permission.FINANCE_RECEIVABLES_VER, Permission.FINANCE_COLLECTIONS_VER] },
        // `[CAU.8.3]` Qué cobro de crédito ya está en el banco (Crédito, Tesorería, Dirección; D23).
        { label: 'Depósitos', icon: 'pi pi-inbox', route: '/finanzas/credito/depositos',
          permission: Permission.FINANCE_CREDITO_DEPOSITOS_VER },
        // `[CAU.8.6]` Los cobros de clientes que la Suite escribe en Kepler y los que faltan (versión 5: vivía sólo dentro de
        // Bancos). En el menú, para quien registra o atiende los sin timbre; la ruta pide la llave de sus datos.
        { label: 'Cobros de clientes', icon: 'pi pi-users', route: '/finanzas/credito/cobros-clientes',
          permission: Permission.FINANCE_BANK_COBRO_CLIENTE_REGISTRAR,
          anyOf: [Permission.FINANCE_BANK_COBRO_CLIENTE_REGISTRAR, Permission.FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE] },
        // `[CSU.51]` De quién es cada depósito del banco: Crédito y Cobranza, las sucursales y Tesorería, cada quien su
        // lista. Va aquí aunque quien ve Bancos también la tenga como pestaña de «Bancos y conciliación»: Crédito tiene la
        // llave de Bancos y busca sus depósitos en Ingresos (Francisco, 2026-12-29). A quien no ve Bancos, esa área lo
        // mandaba aquí rotulada «Bancos y conciliación»; `mapGroups` la quita por llevar al mismo lugar.
        { label: 'Depósitos por identificar', icon: 'pi pi-question-circle', route: '/finanzas/depositos-por-identificar',
          permission: Permission.FINANCE_BANK_IDENTIFICAR_CLIENTES,
          anyOf: [Permission.FINANCE_BANK_IDENTIFICAR_CLIENTES, Permission.FINANCE_BANK_IDENTIFICAR_TIENDAS, Permission.FINANCE_BANK_IDENTIFICAR_RESTO] },
      ],
    },
    {
      // `[NAV.7]` Donde se guarda el dinero: el efectivo (Caja) y el banco.
      title: 'Caja y bancos',
      items: [
        /**
         * `[CG.121]` **UNA entrada para las pantallas del efectivo** (pedido de Edgar, 2026-10-19):
         * Captura · Arqueos · Caja Fuerte. Adentro se cambia con la barra: `CAJA_TABS`, la MISMA
         * lista que leen la barra y esta entrada. `route` queda como valor por omisión:
         * `conDestino()` la reemplaza por la PRIMERA pestaña que la persona ve.
         */
        { label: 'Caja', icon: 'pi pi-money-bill', route: '/finanzas/caja-general', tabs: CAJA_TABS, movil: 3 },
        // `[CGA-A.38]` El espejo del Access Control: movimientos hasta el 10-oct; desde el 12 la caja
        // se opera en «Caja». ⛔ Otra pantalla y otro circuito: se retira en `CG.16`, no se mete en Caja.
        { label: 'Control (histórico)', icon: 'pi pi-calculator', route: '/finanzas/caja', permission: Permission.FINANCE_BANK_VER },
        // `[NAV.7]` Bancos + Tareas de conciliación + Cancelados (ver `bancos-conciliacion-tabs.ts`).
        { label: BANCOS_CONCILIACION_LABEL, icon: 'pi pi-building-columns', route: '/finanzas/bancos', tabs: BANCOS_CONCILIACION_TABS },
        // `[CAH.1.2]` Tesoreria es la unica que REGISTRA la semana, y navega por Finanzas. La misma
        // entrada vive en RH; las dos filtran por `HR_CAJA_AHORRO_VER`.
        { label: 'Caja de ahorro', icon: 'pi pi-percentage', route: '/rh/caja-de-ahorro', permission: Permission.HR_CAJA_AHORRO_VER },
        { label: 'Socios de caja de ahorro', icon: 'pi pi-users', route: '/rh/caja-de-ahorro/socios', permission: Permission.HR_CAJA_AHORRO_VER },
        { label: 'Reglas del préstamo', icon: 'pi pi-sliders-h', route: '/rh/caja-de-ahorro/reglas', permission: Permission.HR_CAJA_AHORRO_VER },
        { label: 'Pedir préstamo', icon: 'pi pi-wallet', route: '/rh/caja-de-ahorro/prestamos/pedir', permission: Permission.HR_CAJA_AHORRO_PRESTAMO_PEDIR },
        { label: 'Préstamos por autorizar', icon: 'pi pi-check-square', route: '/rh/caja-de-ahorro/prestamos/autorizar', permission: Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR },
        { label: 'Entregar préstamos', icon: 'pi pi-send', route: '/rh/caja-de-ahorro/prestamos/entregar', permission: Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR },
        { label: 'Cobro de préstamos', icon: 'pi pi-calendar-clock', route: '/rh/caja-de-ahorro/prestamos/cobro', permission: Permission.HR_CAJA_AHORRO_PRESTAMO_COBRAR },
        { label: 'Bajas por entregar', icon: 'pi pi-sign-out', route: '/rh/caja-de-ahorro/bajas', permission: Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR },
        { label: 'Cierre del ciclo', icon: 'pi pi-flag', route: '/rh/caja-de-ahorro/cierre', anyOf: [Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR, Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR] },
      ],
    },
    {
      // `[NAV.7]` Lo que sale: la deuda con proveedores, el pago y el gasto.
      title: 'Egresos',
      items: [
        /**
         * `[TP.20.3]` **UNA entrada para el ciclo de pago** (objetivo O5). La lista es `PAGOS_TABS`,
         * la MISMA que pinta la barra de arriba de cada pantalla. `[PGP.7]` Lleva al Calendario, que
         * es donde se hace el pago.
         */
        { label: 'Pagos', icon: 'pi pi-send', route: '/finanzas/calendario-pagos', tabs: PAGOS_TABS, movil: 4 },
        // `[NAV.7]` Estado de cuenta acreedores + Cuadre y deuda + Cuentas por pagar: la deuda que se
        // mira antes de pagar, junto a Pagos (ver `deuda-proveedores-tabs.ts`).
        { label: DEUDA_PROVEEDORES_LABEL, icon: 'pi pi-book', route: '/finanzas/estado-cuenta-acreedores', tabs: DEUDA_PROVEEDORES_TABS },
        /**
         * `[GX.80]` **UNA entrada para las pantallas de Gastos** (pedido del usuario, 2026-10-09):
         * `GASTOS_TABS`, la MISMA lista que pinta `GastosAreaShellComponent`. Lleva a la primera
         * pestaña que la persona ve. «Levantamiento de gasto» (`[GX.42]`) y el «Tablero de gastos»
         * (`[GX.18]`) salieron del menú pero sus RUTAS siguen vivas.
         */
        // `[MOV]` Barra del celular en Finanzas, medida en celular (persona-días, 30 días al 2026-11-13):
        // Gastos 178 (captura 106 + Mis gastos 72; las dos pantallas más abiertas desde celular en
        // toda la suite, 10 puestos) · Libros contables 25 · Caja 6 · Pagos 4. Aquí Gastos era el 8º
        // del menú: quien firma o revisa lo tenía detrás de «Más».
        { label: 'Gastos', icon: 'pi pi-wallet', route: '/finanzas/mis-gastos', tabs: GASTOS_TABS, movil: 1 },
      ],
    },
    {
      // `[NAV.7]` Cómo queda registrado y qué encontró la inteligencia. Libros contables va justo
      // después de Gastos: Egresos contables + Gastos es el par que más se abre junto (26 visitas).
      title: 'Registro y análisis',
      items: [
        { label: LIBROS_CONTABLES_LABEL, icon: 'pi pi-book', route: '/finanzas/egresos', tabs: LIBROS_CONTABLES_TABS, movil: 2 },
        { label: MAAT_LABEL, icon: 'pi pi-sparkles', route: '/finanzas/hallazgos', tabs: MAAT_TABS },
      ],
    },
  ];

  // Contabilidad (cumplimiento SAT / CFDI). Proyecto propio, separado de Finanzas.
  // Fase DEV — Desarrolladores. Un solo módulo hoy; nav propio para no caer al de Trade.
  private desarrolladoresNavGroups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Desarrolladores',
      items: [
        { label: 'Proyectos', icon: 'pi pi-code', route: '/desarrolladores/proyectos', anyOf: [Permission.DEV_PROJECTS_VER, Permission.DEV_PROJECTS_GESTIONAR] },
      ],
    },
  ];

  // Fase MS — Mesa de Servicio. «Mis solicitudes» sólo exige REPORTAR (todo rol con personas lo tiene);
  // Bandeja y Configuración, ATENDER/COORDINAR. Cada item por su permiso, igual que la ruta.
  /** `[AB.46]` Pendientes de sucursal: una pantalla. Sin este grupo el proyecto caería al nav de Trade. */
  private sucursalNavGroups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Sucursal',
      items: [
        { label: 'Pendientes', icon: 'pi pi-inbox', route: '/sucursal/pendientes', anyOf: [Permission.SUCURSAL_PENDIENTES_VER] },
        { label: 'Personal', icon: 'pi pi-users', route: '/sucursal/personal', anyOf: [Permission.HR_PREREGISTRO_CAPTURAR] },
      ],
    },
  ];

  /** `[MDT.3]` Tareas por puesto. Cada item por la misma lista que su ruta. */
  private tareasNavGroups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Tareas por puesto',
      items: [
        { label: 'Mis tareas', icon: 'pi pi-check-square', route: '/tareas/hoy', anyOf: [Permission.TAREAS_PUESTO_ENTREGAR] },
        { label: 'Mi equipo', icon: 'pi pi-users', route: '/tareas/equipo', anyOf: [Permission.TAREAS_PUESTO_EQUIPO_VER] },
        { label: 'Manual por puesto', icon: 'pi pi-book', route: '/tareas/manual', anyOf: [Permission.TAREAS_PUESTO_EQUIPO_VER, Permission.TAREAS_PUESTO_NORMA_GESTIONAR] },
      ],
    },
  ];

  /** `[MDT.3.4]` Vales de servicio: una sola lista; el alcance lo decide el servidor. */
  private valesNavGroups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Vales de servicio',
      items: [
        { label: 'Vales de servicio', icon: 'pi pi-file-edit', route: '/vales/lista', anyOf: [Permission.VALE_SERVICIO_LEVANTAR, Permission.VALE_SERVICIO_ATENDER, Permission.VALE_SERVICIO_GESTIONAR] },
      ],
    },
  ];

  private servicioNavGroups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Mesa de Servicio',
      items: [
        { label: 'Bandeja', icon: 'pi pi-inbox', route: '/servicio/bandeja', anyOf: [Permission.SERVICIO_ATENDER, Permission.SERVICIO_COORDINAR] },
        { label: 'Mis solicitudes', icon: 'pi pi-ticket', route: '/servicio/solicitudes', anyOf: [Permission.SERVICIO_REPORTAR] },
        { label: 'Reportes', icon: 'pi pi-chart-bar', route: '/servicio/reportes', anyOf: [Permission.SERVICIO_COORDINAR] },
        { label: 'Configuración', icon: 'pi pi-sliders-h', route: '/servicio/configuracion', anyOf: [Permission.SERVICIO_COORDINAR] },
      ],
    },
  ];

  // `[RH.1.7]` Fase RH — Personal. Cada item por la misma lista que su ruta (gestionar implica ver).
  private rhNavGroups: { title: string; items: NavItem[] }[] = [
    // `[RH.2.3]` Reclutamiento no tenía entrada en el menú: la pantalla existía y sólo se llegaba tecleando la
    // URL (0 llamadas a /hr/talent/candidates en 30 días, medido el 2026-11-11). Una sola entrada: Resumen,
    // Candidatos, Vacantes y Revisiones son pestañas del marco. Mismo `anyOf` que la ruta.
    {
      title: 'Reclutamiento',
      items: [
        // `[RH.17.1]` Con `tabs`: lleva a la primera pestaña que la persona ve («Hoy») y queda marcado en todas.
        { label: 'Reclutamiento', icon: 'pi pi-users', route: '/rh/reclutamiento/hoy', anyOf: [Permission.HR_RECRUITMENT_VER, Permission.HR_RECRUITMENT_GESTIONAR], tabs: RECLUTAMIENTO_TABS },
      ],
    },
    {
      title: 'Asistencia',
      items: [
        { label: 'Asistencia', icon: 'pi pi-calendar', route: '/rh/asistencia', anyOf: [Permission.HR_ATTENDANCE_VER, Permission.HR_ATTENDANCE_GESTIONAR] },
        { label: 'Incidencias', icon: 'pi pi-file-edit', route: '/rh/incidencias', anyOf: [Permission.HR_ATTENDANCE_VER, Permission.HR_INCIDENTS_CAPTURAR, Permission.HR_INCIDENTS_CALIFICAR, Permission.HR_INCIDENTS_AUDITAR, Permission.HR_PERIOD_CLOSE], exceptAnyOf: [Permission.HR_ATTENDANCE_VER, Permission.HR_ATTENDANCE_GESTIONAR] },
        { label: 'Relojes', icon: 'pi pi-clock', route: '/rh/relojes', anyOf: [Permission.HR_ATTENDANCE_VER, Permission.HR_DEVICES_GESTIONAR], exceptAnyOf: [Permission.HR_ATTENDANCE_VER, Permission.HR_ATTENDANCE_GESTIONAR] },
      ],
    },
    {
      // `[CAH.1.2]` La miran RH, Tesoreria, Contabilidad y Direccion; la MISMA entrada esta en
      // Finanzas, porque Tesoreria -- la unica que registra -- navega por ahi. Cada una filtra por
      // su permiso, asi que nadie la ve de mas.
      title: 'Prestaciones',
      items: [
        { label: 'Caja de ahorro', icon: 'pi pi-percentage', route: '/rh/caja-de-ahorro', permission: Permission.HR_CAJA_AHORRO_VER },
        { label: 'Socios de caja de ahorro', icon: 'pi pi-users', route: '/rh/caja-de-ahorro/socios', permission: Permission.HR_CAJA_AHORRO_VER },
        { label: 'Reglas del préstamo', icon: 'pi pi-sliders-h', route: '/rh/caja-de-ahorro/reglas', permission: Permission.HR_CAJA_AHORRO_VER },
        { label: 'Pedir préstamo', icon: 'pi pi-wallet', route: '/rh/caja-de-ahorro/prestamos/pedir', permission: Permission.HR_CAJA_AHORRO_PRESTAMO_PEDIR },
        { label: 'Préstamos por autorizar', icon: 'pi pi-check-square', route: '/rh/caja-de-ahorro/prestamos/autorizar', permission: Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR },
        { label: 'Entregar préstamos', icon: 'pi pi-send', route: '/rh/caja-de-ahorro/prestamos/entregar', permission: Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR },
        { label: 'Cobro de préstamos', icon: 'pi pi-calendar-clock', route: '/rh/caja-de-ahorro/prestamos/cobro', permission: Permission.HR_CAJA_AHORRO_PRESTAMO_COBRAR },
        { label: 'Bajas por entregar', icon: 'pi pi-sign-out', route: '/rh/caja-de-ahorro/bajas', permission: Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR },
        { label: 'Cierre del ciclo', icon: 'pi pi-flag', route: '/rh/caja-de-ahorro/cierre', anyOf: [Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR, Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR] },
      ],
    },
    {
      // `[NE.3.3]` / `[PGP.172]` R1 La lista semanal de cheques de nomina: la decide RH. Imprimir es
      // de Tesoreria y llega con su propia entrada en R2.
      title: 'Nómina',
      items: [
        { label: 'Cheques de nómina', icon: 'pi pi-wallet', route: '/rh/cheques-de-nomina', permission: Permission.HR_NOMINA_CHEQUES },
        // `[NE.3.4]` R2 Donde se va el dinero de la nomina, por sucursal y area. Direccion y RH.
        { label: 'Costo de nómina', icon: 'pi pi-chart-bar', route: '/rh/costo-de-nomina', permission: Permission.HR_NOMINA_COSTO_VER },
        // `[NE.4.1]` Quien cobra en NomiPAQ sin persona en la Suite. RH lo liga y firma.
        { label: 'Nómina sin persona', icon: 'pi pi-link', route: '/rh/nomina-sin-persona', permission: Permission.HR_NOMINA_GESTIONAR },
        // `[NE.4.2]` Lo que la Suite mandaria a NomiPAQ, contra lo que RH tecleo. En sombra.
        { label: 'Prenómina contra NomiPAQ', icon: 'pi pi-arrows-h', route: '/rh/prenomina', permission: Permission.HR_NOMINA_GESTIONAR },
        // `[NE.4.3]` Lo que la Suite mandaria a NomiPAQ y lo que falta para mandarlo.
        { label: 'Lote para NomiPAQ', icon: 'pi pi-send', route: '/rh/lote-nomipaq', permission: Permission.HR_NOMINA_GESTIONAR },
        // `[NE.4.4]` Lo que cada persona recibe a la semana, con vigencia. RH lo cambia, Direccion lo ve.
        { label: 'Sueldo pactado', icon: 'pi pi-wallet', route: '/rh/sueldos', permission: Permission.HR_SUELDO_GESTIONAR },
      ],
    },
  ];

  private contabilidadNavGroups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Fiscal / SAT',
      items: [
        { label: 'Listas SAT',    icon: 'pi pi-shield',         route: '/contabilidad/listas-sat',   permission: Permission.FISCAL_LISTAS_VER },
        { label: 'CFDI',          icon: 'pi pi-file',           route: '/contabilidad/cfdi',         permission: Permission.FISCAL_CFDI_VER },
        { label: 'Descarga CFDI', icon: 'pi pi-cloud-download', route: '/contabilidad/descarga',     permission: Permission.FISCAL_DESCARGA_VER },
        { label: 'Materialidad',  icon: 'pi pi-folder-open',    route: '/contabilidad/materialidad', permission: Permission.FISCAL_LISTAS_VER },
      ],
    },
    {
      title: 'Facturación',
      items: [
        { label: 'Facturar',    icon: 'pi pi-file-edit', route: '/contabilidad/facturar',    permission: Permission.FISCAL_FACTURAR_VER },
        { label: 'Diagnóstico', icon: 'pi pi-wrench',    route: '/contabilidad/diagnostico', permission: Permission.FISCAL_FACTURAR_VER },
      ],
    },
    {
      title: 'Contabilidad',
      items: [
        { label: 'Conciliación',    icon: 'pi pi-check-square', route: '/contabilidad/conciliacion', permission: Permission.FISCAL_CONCILIACION_VER },
        { label: 'Contabilidad e.', icon: 'pi pi-book',         route: '/contabilidad/contabilidad', permission: Permission.FISCAL_CONTAB_VER },
        { label: 'ContPAQi',        icon: 'pi pi-database',     route: '/contabilidad/contpaqi',     permission: Permission.FISCAL_CONTAB_VER },
        /**
         * `[CP.8.33]` Los dos sentidos del conector, uno al lado del otro: arriba la VUELTA
         * (leer los libros que ContPAQi ya tiene), acá la IDA (armar la póliza de egresos).
         * ⛔ Permiso distinto a propósito — quien revisa los libros fiscales no es quien arma
         * la póliza de banco, y el de arriba lo tienen 8 roles contra los 5 de éste.
         */
        { label: 'Puente ContPAQi', icon: 'pi pi-arrow-right-arrow-left', route: '/contabilidad/contpaqi-puente', permission: Permission.FISCAL_CONTPAQI_BRIDGE_VER },
        /**
         * Las dos del Libro de Compras vivían SÓLO en la barra de arriba del proyecto
         * (`contabilidad-tabs`). Al retirar esa barra —que repetía lo que ya está acá—
         * se habrían quedado sin ninguna puerta. Se agregan ANTES de quitarla.
         */
        { label: 'Libro de Compras', icon: 'pi pi-book', route: '/contabilidad/libro-de-compras', permission: Permission.FISCAL_PURCHASE_BOOK_VER },
        { label: 'No asociados',     icon: 'pi pi-link', route: '/contabilidad/movimientos-no-asociados', permission: Permission.FISCAL_PURCHASE_BOOK_VER },
        { label: 'Pólizas',         icon: 'pi pi-check-circle', route: '/contabilidad/polizas',      permission: Permission.FISCAL_CONTAB_VER },
      ],
    },
    {
      title: 'Impuestos',
      items: [
        { label: 'DIOT / IVA',    icon: 'pi pi-percentage', route: '/contabilidad/diot',      permission: Permission.FISCAL_DIOT_VER },
        { label: 'Provisionales', icon: 'pi pi-calculator', route: '/contabilidad/impuestos', permission: Permission.FISCAL_DIOT_VER },
      ],
    },
    {
      title: 'Credenciales',
      items: [
        { label: 'e.firma', icon: 'pi pi-key', route: '/contabilidad/credenciales', permission: Permission.FISCAL_CREDENCIALES_GESTIONAR },
      ],
    },
  ];

  // Compras / Reabastecimiento (Fase RA — ADR-030). Existencia crítica → sugerido →
  // requisición (HITL). Proyecto propio; cada submódulo gateado por su permiso COMPRAS_*.
  //
  // `[NAV.6]` (2026-10-26) **El sidebar de Compras cabe sin scroll.** Medido en el template:
  // cabecera 57 px + pie 165 px + márgenes 32 px fijos; cada renglón 48 px y cada título de
  // grupo 44 px. Con 19 renglones en 6 grupos pedía ~1,390 px — no cabía en ninguna pantalla.
  // Ahora son 11 renglones en 3 grupos: ~886 px, que caben en un 1920×1080 al 100 % (~920 px
  // útiles en Chrome). ⚠️ Una laptop 1920×1080 al 125 % deja ~740 px y todavía hace scroll; eso
  // ya no se arregla agrupando: las palancas son el alto del renglón con mouse y los botones del pie,
  // que repiten el menú del avatar.
  //
  // Cómo se plegó: cada etapa con más de una pantalla es UNA entrada con su barra (`tabs:`), y la
  // barra la pintan TODAS sus páginas antes de quitar sus renglones — `[NAV.2]` lo hizo al revés y
  // dejó 19 pantallas sin camino (`check-sidebar-tabs.js` lo vigila). Cada pestaña conserva su
  // permiso: la entrada se ve si la persona ve al menos una y la lleva a la primera que puede ver.
  // Las de uso alto siguen siendo renglón propio (Pedido 316 visitas en 30 días, Control de
  // entradas 182, Catálogo 127, Existencia 47); la que se pliega con uso alto (Requisiciones, 51)
  // es la PRIMERA pestaña de su apartado, que queda justo debajo de Pedido.
  //
  // Historia: `[NAV.4]` agrupó por etapa del flujo (docs/FLUJO_COMPRA_A_PAGO.md) · `[NAV.4.1]`
  // pegó el seguimiento al Pedido · `[NAV.5]` plegó Parámetros de compra · `[NAV.6]` pliega el resto.
  // Uso: telemetría de la suite (visitas = persona+sesión+día). ⚠️ Es un proxy: cuenta la pantalla
  // donde se cargó la página o se dejó la pestaña.
  private comprasNavGroups: { title: string; items: NavItem[] }[] = [
    {
      // De lo que se mira para decidir hasta lo que pasa con el pedido. Planeación y Compra eran
      // dos grupos; el título entre ellos separaba el Pedido de su paso siguiente.
      title: 'Compra',
      items: [
        // Existencia va ANTES de Pedido, y el orden es la tesis: primero ves qué hay, después
        // decides qué comprar. Es el mismo componente que /almacen/inventory/existencia.
        { label: 'Existencia',       icon: 'pi pi-box',       route: '/compras/existencia', permission: Permission.EXISTENCIA_VER },
        // `[NAV.6]` Hallazgos + Faltantes de piso: las dos señales de demanda que se miran ANTES de
        // pedir (ver `alertas-abasto-tabs.ts`).
        { label: ALERTAS_ABASTO_LABEL, icon: 'pi pi-flag', route: '/compras/hallazgos', tabs: ALERTAS_ABASTO_TABS },
        // `[PQ.94]` Temporadas: qué productos son de temporada y su ventana de venta. Va antes de Pedido,
        // como Existencia: se mira para decidir qué pedir (y qué ya no reponer).
        { label: 'Temporadas',       icon: 'pi pi-calendar',  route: '/compras/temporadas', permission: Permission.COMPRAS_TEMPORADAS_VER },
        // `[PQ.3.23]` Proveedores (DC32): la relación con el proveedor —Calendario, y después Citas, Revisión,
        // Acuerdos y Listas de precios— en UNA entrada (ver `proveedores-tabs.ts`). Aterriza en el Calendario
        // (`[PQ.3.5]`: a quién le toca la revisión hoy). `[NAV.7]` Pedido, a donde lleva, abre el grupo siguiente.
        { label: PROVEEDORES_LABEL, icon: 'pi pi-building', route: '/compras/calendario', tabs: PROVEEDORES_TABS },
        { label: 'Asistente (Thot)', icon: 'pi pi-comments',  route: '/compras/asistente', permission: Permission.COMPRAS_PEDIDO_GESTIONAR },
      ],
    },
    {
      // `[NAV.7]` Un apartado por documento de Kepler, en el orden en que avanza (ver `cadena-compra-tabs.ts`):
      // requisición → orden de compra → vale de entrada → orden de entrada → aplicación. Reemplaza a «Seguimiento
      // de compra» y «Control de entradas», que mezclaban pasos. Cada pestaña conserva su llave.
      // Vale y Orden de entrada van con `exact`: sus rutas son prefijo una de otra (`/compras/entradas…`), y sin
      // él el enlace del menú se encendería en las pantallas del otro apartado.
      title: 'Cadena de compra',
      items: [
        { label: PEDIDO_LABEL, icon: 'pi pi-cart-plus', route: '/compras/pedido', tabs: PEDIDO_TABS },
        { label: ORDEN_COMPRA_LABEL, icon: 'pi pi-file-edit', route: '/compras/oc-abiertas', tabs: ORDEN_COMPRA_TABS },
        { label: VALE_ENTRADA_LABEL, icon: 'pi pi-file-pdf', route: '/compras/entradas', tabs: VALE_ENTRADA_TABS, exact: true },
        { label: ORDEN_ENTRADA_LABEL, icon: 'pi pi-sitemap', route: '/compras/entradas/control', tabs: ORDEN_ENTRADA_TABS, exact: true },
        // ⭐ `[RE.47]` Renglón PROPIO a propósito: cuando sólo se llegaba por Control, la validación se detuvo
        // (1,201 facturas en «recibido», 8 validadas en toda la historia).
        { label: APLICACION_LABEL, icon: 'pi pi-check-square', route: APLICACION_ROUTE, permission: Permission.COMPRAS_ENTRADAS_VER },
      ],
    },
    {
      // RE.20.0 — los nombres son SUSTANTIVOS y usan **la palabra de la máquina de estados**: el
      // estado es "Por revisar" → la pantalla es "Revisión". `[NAV.6]` Recepción y Pago a proveedor
      // eran dos grupos: lo que llega y la deuda que eso deja son la misma etapa vista de dos lados.
      // `[NAV.7]` La recepción pasó a «Cadena de compra»; aquí queda lo que la compra deja por pagar.
      title: 'Pago',
      items: [
        // `[NAV.6]` Obligaciones → Qué vence → Cuentas de pago: lo que Compras le entrega a Finanzas.
        // Ver `pago-proveedor-tabs.ts`.
        { label: PAGO_PROVEEDOR_LABEL, icon: 'pi pi-wallet', route: '/compras/obligaciones', tabs: PAGO_PROVEEDOR_TABS },
      ],
    },
    {
      // Lo que se consulta o se mantiene, no lo que se opera.
      title: 'Catálogo y costos',
      items: [
        // [CAT.1] Vino de Ventas. [NAV.1] El catálogo entero en UNA entrada (eran DIEZ renglones). [PF.12.1] Aterriza
        // en «Productos»: conDestino() abre la PRIMERA pestaña visible, y las vacías salieron de CATALOGO_TABS.
        { label: 'Catálogo', icon: 'pi pi-shopping-bag', route: '/compras/catalogo', tabs: CATALOGO_TABS },
        // `[NP.7.L.26]` Levantamiento de fotos: abre a pantalla completa (sin este marco, pensado para el celular).
        // La entrada vive AQUÍ y no en el árbol de permisos: ahí va sin ruta a propósito, porque la clave se reparte
        // a todo rol y una ruta cambiaría el aterrizaje de cajeras y almacenistas (ver authz-tree, compras-levantamiento).
        { label: 'Levantamiento de fotos', icon: 'pi pi-camera', route: '/levantamiento', permission: Permission.CATALOGO_LEVANTAR },
        // `[NAV.5]` Proveedores, Categorías y Red de abasto: configuran el motor del pedido.
        { label: PARAMETROS_COMPRA_LABEL, icon: 'pi pi-sliders-h', route: '/compras/proveedores', tabs: PARAMETROS_COMPRA_TABS },
        // RE.20.5 — el MISMO dinero cortado distinto. `[NAV.6]` Costo por proveedor, Costo estándar y
        // Descuentos y apoyos en una entrada (ver `costos-compra-tabs.ts`).
        { label: COSTOS_COMPRA_LABEL, icon: 'pi pi-dollar', route: '/compras/costo-neto', tabs: COSTOS_COMPRA_TABS },
      ],
    },
  ];

  /** Icono por área de Almacén (WMS.1). Vive acá y no en `almacen-tabs.ts`
   *  porque es cosa del sidebar, no de la barra de tabs. */
  private readonly almacenAreaIcons: Record<string, string> = {
    anden: 'pi pi-truck',
    entrada: 'pi pi-inbox',
    inventario: 'pi pi-box',
    abasto: 'pi pi-shopping-cart',
    // [RD.45] Ruta Directa: la flota. No reusa `pi pi-truck` del Andén — dos items del mismo
    // sidebar con el mismo icono se leen como el mismo lugar.
    rutas: 'pi pi-directions',
    conteo: 'pi pi-qrcode',
    // [SDB.1] Lo que sale de la bodega hacia el piso.
    'salidas-bodega': 'pi pi-sign-out',
    control: 'pi pi-shield',
    'analisis-bi': 'pi pi-chart-line',
  };

  /**
   * **Diario de Movimientos — intocable** (decisión del equipo, 2026-08-31).
   * No entra en ninguna área: item propio, sin barra de tabs, y su ruta cuelga
   * fuera del shell. Se declara aparte a propósito para que un refactor futuro
   * de áreas no se lo lleve por delante.
   */
  private readonly almacenMovimientosItem: NavItem = {
    label: 'Movimientos',
    icon: 'pi pi-arrow-right-arrow-left',
    route: '/almacen/movimientos',
    permission: Permission.COMMERCIAL_MOVEMENTS_VER,
    anyOf: [Permission.COMMERCIAL_MOVEMENTS_VER, Permission.RECONCILIATION_VER],
  };

  /** [MX.3.2] Incidencias: lo que el motor no pudo dar por bueno. Va junto al Diario, fuera de las áreas igual que él. */
  private readonly almacenIncidenciasItem: NavItem = {
    label: 'Incidencias',
    icon: 'pi pi-exclamation-triangle',
    route: '/almacen/incidencias',
    permission: Permission.COMMERCIAL_MOVEMENTS_VER,
    anyOf: [Permission.COMMERCIAL_MOVEMENTS_VER, Permission.RECONCILIATION_VER],
  };

  /**
   * Almacén (WMS) — **Fase WMS.1**: un área = **un** item de sidebar; los
   * subtemas son **tabs** (`app-page-tabs`).
   *
   * Antes eran 3 grupos con **19 items planos**, y tres de ellos —*Caducidades*,
   * *Recepción*, *Vales de entrada*— no eran tres áreas: eran tres estados del
   * MISMO trabajo (un vale pasa por los tres).
   *
   * Es un **getter** y no un campo porque la ruta destino de cada área se elige
   * en vivo: **el primer tab que el rol alcanza**. Con ruta fija, un contador
   * con solo `CONTAR` aterrizaría en Folios (`SUPERVISAR`) y comería un 403, y
   * un promotor con solo `EXPIRY_VER` perdería las hojas de anaquel. La fuente
   * única de áreas y tabs es `modules/almacen/almacen-tabs.ts`.
   */
  private get almacenNavGroups(): { title: string; items: NavItem[] }[] {
    const items: NavItem[] = [];
    for (const area of ALMACEN_AREAS) {
      // Áreas ocultas (WMS-REC.7): siguen resolviendo URLs y dando su barra de
      // tabs por deep-link, pero no se pintan como puerta de entrada. Es el caso
      // de `entrada`, reemplazada por el Andén.
      if (area.hidden) continue;
      // Primera pantalla accesible → destino del item. Incluye las de foco
      // (`focusEntries`) al final: un contador con solo CONTAR no alcanza
      // ningún tab de Conteo y aterriza en Contar. Si no hay ninguna, el área
      // no se pinta (el rol no tiene nada que hacer ahí).
      // ⛔ [MCP.39] Con `pestanaVisible`, la MISMA regla que la barra (respeta `anyOf`). Antes era
      // `!t.permission || canPerm(t.permission)`: una pestaña con `anyOf` contaba como abierta para
      // TODOS. Medido en prod el 2026-12-05: los 9 `almacenista` y los 3 de Prevención tocaban
      // «Conteo», caían en Folios (sólo SUPERVISAR o ASIGNAR) y la ruta los rebotaba.
      const landing = almacenLandingCandidates(area).find((t) => pestanaVisible(t, (p) => this.canPerm(p)));
      if (!landing) continue;
      items.push({
        label: area.label,
        icon: this.almacenAreaIcons[area.key] ?? 'pi pi-circle',
        route: landing.route,
        // Mismo permiso que el destino: `hasPermFor` volverá a evaluarlo y
        // coincidirá con `pestanaVisible`, así que nunca hay item que no se pueda abrir.
        ...(landing.anyOf?.length
          ? { anyOf: landing.anyOf }
          : { permission: landing.permission ?? Permission.COMMERCIAL_INVENTORY_VER }),
        // Resaltado por área, resuelto con el mismo `resolveAlmacenArea` que
        // alimenta la barra de tabs → nunca dos items activos a la vez.
        activeAreaKey: area.key,
      });
    }
    // Movimientos va al final, fuera de las áreas y sin activePrefixes: su
    // propio routerLinkActive lo resuelve. Intocable.
    if (this.hasPermFor(this.almacenMovimientosItem)) items.push(this.almacenMovimientosItem);
    if (this.hasPermFor(this.almacenIncidenciasItem)) items.push(this.almacenIncidenciasItem);
    return items.length ? [{ title: 'WMS', items }] : [];
  }

  // Reparto (entrega a domicilio, personal de tienda). El repartoGuard ya controla
  // el acceso a la superficie, por eso el nav no se re-filtra por permiso.
  private repartoNavItems: NavItem[] = [
    // ⛔ `[VEC.7]` Surtido NO estaba acá, y por eso no se podía llegar desde el menú.
    // La Fase SU (ADR-067) construyó la pantalla, le dio ruta propia, ajustó el `repartoGuard`
    // y el `repartoHomeGuard` para que `almacenista` no rebotara… y nunca la agregó al nav.
    // Quedaba alcanzable sólo escribiendo la URL o entrando por «Mi trabajo» — o sea invisible
    // para quien abre Reparto por el sidebar, que es como se abre un proyecto.
    // Va PRIMERO porque es lo primero del flujo: se surte, después se reparte.
    // ⚠️ Es el ÚNICO con permiso propio (`COMMERCIAL_PICKING_VER`): los otros cuatro usan
    // `REPARTO_DESPACHAR`, que `almacenista` tiene en **false explícito**. Si se copiara el
    // permiso del vecino, la persona que surte seguiría sin ver su propia pantalla.
    { label: 'Surtido',          icon: 'pi pi-list-check', route: '/reparto/surtido',          permission: Permission.COMMERCIAL_PICKING_VER },
    { label: 'Asignar pedido',   icon: 'pi pi-send',       route: '/reparto/asignar',          permission: Permission.REPARTO_DESPACHAR },
    { label: 'Pedidos WhatsApp', icon: 'pi pi-whatsapp',   route: '/reparto/pedidos-whatsapp', permission: Permission.REPARTO_DESPACHAR },
    { label: 'Seguimiento',      icon: 'pi pi-map-marker', route: '/reparto/seguimiento',      permission: Permission.REPARTO_DESPACHAR },
    { label: 'Cortes de caja',   icon: 'pi pi-wallet',     route: '/reparto/cortes',           permission: Permission.REPARTO_DESPACHAR },
  ];

  /**
   * Título de la primera sección del sidebar. En «Venta al detalle» se llama «Auditoría en
   * ruta»: la auditoría de ejecución NO es el proyecto, es LO QUE SE HACE adentro (decisión
   * 2026-09-21, junto con el renombre de la tarjeta). Decía «Trade», que no se lo dice a nadie
   * que no venga de trade marketing. Resto de proyectos, «Operaciones».
   */
  mainSectionTitle = computed(() =>
    this.currentProject() === 'trademk' ? 'Auditoría en ruta' : 'Operaciones',
  );

  navItems = computed(() => {
    const user = this.user();
    if (!user) return [];
    // Reparto: superficie de personal de tienda; nav propio, sin depender del dashboard completo.
    if (this.currentProject() === 'reparto') {
      return this.dedupeByRoute(this.repartoNavItems.filter((i) => this.hasPermFor(i)));
    }
    if (this.currentProject() === 'mkt') {
      return this.dedupeByRoute(this.mktNavItems.filter((i) => this.hasPermFor(i)));
    }
    // Finanzas: superficie contable con nav propio, sin depender del dashboard completo
    // (un usuario de finanzas puede no tener REPORTES_VER_*). Cada item por su permiso:
    // el route-guard bloquea la navegación pero no oculta el link.
    if (this.currentProject() === 'finanzas') {
      return this.dedupeByRoute(this.flatOf(this.finanzasNavGroups).filter((i) => this.hasPermFor(i)));
    }
    // Contabilidad: superficie contable/fiscal propia. Un rol contable puede no tener
    // REPORTES_VER_* → early-return para que el sidebar no quede vacío. Cada item por permiso.
    if (this.currentProject() === 'desarrolladores') {
      return this.dedupeByRoute(this.flatOf(this.desarrolladoresNavGroups).filter((i) => this.hasPermFor(i)));
    }
    if (this.currentProject() === 'servicio') {
      return this.dedupeByRoute(this.flatOf(this.servicioNavGroups).filter((i) => this.hasPermFor(i)));
    }
    if (this.currentProject() === 'sucursal') {
      return this.dedupeByRoute(this.flatOf(this.sucursalNavGroups).filter((i) => this.hasPermFor(i)));
    }
    if (this.currentProject() === 'tareas') {
      return this.dedupeByRoute(this.flatOf(this.tareasNavGroups).filter((i) => this.hasPermFor(i)));
    }
    if (this.currentProject() === 'vales') {
      return this.dedupeByRoute(this.flatOf(this.valesNavGroups).filter((i) => this.hasPermFor(i)));
    }
    if (this.currentProject() === 'rh') {
      return this.dedupeByRoute(this.flatOf(this.rhNavGroups).filter((i) => this.hasPermFor(i)));
    }
    if (this.currentProject() === 'contabilidad') {
      return this.dedupeByRoute(this.flatOf(this.contabilidadNavGroups).filter((i) => this.hasPermFor(i)));
    }
    // Compras: superficie propia con nav propio (un comprador puede no tener REPORTES_VER_*).
    // Cada item por su permiso: sin esto, dar COMPRAS_ENTRADAS_VER a un auxiliar le
    // mostraba las 12 vistas del módulo y al hacer clic rebotaba en el route-guard.
    if (this.currentProject() === 'compras') {
      return this.dedupeByRoute(this.flatOf(this.comprasNavGroups).filter((i) => this.hasPermFor(i)));
    }
    // Tienda: superficie de sucursal (cajeras/encargados). Un rol `sucursal` no tiene
    // REPORTES_VER_* → sin este early-return el nav de tienda no renderizaría. Cada item
    // se filtra por su permiso (STORE_LIVE_VER / STORE_ARQUEO_VER / STORE_LABELS_VER).
    if (this.currentProject() === 'tienda') {
      return this.dedupeByRoute(this.flatOf(this.tiendaNavGroups).filter((i) => this.hasPermFor(i)));
    }
    // Almacén / Logística: superficies operativas con nav propio. Un rol operativo
    // (p.ej. `compras`, encargado de almacén) NO tiene REPORTES_VER_EQUIPO/GLOBAL,
    // así que sin este early-return caía en el gate `!fullDashboard` de abajo y el
    // sidebar quedaba vacío. Cada item se filtra por su permiso (COMMERCIAL_INVENTORY_*, etc.).
    if (this.currentProject() === 'almacen') {
      return this.dedupeByRoute(this.flatOf(this.almacenNavGroups).filter((i) => this.hasPermFor(i)));
    }
    if (this.currentProject() === 'logistica') {
      return this.dedupeByRoute(this.flatOf(this.logisticaNavGroups).filter((i) => this.hasPermFor(i)));
    }
    // `[E.13]` Telemarketing. El operador entra con `COMMERCIAL_TELEVENTA_OPERATE` y NO tiene
    // `REPORTES_VER_*`, así que sin este early-return caía en el gate `!fullDashboard` de abajo
    // y el sidebar le quedaba vacío — el mismo defecto que ya pagaron tienda y compras.
    if (this.currentProject() === 'telemarketing') {
      return this.dedupeByRoute(this.flatOf(this.telemarketingNavGroups).filter((i) => this.hasPermFor(i)));
    }
    // Colaborador restringido (sin reportes de equipo/global): solo captura diaria.
    const legacy = user.permissions;
    const fullDashboard =
      legacy?.[Permission.REPORTES_VER_EQUIPO] === true ||
      legacy?.[Permission.REPORTES_VER_GLOBAL] === true;
    if (!fullDashboard) {
      // El vendedor (CAPTURE_TICKET_USE) usa su app dedicada (/vendor), no Trade:
      // acá no se le muestra "Captura Diaria". El colaborador sin esa capacidad sí.
      const isVendor = legacy?.[Permission.CAPTURE_TICKET_USE] === true;
      return this.dedupeByRoute(
        this.tradeMkNavItems.filter(
          (i) => i.route === '/dashboard/captures' && !isVendor && this.hasPermFor(i),
        ),
      );
    }
    const project = this.currentProject();
    const items =
      project === 'comercial'
        ? this.flatOf(this.comercialNavGroups)
        : project === 'admin'
        ? this.adminNavItems
        : this.tradeMkNavItems;
    return this.dedupeByRoute(items.filter((i) => this.hasPermFor(i)));
  });

  /**
   * Secciones del sidebar. Comercial se agrupa por dominio (Ventas, Inventario,
   * Catálogo, Ruta); el resto de proyectos conserva su estructura previa
   * (Trade: principal + Captura Vendedor + Administración; admin/logística: una
   * sola sección). Grupos vacíos (sin items con permiso) se descartan.
   */
  navGroups = computed<{ title: string; items: NavItem[] }[]>(() => {
    const user = this.user();
    if (!user) return [];
    // Cada superficie agrupa sus submódulos por dominio (títulos de sección), como
    // Trade/Comercial. TODAS filtran por permiso: el route-guard bloquea la
    // navegación pero NO oculta el link, así que sin filtrar el sidebar mostraba
    // el módulo completo y al hacer clic rebotaba. Efecto reportado: dar
    // COMPRAS_ENTRADAS_VER a un auxiliar "le daba acceso a todo Compras".
    if (this.currentProject() === 'reparto') {
      return this.mapGroups([{ title: 'Reparto', items: this.repartoNavItems }], true);
    }
    if (this.currentProject() === 'mkt') {
      return this.mapGroups([{ title: 'Mercadotecnia', items: this.mktNavItems }], true);
    }
    if (this.currentProject() === 'finanzas') {
      return this.mapGroups(this.finanzasNavGroups, true);
    }
    if (this.currentProject() === 'desarrolladores') {
      return this.mapGroups(this.desarrolladoresNavGroups, true);
    }
    if (this.currentProject() === 'servicio') {
      return this.mapGroups(this.servicioNavGroups, true);
    }
    if (this.currentProject() === 'sucursal') {
      return this.mapGroups(this.sucursalNavGroups, true);
    }
    if (this.currentProject() === 'tareas') {
      return this.mapGroups(this.tareasNavGroups, true);
    }
    if (this.currentProject() === 'vales') {
      return this.mapGroups(this.valesNavGroups, true);
    }
    if (this.currentProject() === 'rh') {
      return this.mapGroups(this.rhNavGroups, true);
    }
    if (this.currentProject() === 'contabilidad') {
      return this.mapGroups(this.contabilidadNavGroups, true);
    }
    if (this.currentProject() === 'compras') {
      return this.mapGroups(this.comprasNavGroups, true);
    }
    if (this.currentProject() === 'tienda') {
      return this.mapGroups(this.tiendaNavGroups, true);
    }
    if (this.currentProject() === 'almacen') {
      return this.mapGroups(this.almacenNavGroups, true);
    }
    if (this.currentProject() === 'logistica') {
      return this.mapGroups(this.logisticaNavGroups, true);
    }
    if (this.currentProject() === 'telemarketing') {
      return this.mapGroups(this.telemarketingNavGroups, true);
    }
    if (this.currentProject() === 'admin') {
      // `[SN.4]` §22 de la spec: "Administración" → "Configuración de la suite" cuando se refiere
      // a usuarios y permisos. (La sección "Administración" de Trade, más abajo, es otra cosa:
      // catálogos y planograma, y se queda.)
      return this.mapGroups([{ title: 'Configuración de la suite', items: this.adminNavItems }], true);
    }
    if (this.currentProject() === 'comercial') {
      return this.mapGroups(this.comercialNavGroups, true);
    }
    const groups: { title: string; items: NavItem[] }[] = [];
    // Agrupar las superficies de mapa bajo una sección "Mapas" (hermanas).
    const MAP_ROUTES = new Set(['/dashboard/field-map', '/dashboard/route-audit', '/dashboard/commercial-map']);
    const all = this.navItems();
    const mapItems = all.filter((i) => MAP_ROUTES.has(i.route));
    const mainItems = all.filter((i) => !MAP_ROUTES.has(i.route));
    if (mainItems.length) groups.push({ title: this.mainSectionTitle(), items: mainItems });
    if (mapItems.length) groups.push({ title: 'Mapas', items: mapItems });
    if (this.adminItems().length) groups.push({ title: 'Administración', items: this.adminItems() });
    return groups;
  });

  /**
   * Dedupe por route preservando el primero que pasó el filtro de permisos.
   * Evita dos items al mismo destino (ej. "Captura Diaria" y "Captura de
   * vendedor" → /dashboard/captures): el usuario full ve "Captura Diaria",
   * el vendedor sin VISITAS_REGISTRAR ve "Captura de vendedor".
   */
  private dedupeByRoute(items: NavItem[], seen = new Set<string>()): NavItem[] {
    return items.filter((i) => {
      if (seen.has(i.route)) return false;
      seen.add(i.route);
      return true;
    });
  }

  /** Aplana los grupos de un proyecto a una lista de items (para navItems/bottomNav/título). */
  private flatOf(groups: { title: string; items: NavItem[] }[]): NavItem[] {
    return groups.flatMap((g) => g.items.map((i) => this.conDestino(i)));
  }

  /**
   * `[GX.80]` El destino de un área con pestañas: la PRIMERA que la persona ve. Quien firma cae en
   * «Aprobación de gastos»; quien sólo captura, en «Mis gastos». Un item sin `tabs` no cambia.
   */
  private conDestino(item: NavItem): NavItem {
    if (!item.tabs) return item;
    const primera = primeraPestanaVisible(item.tabs, (p) => this.canPerm(p));
    return primera ? { ...item, route: primera.route } : item;
  }

  /** Mapea grupos → {title, items} filtrados; descarta grupos vacíos. `filter`=aplicar permiso. */
  private mapGroups(groups: { title: string; items: NavItem[] }[], filter: boolean): { title: string; items: NavItem[] }[] {
    // `[CSU.51]` Una pantalla sale UNA vez en todo el menú, no una por grupo: un área con pestañas puede caer en la misma
    // ruta que una entrada de otro grupo (la primera que la persona ve) y se pintaban las dos. Gana la de arriba, igual
    // que en la lista plana (`navItems`), que ya quitaba repetidos entre grupos.
    const vistas = new Set<string>();
    return groups
      .map((g) => ({ title: g.title, items: g.items.map((i) => this.conDestino(i)) }))
      .map((g) => ({ title: g.title, items: this.dedupeByRoute(filter ? g.items.filter((i) => this.hasPermFor(i)) : g.items, vistas) }))
      .filter((g) => g.items.length > 0);
  }

  adminItems = computed(() => {
    const user = this.user();
    if (!user) return [];
    // Solo Trade Marketing tiene sección admin separada (catálogos + planograma).
    // En /comercial y /admin no hay sub-sección admin.
    if (this.currentProject() !== 'trademk') return [];
    return this.tradeMkAdminItems.filter((i) => this.hasPermFor(i));
  });

  /**
   * Items del menú que abre el avatar/nombre del usuario en el topbar.
   * Reactivo al theme actual (cambia el copy/icono del toggle) y al user
   * (oculta "Proyectos" si no aplica). Reemplaza la dependencia exclusiva
   * de los botones del footer del sidebar — útil cuando el usuario está
   * restringido (sin sidebar) o en mobile con el menú cerrado.
   */
  /**
   * `[MT.3]` El menú de multitarea: una ACCIÓN y una PREFERENCIA, que son dos
   * cosas distintas y por eso van separadas por una línea.
   *
   * La acción no cambia el estado de nada. La preferencia sí, y se sincroniza
   * con las demás ventanas (`[MT.2]`): una preferencia de multitarea que no
   * llega a las otras ventanas es una preferencia que miente.
   */
  readonly mtMenuOpen = signal(false);

  /**
   * `[MT.3]` Clic DERECHO sobre el botón = el menú de opciones.
   *
   * El par de botones del ratón se reparte como en cualquier cosa que se pueda
   * abrir: **izquierdo hace lo de siempre** —abrir esta pantalla en otra
   * pestaña, que es la acción y lo que la gente viene a hacer— y **derecho
   * ofrece las opciones**, que es donde se elige el predeterminado para los
   * detalles. Un menú de preferencias no debería cobrarse el clic principal.
   *
   * `preventDefault` no es ceremonia: sin él el navegador dibuja SU menú
   * contextual encima del nuestro y el gesto hace dos cosas a la vez.
   *
   * ⭐ El teclado NO se queda afuera: `Shift+F10` y la tecla de menú emiten
   * `contextmenu` de forma nativa, así que quien navega sin ratón llega al
   * mismo sitio. Por eso el botón conserva su `aria-haspopup`.
   */
  abrirMenuConClicDerecho(ev: MouseEvent, menu?: Menu): void {
    ev.preventDefault();
    menu?.toggle(ev);
  }
  readonly mtMenu = computed<MenuItem[]>(() => {
    const modo = this.multitarea.modo();
    /** El modo se dice con el ícono Y con la palabra: un check solo obliga a
     *  acordarse de qué significaba que estuviera prendido. */
    const opcion = (m: ModoDetalle, label: string, icono: string): MenuItem => ({
      label,
      icon: modo === m ? 'pi pi-check-circle' : icono,
      styleClass: modo === m ? 'mt-menu-on' : undefined,
      command: () => this.multitarea.ponerModo(m),
    });
    return [
      {
        label: 'Abrir esta pantalla en otra ventana',
        icon: 'pi pi-external-link',
        command: () => this.multitarea.abrirEstaPantallaAparte(),
      },
      { separator: true },
      { label: 'Al abrir un detalle…', disabled: true },
      opcion('aqui', 'Reemplazar esta pantalla', 'pi pi-stop'),
      opcion('lado', 'Abrirlo al lado (pantalla partida)', 'pi pi-stop'),
      opcion('ventana', 'Abrirlo en otra ventana', 'pi pi-stop'),
    ];
  });

  // ── [MT.5] Pantalla partida ────────────────────────────────────────────────
  // El panel se fue entero a core/panel/panel-lateral.component.ts para que lo
  // comparta el shell de «Mi trabajo». El layout sólo le pasa el kiosco.

  userMenu = computed<MenuItem[]>(() => {
    const isDark = this.themeService.isMonochrome();
    return [
      {
        label: isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro',
        icon: isDark ? 'pi pi-sun' : 'pi pi-moon',
        command: () => this.toggleTheme(),
      },
      {
        label: 'Mi trabajo',
        icon: 'pi pi-home',
        command: () => this.goToProjects(),
      },
      { separator: true },
      {
        label: 'Cerrar sesión',
        icon: 'pi pi-sign-out',
        styleClass: 'text-content-main',
        command: () => this.logout(),
      },
    ];
  });

  /**
   * "Restringido" = el usuario tiene como máximo una vista accesible.
   * En ese caso ocultamos el sidebar y dejamos solo el topbar con logout.
   * Antes esto se basaba en `reports_team`, lo que dejaba sin sidebar a
   * usuarios con permisos válidos (p.ej. VER_SEGUIMIENTO).
   */
  /**
   * `[MS.3.1]` ¿Se ofrece «Reportar un problema» en el header? Quien tiene `SERVICIO_REPORTAR`. Es la
   * ÚNICA entrada para quien sólo reporta: la clave no es destino del mapa de la suite a propósito
   * (le quitaría a cajeras y almacenistas su entrada directa a `/projects`).
   */
  puedeReportar = computed(() => this.perms.has(Permission.SERVICIO_REPORTAR));

  /**
   * `[NP.7]` ¿Se ofrece «Levantar productos» en el header? Quien tiene `CATALOGO_LEVANTAR` (todo rol con personas).
   * Misma razón que `puedeReportar`: es la ÚNICA entrada a `/levantamiento`, que no es destino del mapa.
   */
  puedeLevantar = computed(() => this.perms.has(Permission.CATALOGO_LEVANTAR));

  isRestricted = computed(() => {
    // Modo "kiosco" (oculta el chrome) SOLO para el colaborador de Trade con acceso
    // a una sola pantalla (Captura). Las superficies dedicadas (finanzas, reparto,
    // tienda, etc.) tienen su propio nav aunque sea de 1 item → nunca se restringen.
    if (this.currentProject() !== 'trademk') return false;
    return this.navItems().length + this.adminItems().length <= 1;
  });

  /**
   * Bottom nav activo cuando: mobile + no restringido. Trae los primeros 4
   * items del proyecto activo. Si hay más, el slot #5 es "Más" → abre drawer.
   * Patrón FB / Instagram / Twitter / Slack mobile.
   */
  useBottomNav = computed(() => this.isMobile() && !this.isRestricted() && !this.sinMarco());

  /**
   * ⭐⭐ `[ICR.M22]` **La pantalla de foco no lleva marco: ni barra lateral, ni topbar, ni migas,
   * ni barra inferior.** Edgar, 2026-11-30, mirando la pantalla del contador: *«está viendo
   * demasiada información»*.
   *
   * Lo que se midió ese día en la pantalla viva, contando los controles que la persona puede
   * tocar — y cuántos de ellos son de la tarea:
   *
   * | | celular (420px) | computadora |
   * |---|---:|---:|
   * | antes de iniciar | 2 de 12 | 2 de 24 |
   * | con la jornada activa | 2 de 8 | — |
   *
   * O sea que al contador se le ofrecían **Inventario, Ubicaciones, Abasto, Pedidos, Ruta
   * Directa, Andén, Etiquetas, Control, Análisis BI, Movimientos, Incidencias, Mi trabajo, tema
   * oscuro, cerrar sesión, notificaciones, «Levantar productos» y «Reportar un problema»**
   * mientras tenía la tarima enfrente. La intención contraria ya estaba escrita en
   * `app.routes.ts` desde WMS.1; lo que faltaba era cumplirla.
   *
   * ⛔ El `countFocusGuard` NO sustituye a esto: pregunta DESPUÉS de que la persona ya tocó y ya
   * se distrajo, y un diálogo a media tarima es peor que no ofrecer la salida.
   */
  sinMarco = this.countFocus.sinMarco;

  bottomNavItems = computed(() => {
    if (!this.useBottomNav()) return [];
    return ordenarParaBarraMovil(this.navItems()).slice(0, 4);
  });

  hasOverflowItems = computed(() => {
    if (!this.useBottomNav()) return false;
    // Siempre ofrecer "Más" en móvil: abre el drawer con TODAS las secciones y el
    // footer (Proyectos / Tema / Cerrar sesión). Sin esto, proyectos con ≤4 items
    // (ej. Finanzas) quedaban sin hamburguesa NI "Más" → el menú lateral no se abría.
    return true;
  });

  // ── Page title (reactivo a NavigationEnd) ──────────────────────────
  currentPageTitle = computed(() => {
    const url = this.currentUrl();
    const all = [...this.navItems(), ...this.adminItems()];
    // WMS.1 — el item de ÁREA manda, y se resuelve con `resolveAlmacenArea`
    // (prefijo más largo), no con el match laxo de abajo. Ese match decía
    // "Inventario" en `/almacen/inventory/ubicaciones`, que pertenece a
    // **Entrada**, sólo porque la URL empieza con `/almacen/inventory/`.
    // Mismo bug de prefijo ingenuo que ya se corrigió en el resaltado del
    // sidebar. Sólo aplica a los items que declaran `activeAreaKey`, así que
    // el resto de los proyectos cae al comportamiento de siempre.
    const byArea = all.find((i) => this.isNavActive(i));
    if (byArea) return byArea.label;
    // Match más laxo que ===: cubre query params, hijos y trailing slashes.
    const item =
      all.find((i) => url === i.route) ||
      all.find((i) => url.startsWith(i.route + '/')) ||
      all.find((i) => url.startsWith(i.route + '?'));
    if (item) return item.label;
    // Las páginas que viven en pestañas (Contabilidad, Compras, Finanzas…) no son items de
    // nav, así que caían acá — y "Página Actual" es un placeholder que NUNCA es correcto: en
    // /contabilidad/movimientos-no-asociados el breadcrumb decía "Contabilidad / Página
    // Actual". El último segmento del slug ya es el nombre de la página en toda la app.
    return this.tituloDesdeUrl(url) ?? 'Página Actual';
  });

  /**
   * "movimientos-no-asociados" → "Movimientos no asociados". Sólo para slugs de palabras:
   * un id o un UUID en la URL devuelve null y se mantiene el texto anterior, porque
   * "Abc 123" como título de página es peor que un genérico.
   */
  private tituloDesdeUrl(url: string): string | null {
    const seg = url.split(/[?#]/)[0].split('/').filter(Boolean).pop();
    if (!seg || !/^[a-záéíóúüñ]+(-[a-záéíóúüñ]+)*$/i.test(seg)) return null;
    const t = seg.replace(/-/g, ' ');
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  // ── Routing ───────────────────────────────────────────────────────
  /** En mobile el sidebar se cierra al tocar un link de navegación. */
  onNavClick(): void {
    if (this.isMobile()) this.closeSidebar();
  }

  /**
   * `[SEG.2]` El cierre de sesión VOLUNTARIO derriba la app: `logout({ derribar: true })` borra
   * el rastro y recarga con una navegación dura. Con `router.navigate` el inyector sobrevive y
   * los servicios `root` se quedan con los datos de quien se fue — y en un mostrador o una
   * tablet compartida, el siguiente los ve.
   */
  logout(): void {
    this.haptic.impact('medium');
    this.authService.logout({ derribar: true });
  }

  /**
   * A "Mi trabajo". `state.stay` es el escape de la auto-entrada: quien tiene UNA sola puerta
   * entra directo al abrir la landing, pero si viene desde acá es porque QUIERE verla.
   */
  goToProjects(): void {
    this.haptic.impact('light');
    this.router.navigate([LANDING_ROUTE], { state: { stay: true } });
  }

  /** Wrapper: theme toggle + haptic. Usar este en lugar de llamar al service directo. */
  toggleTheme(): void {
    this.haptic.selection();
    this.themeService.toggleMonochrome();
  }
}
