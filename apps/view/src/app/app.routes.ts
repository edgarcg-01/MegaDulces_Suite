import { inject } from '@angular/core';
import { CanMatchFn, Route, Router, Routes, UrlMatcher } from '@angular/router';
import { LayoutComponent } from './modules/dashboard/layout/layout.component';
import { authGuard } from './core/guards/auth.guard';
import { aFilaDeSurtido, aSurtirPreventa, mesaSoloConPedido } from './modules/almacen/almacen-pedidos.redirecciones';
import { permissionGuard, explicitPermissionGuard, anyPermissionGuard, carteraEntryGuard, gastosAreaEntryGuard, colaboradorGuard, comercialHomeGuard, mktHomeGuard, almacenHomeGuard, logisticaHomeGuard, comprasHomeGuard, finanzasHomeGuard, contabilidadHomeGuard, adminHomeGuard, repartoHomeGuard, telemarketingHomeGuard, preciosHomeGuard, desarrolladoresHomeGuard, servicioHomeGuard, rhHomeGuard, tareasHomeGuard, valesHomeGuard } from './core/guards/permission.guard';
import { aLaPantallaUnica } from './modules/rh/rh-una-pantalla.guard';
import { destinoDeSucursal } from './modules/sucursal/sucursal-personal.util';
import { Permission } from './core/constants/permissions';
import { PermissionsService } from './core/services/permissions.service';

import { televentaGuard } from './modules/televenta/televenta.guard';
import { repartoGuard } from './modules/reparto/reparto.guard';
import { storeEntryRedirect } from './modules/tienda/tienda.guards';
import { AnalisisStateService } from './modules/tienda/analisis/analisis-state.service';
import { KeplerNoEscritoApi } from './modules/almacen/shared/kepler-no-escrito.api';
import { rutasDelPanel } from './core/panel/panel-routes';
import { SplitShellComponent } from './core/panel/split-shell.component';
import { countFocusGuard } from './core/guards/count-focus.guard';
import { contarInventarioGuard } from './core/guards/contar-inventario.guard';
import { supervisorTreceGuard } from './core/guards/supervisor-trece.guard';
import { unsavedChangesGuard } from './core/guards/unsaved-changes.guard';

/** `[LE.6.9]` Quien tiene la clave del cambio entra a la Ventanilla; los demás siguen en Captura (D34). */
// Con la clave EXPLÍCITA: el superadmin pasa todas las claves y no opera la caja (D23, D40).
export const trabajaEnVentanilla: CanMatchFn = () => inject(PermissionsService).hasExplicit(Permission.FINANCE_CAJA_VENTANILLA);

/**
 * El aux route del panel se activa **sólo si la URL trae algo para el panel**.
 *
 * ⛔ Acá estaba el defecto de fondo, y está una capa más abajo de donde parecía.
 * Esto era `path: ''`, y a una ruta de outlet NOMBRADO con hijos y sin
 * componente Angular le pone `ɵEmptyOutletComponent` por su cuenta
 * (`standardizeConfig`). O sea que el camino vacío matcheaba SIEMPRE, el outlet
 * `panel` emitía `(activate)` en **todas** las pantallas de la Suite, y el
 * layout —que escucha justamente ese evento para saber si hay panel— abría 960
 * px de columna que nadie pidió. La X entonces "no hacía nada": sacaba el panel
 * de la URL (eso funcionaba) pero el outlet se volvía a activar solo.
 *
 * Medido en producción sobre `176dee6e`: `/comercial/command-center`, una URL
 * sin nada de panel, abría el panel con el 404 de la app adentro.
 *
 * `consumed: []` no consume segmentos: deja que los hijos —el espejo— matcheen
 * el camino completo. Lo único que agrega es la condición que faltaba.
 */
const soloSiPidenPanel: UrlMatcher = (segmentos) => (segmentos.length > 0 ? { consumed: [] } : null);

// ⛔ `r.path !== '**'`: el 404 de la app vive DENTRO del layout (para salir por
// el sidebar), así que cumple las otras dos condiciones y se colaba como área.
// Espejarlo mete un comodín en el panel; recibir el aux route le pone un panel
// al propio 404. Un comodín no es un área: no tiene camino propio que prefijar.
const esArea = (r: Route) =>
  r.component === LayoutComponent && !!r.children?.length && !!r.path && r.path !== '**';

export const routes: Routes = [
  {
    // `[BND.3]` ⚠️ LAZY a propósito, aunque sea la primera pantalla. Era la ÚNICA ruta eager
    // aparte del shell, y con ella viajaba `@angular/forms` entero al arranque: 57.7 KB medidos
    // dentro del `main` de producción, para TODO el mundo — incluida la mayoría, que llega con
    // sesión abierta y nunca ve este formulario. Ningún otro archivo del grafo eager importa
    // forms (verificado), así que sale del `main` con la ruta.
    // El costo es una petición de ~70 KB antes de pintar el login; el beneficio es que el resto
    // de la app arranca 70 KB más liviana siempre.
    path: 'login',
    loadComponent: () => import('./modules/auth/login/login.component').then((m) => m.LoginComponent),
    // `[BND.4]` ⛔ Sin esto, hacer el login lazy ABRE UNA REGRESIÓN OFFLINE, y es sutil: el
    // service worker precachea `/main-*.js` (grupo `app`, prefetch) pero los chunks caen en el
    // grupo `chunks`, que es **lazy** — se guardan recién después de pedirlos una vez. Mientras
    // el login vivía dentro de `main` viajaba precacheado siempre; ahora un equipo con la sesión
    // vencida y sin red se quedaba sin la pantalla donde escribirla. Falla igual con o sin esto
    // (autenticar necesita API), pero la diferencia es ver el formulario o ver un error de carga.
    // La precarga es opt-in y llega 8 s después del arranque, así que NO toca el bundle inicial:
    // baja en segundo plano y el service worker la guarda. Es el único `preload: true` del repo.
    data: { preload: true }
  },
  // `[SN.3]` "Mi trabajo": la landing por espacios de responsabilidad (ADR-061). Conserva la URL
  // `/projects` a propósito: renombrarla es cosmético y toca 7 archivos + la PWA. Lazy como el
  // resto: quien tiene una sola puerta ni la ve (auto-entrada), así que no va en el chunk inicial.
  // `[MT.5]` ⚠️ Mi trabajo NO entra al layout, y no hace falta que entre: el panel ahora
  // cuelga de la RAÍZ (ver `rutasDeLaApp` al final), así que la pantalla partida sobrevive
  // al venir acá sin que esta ruta cambie en nada. Meterla dentro de `LayoutComponent` sería
  // la otra forma y es peor: le pondría encima una segunda barra superior con los controles
  // que ya tiene, y al costado el sidebar de un área — en la pantalla que existe para
  // ELEGIR área (y el layout cae a 'trademk' cuando la URL no resuelve a proyecto, así que
  // saldría con una de las opciones ya abierta al lado).
  {
    path: 'projects',
    canActivate: [authGuard],
    loadComponent: () => import('./modules/mi-trabajo/mi-trabajo.component').then(m => m.MiTrabajoComponent),
  },
  // GX.9 — captura de gasto por link, desde el celular y SIN cuenta. Va al tope del árbol,
  // fuera del LayoutComponent y sin ningún guard: quien la abre no tiene sesión (y no debe
  // necesitarla). Se autoriza con el token de la URL, que el backend revalida contra la fila
  // del link en cada uso. `authInterceptor` tiene exceptuada esta ruta de API.
  {
    path: 'captura/:token',
    loadComponent: () => import('./modules/finanzas/pages/captura-gasto-link.component').then(m => m.CapturaGastoLinkComponent),
  },
  // `[CC.20]` El CLIENTE sube su ficha de depósito desde su enlace personal (WhatsApp o el QR del estado de cuenta).
  // Mismo molde que `captura/:token`: al tope, fuera del layout y sin guard; la autoridad es el token, que el backend
  // revalida contra la versión vigente del enlace de esa cuenta en cada uso.
  {
    path: 'deposito/:token',
    loadComponent: () => import('./modules/finanzas/pages/deposito-cliente.component').then(m => m.DepositoClienteComponent),
  },
  // `[MCP.36]` El pedido desde el QR de su etiqueta (`/pedido/PD-2026-00039?k=…`), en el celular de QUIEN SEA: almacén,
  // caja, vendedor, chofer o el cliente (David, 2026-11-25, aprobado por Edgar). Mismo molde que `deposito/:token`: al
  // tope, fuera del layout y sin guard; la autoridad es la firma `k`, que el backend revalida y que vence.
  {
    path: 'pedido/:folio',
    loadComponent: () => import('./modules/almacen/pages/pedido-publico.component').then(m => m.PedidoPublicoComponent),
  },
  // `[PDV.VAL]` R1d El cliente pide la factura desde el QR de su ticket de la caja, en su celular y sin cuenta. Mismo molde
  // que `deposito/:token`: al tope, fuera del layout y sin guard; la autoridad es el código del papel (128 bits al azar),
  // que el servidor busca por su huella en cada uso. `factura` está en `RUTAS_PUBLICAS`.
  {
    path: 'factura/t/:token',
    loadComponent: () => import('./modules/tienda/factura-qr/factura-qr.component').then(m => m.FacturaQrComponent),
  },
  // ⭐⭐ `[CG.84]` **FIRMAR SIN INICIAR SESIÓN.** Edgar, 2026-10-13: *"el no password para
  // firmar"*.
  //
  // La misma pantalla vivía SÓLO en `/finanzas/caja-general/firma`, que cuelga de un padre con
  // `authGuard` y `LayoutComponent`. O sea que el teléfono tenía que (1) tener sesión, que dura
  // 12 h y se vence, y (2) cargarse el shell entero —sidebar y navegación de toda la Suite— en
  // un teléfono que se le pasa a quien viene a firmar un recibo. Las dos cosas estaban mal.
  //
  // Mismo molde que `captura/:token` de arriba: al tope del árbol, fuera del layout y sin guard.
  // ⛔ Y "sin guard" NO es "sin autorización": el QR trae un **token** firmado por el servidor con
  // el id de UN pedido de firma, y la autoridad es la fila de ese pedido (estado y vencimiento),
  // releída en cada uso (`[CG.201]`, `caja-firma.service.ts`). La puerta no se quitó: se cambió por
  // una llave que la caja entrega en el momento, en vez de pedir que la persona sea empleada de finanzas.
  //
  // ⚠️ `[CG.207]` La ruta vieja (`/finanzas/caja-general/firma`, con sesión y código tecleado) ya
  // NO es respaldo: redirige acá. Se firma sólo por QR.
  {
    path: 'firmar',
    loadComponent: () => import('./modules/finanzas/pages/caja-general/finanzas-caja-firma.component').then(m => m.FinanzasCajaFirmaComponent),
  },
  // `[RH.2.4]` La bolsa de trabajo: PÚBLICA, desde el celular de quien se postula. Mismo régimen que la captura de
  // arriba: al tope del árbol, fuera del LayoutComponent y sin guard. La API (`/hr/talent/public`) está exceptuada
  // en `authInterceptor` y se protege sola (rate limit, campo trampa, reglas de postulación).
  {
    path: 'empleo',
    loadComponent: () => import('./modules/rh/empleo/empleo.component').then(m => m.EmpleoComponent),
  },
  // `[RH.2.4]` La liga personal que RH le manda a un candidato (hoy: subir su CV). Se autoriza con el token de la URL.
  {
    path: 'empleo/liga/:token',
    loadComponent: () => import('./modules/rh/empleo/empleo-liga.component').then(m => m.EmpleoLigaComponent),
  },
  // `[RH.15.11]` La persona firma SU semana desde su celular, con el QR que le entregó su jefe. PÚBLICA: la autoriza el
  // token de la URL (la API, `/hr/attendance/firma/:token`). Mismo régimen que `empleo/liga`.
  {
    path: 'mi-semana/:token',
    loadComponent: () => import('./modules/rh/firma/mi-semana.component').then(m => m.MiSemanaComponent),
  },
  // `[CAH.1.6]` El socio ve su estado de cuenta de la caja de ahorro en su teléfono, con la liga que le dio Servicios
  // al Personal. PÚBLICA: la autoriza el token de la URL (la API, `/caja-de-ahorro/estado-de-cuenta/:token`). Sólo lectura.
  {
    path: 'mi-caja-de-ahorro/:token',
    loadComponent: () => import('./modules/rh/firma/mi-caja-de-ahorro.component').then(m => m.MiCajaDeAhorroComponent),
  },
  // Diagnostico de un cuelgue en un clic. Sin permiso propio a proposito: cuando algo se
  // traba hay que poder pedirselo a quien lo esta sufriendo, sea quien sea.
  {
    path: 'diagnostico',
    canActivate: [authGuard],
    loadComponent: () => import('./core/errors/diagnostico.component').then(m => m.DiagnosticoComponent),
  },
  // ── Proyecto Trade Marketing / Exhibidores ──────────────────────────
  // Captura PdV, scoring, reportes, seguimiento, planograma, catálogos.
  {
    path: 'dashboard',
    canActivate: [authGuard, colaboradorGuard],
    component: LayoutComponent,
    children: [
      { path: '', loadComponent: () => import('./modules/dashboard/home/home.component').then(m => m.HomeComponent) },
      { path: 'ventas-detalle', loadComponent: () => import('./modules/dashboard/ventas-detalle/ventas-detalle.component').then(m => m.VentasDetalleComponent), canActivate: [permissionGuard(Permission.STORE_ANALYTICS_VER)] },
      { path: 'dashboard', loadComponent: () => import('./modules/dashboard/reports/graphics/dashboard.component').then(m => m.DashboardComponent) },
      { path: 'captures', loadComponent: () => import('./modules/dashboard/captures/captures.component').then(m => m.CapturesComponent) },
      { path: 'reports', loadComponent: () => import('./modules/dashboard/reports/reports.component').then(m => m.ReportsComponent) },
      { path: 'seguimiento', loadComponent: () => import('./modules/dashboard/seguimiento/seguimiento.component').then(m => m.SeguimientoComponent), canActivate: [permissionGuard(Permission.VER_SEGUIMIENTO)] },
      { path: 'routes', loadComponent: () => import('./modules/dashboard/routes-analysis/routes-analysis.component').then(m => m.RoutesAnalysisComponent), canActivate: [permissionGuard(Permission.RUTAS_VER)] },
      { path: 'live-map', loadComponent: () => import('./modules/dashboard/live-map/live-map.component').then(m => m.LiveMapComponent), canActivate: [permissionGuard(Permission.RUTAS_VER)] },
      // LTV — Flota de RUTA (camionetas R-NN + vendedor). Dominio Venta al detalle, separado de Logística.
      { path: 'route-tracking', data: { fleet: 'route' }, loadComponent: () => import('../app/modules/logistica/pages/logistica-rastreo.component').then(m => m.LogisticaRastreoComponent), canActivate: [permissionGuard(Permission.RUTAS_VER)] },
      { path: 'route-activity', data: { fleet: 'route' }, loadComponent: () => import('../app/modules/logistica/pages/logistica-actividad.component').then(m => m.LogisticaActividadComponent), canActivate: [permissionGuard(Permission.RUTAS_VER)] },
      { path: 'route-compliance', loadComponent: () => import('../app/modules/logistica/pages/logistica-auditoria-ruta.component').then(m => m.LogisticaAuditoriaRutaComponent), canActivate: [permissionGuard(Permission.RUTAS_VER)] },
      // Hub "Auditoría de ruta" (camionetas de ruta): Cumplimiento + Rastreo + Actividad en tabs ruteadas.
      {
        path: 'route-audit',
        loadComponent: () => import('./shared/components/tab-shell/tab-shell.component').then(m => m.TabShellComponent),
        canActivate: [permissionGuard(Permission.RUTAS_VER)],
        data: { tabs: [
          { label: 'Cumplimiento', path: 'cumplimiento', icon: 'pi-check-circle' },
          { label: 'Rastreo en vivo', path: 'rastreo', icon: 'pi-map-marker' },
          { label: 'Actividad', path: 'actividad', icon: 'pi-chart-bar' },
        ] },
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'cumplimiento' },
          { path: 'cumplimiento', loadComponent: () => import('../app/modules/logistica/pages/logistica-auditoria-ruta.component').then(m => m.LogisticaAuditoriaRutaComponent) },
          { path: 'rastreo', data: { fleet: 'route' }, loadComponent: () => import('../app/modules/logistica/pages/logistica-rastreo.component').then(m => m.LogisticaRastreoComponent) },
          { path: 'actividad', data: { fleet: 'route' }, loadComponent: () => import('../app/modules/logistica/pages/logistica-actividad.component').then(m => m.LogisticaActividadComponent) },
        ],
      },
      { path: 'field-map', loadComponent: () => import('./modules/dashboard/field-map/field-map.component').then(m => m.FieldMapComponent), canActivate: [permissionGuard(Permission.RUTAS_VER)] },
      { path: 'vendor-history', loadComponent: () => import('./modules/dashboard/vendor-history/vendor-history.component').then(m => m.VendorHistoryComponent), canActivate: [permissionGuard(Permission.RUTAS_VER)] },
      { path: 'commercial-map', loadComponent: () => import('./modules/dashboard/commercial-map/commercial-map.component').then(m => m.CommercialMapComponent), canActivate: [permissionGuard(Permission.COMMERCIAL_MAP_VER)] },
      { path: 'supervisor-ai', loadComponent: () => import('./modules/dashboard/supervisor-ai/supervisor-ai.component').then(m => m.SupervisorAiComponent), canActivate: [permissionGuard(Permission.SUPERVISOR_AI_VER)] },
      { path: 'supervisor-ai/chat', loadComponent: () => import('./modules/dashboard/supervisor-ai/supervisor-ai-chat.component').then(m => m.SupervisorAiChatComponent), canActivate: [permissionGuard(Permission.SUPERVISOR_AI_VER)] },
      { path: 'supervisor-ai/route-optimization', loadComponent: () => import('./modules/dashboard/supervisor-ai/route-optimization.component').then(m => m.RouteOptimizationComponent), canActivate: [permissionGuard(Permission.SUPERVISOR_AI_VER)] },
      { path: 'supervisor-ai/route-balance', loadComponent: () => import('./modules/dashboard/supervisor-ai/route-balance.component').then(m => m.RouteBalanceComponent), canActivate: [permissionGuard(Permission.SUPERVISOR_AI_VER)] },
      { path: 'stores', loadComponent: () => import('./modules/dashboard/stores/stores.component').then(m => m.StoresComponent), canActivate: [permissionGuard(Permission.TIENDAS_VER)] },
      { path: 'visits', loadComponent: () => import('./modules/dashboard/visits/visits.component').then(m => m.VisitsComponent) },
      { path: 'exhibitions', loadComponent: () => import('./modules/dashboard/exhibitions/exhibitions.component').then(m => m.ExhibitionsComponent) },
      {
        // Catálogos de captura (conceptos, ubicaciones, niveles, zonas) — siguen en Trade Marketing.
        path: 'admin/catalogs/:type',
        loadComponent: () => import('./modules/dashboard/admin-catalogs/admin-catalogs.component').then(m => m.AdminCatalogsComponent),
        canActivate: [permissionGuard(Permission.CATALOGO_GESTIONAR)]
      },
      {
        path: 'admin/scoring',
        loadComponent: () => import('./modules/dashboard/admin-scoring/admin-scoring.component').then(m => m.AdminScoringComponent),
        canActivate: [permissionGuard(Permission.SCORING_CONFIG_VER)]
      },
      {
        path: 'admin/planograma',
        loadComponent: () => import('./modules/dashboard/admin-planograma/admin-planograma.component').then(m => m.AdminPlanogramaComponent),
        canActivate: [permissionGuard(Permission.PLANOGRAMAS_GESTIONAR)]
      },
      {
        path: 'daily-assignments',
        loadComponent: () => import('./modules/dashboard/daily-assignments/daily-assignments.component').then(m => m.DailyAssignmentsComponent),
        canActivate: [permissionGuard(Permission.TRADE_ROUTE_PLAN_VER)]
      },
    ]
  },
  // ── Proyecto Comercial / Venta ──────────────────────────────────────
  // B2B, pedidos, clientes, almacenes, pricing, inventario, analytics commercial.
  // Reusa LayoutComponent (mismo shell) — el nav se ajusta vía URL prefix.
  {
    path: 'comercial',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      // Landing dinámico: comercialHomeGuard devuelve un UrlTree a la primera
      // superficie accesible del rol (command-center, orders, …, sell-out). El
      // loadComponent nunca corre porque el guard siempre redirige.
      {
        path: '',
        pathMatch: 'full',
        canActivate: [comercialHomeGuard],
        loadComponent: () => import('./modules/dashboard/command-center/command-center.component').then(m => m.CommandCenterComponent),
      },
      {
        path: 'command-center',
        loadComponent: () => import('./modules/dashboard/command-center/command-center.component').then(m => m.CommandCenterComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ANALYTICS_VER)]
      },
      {
        path: 'customers',
        loadComponent: () => import('./modules/comercial/pages/comercial-customers.component').then(m => m.ComercialCustomersComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_CUSTOMERS_VER)]
      },
      {
        // V.0 — cartera de ventas: supervisor asigna rutas a vendedores + orden de visita.
        path: 'cartera',
        loadComponent: () => import('./modules/comercial/pages/comercial-cartera.component').then(m => m.ComercialCarteraComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_CARTERA_VER)]
      },
      {
        // [MCP.3.7] Visitas del día: el supervisor ve qué clientes abrió cada vendedor de su equipo y
        // dónde faltó. Mismo permiso que Cartera (es su lente); el equipo lo acota el servidor.
        // Ahora es la pestaña de Cartera de ventas (abre ahí por default); la URL se conserva.
        path: 'cartera/visitas',
        redirectTo: 'cartera',
        pathMatch: 'full'
      },
      {
        path: 'orders',
        loadComponent: () => import('./modules/comercial/pages/comercial-orders.component').then(m => m.ComercialOrdersComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ORDERS_VER)],
        data: { mode: 'pending' }
      },
      {
        path: 'orders/history',
        loadComponent: () => import('./modules/comercial/pages/comercial-orders.component').then(m => m.ComercialOrdersComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ORDERS_VER)],
        data: { mode: 'history' }
      },
      {
        path: 'orders/:id',
        loadComponent: () => import('./modules/comercial/pages/comercial-order-detail.component').then(m => m.ComercialOrderDetailComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ORDERS_VER)]
      },
      // Inventario/almacén vive ahora en el proyecto Almacén (/almacen/*).
      // Redirects prefix: /comercial/inventory/** → /almacen/inventory/** (deep-links viejos siguen).
      { path: 'inventory', redirectTo: '/almacen/inventory' },
      { path: 'warehouses', redirectTo: '/almacen/warehouses' },
      { path: 'dead-stock', redirectTo: '/almacen/dead-stock' },
      { path: 'inventory-health', redirectTo: '/almacen/inventory-health' },
      {
        path: 'customers-360',
        loadComponent: () => import('./modules/comercial/pages/comercial-customers-360.component').then(m => m.ComercialCustomers360Component),
        canActivate: [permissionGuard(Permission.COMMERCIAL_CUSTOMERS360_VER)]
      },
      {
        /**
         * `[ALC]` **Alta de clientes**: desde la constancia del SAT o a mano → la ficha en el orden de
         * Kepler → crédito (Crédito y Cobranza) → liga con la clave de Kepler. Capturar = `_ALTA_CLIENTES`;
         * decidir crédito = `_ALTA_CLIENTES_CREDITO` (también ve la bandeja); sólo consultar =
         * `_ALTA_CLIENTES_VER` `[ALC.0.6]`. Lo exige el servidor.
         */
        path: 'alta-clientes',
        loadComponent: () => import('./modules/comercial/pages/comercial-alta-clientes.component').then(m => m.ComercialAltaClientesComponent),
        canActivate: [anyPermissionGuard(Permission.COMMERCIAL_ALTA_CLIENTES, Permission.COMMERCIAL_ALTA_CLIENTES_CREDITO, Permission.COMMERCIAL_ALTA_CLIENTES_VER)]
      },
      {
        /**
         * `[ALC.7.3]` **Fichas que no coinciden**: qué dice cada sucursal de un mismo cliente.
         * Sólo lee; el dictamen —cuál de dos nombres o dos RFC es el bueno— es de Crédito y
         * Cobranza, por eso pide la misma llave con la que se escribe en Kepler.
         */
        path: 'fichas-que-no-coinciden',
        loadComponent: () => import('./modules/comercial/pages/comercial-fichas-que-no-coinciden.component').then(m => m.ComercialFichasQueNoCoincidenComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER)]
      },
      {
        // `[ALC.10.4.1]` Cuánto falta para la meta del catálogo de clientes. Sólo lee; misma llave que la de arriba.
        path: 'avance-clientes',
        loadComponent: () => import('./modules/comercial/pages/comercial-avance-clientes.component').then(m => m.ComercialAvanceClientesComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER)]
      },
      // `[MKT.0]` Promos del ERP se mudó al proyecto MKT. Enlaces y marcadores viejos redirigen.
      { path: 'erp-promos', redirectTo: '/mkt/erp-promos', pathMatch: 'full' },
      {
        path: 'sell-out',
        loadComponent: () => import('./modules/comercial/pages/comercial-sell-out.component').then(m => m.ComercialSellOutComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_SELLOUT_VER)]
      },
      {
        // BI.0 — sub-modulo Analisis (Sell-Out BI). Reusa el SellOutReport; permiso propio.
        path: 'analisis',
        loadComponent: () => import('./modules/comercial/pages/comercial-analisis.component').then(m => m.ComercialAnalisisComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_SELLOUT_ANALYSIS_VER)]
      },
      {
        path: 'salidas',
        loadComponent: () => import('./modules/comercial/pages/comercial-salidas.component').then(m => m.ComercialSalidasComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_SALIDAS_VER)]
      },
      {
        // Fase VG — Ventas Generales: tablero de venta global por (métrica × dimensión × rango).
        path: 'ventas-generales',
        loadComponent: () => import('./modules/comercial/pages/ventas-generales.component').then(m => m.VentasGeneralesComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ANALYTICS_VER)]
      },
      {
        path: 'wincaja',
        loadComponent: () => import('./modules/comercial/pages/comercial-wincaja.component').then(m => m.ComercialWincajaComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ANALYTICS_VER)]
      },
      {
        path: 'ventas-por-ruta',
        loadComponent: () => import('./modules/comercial/pages/comercial-ventas-por-ruta.component').then(m => m.ComercialVentasPorRutaComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ROUTE_SALES_VER)]
      },
      {
        // RD.13 — el inventario de los camiones. Mismo permiso que Ventas por ruta: es la misma
        // operacion mirada del otro lado (lo que se le cargo contra lo que vendio), no nomina.
        path: 'inventario-ruta',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventario-ruta.component').then(m => m.ComercialInventarioRutaComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ROUTE_SALES_VER)]
      },
      {
        // RD.6 — comisiones quincenales de Ruta Directa. Permiso PROPIO: es nomina, no el
        // reporte de ventas por ruta.
        path: 'comisiones',
        loadComponent: () => import('./modules/comercial/pages/comercial-comisiones.component').then(m => m.ComercialComisionesComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_COMMISSIONS_VER)]
      },
      {
        // [RD.59] El bono por objetivo mensual: configurable, y dos de sus tres criterios
        // se miden en vez de marcarse.
        //
        // ⭐ [RD.C3.1] Vuelve a ser su propia pantalla (D2, Edgar, 2026-12-19): la pantalla única
        // de [AUD-A6] se partió por acto. Las cinco comparten la tira `COMISIONES_TABS` y el
        // mismo permiso, así que nadie necesita volver a entrar.
        path: 'comisiones/objetivo',
        loadComponent: () => import('./modules/comercial/pages/comercial-comisiones-objetivo.component').then(m => m.ComercialComisionesObjetivoComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_COMMISSIONS_VER)]
      },
      {
        // [RD.C3.11] Las solicitudes de gasto de la catorcena: lo que la Suite armaría junto a lo
        // tecleado. Ensayo de sólo lectura, con la llave de ver comisiones.
        path: 'comisiones/solicitudes',
        loadComponent: () => import('./modules/comercial/pages/comisiones-solicitudes.component').then(m => m.ComisionesSolicitudesComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_COMMISSIONS_VER)]
      },
      {
        // [RD.C3.1] Quién cobra: el padrón editable y la nómina de banco de los supervisores.
        // Ver con VER, como cuando era una vista; editar pide GESTIONAR dentro de la pantalla.
        path: 'comisiones/quien-cobra',
        loadComponent: () => import('./modules/comercial/pages/comisiones-quien-cobra.component').then(m => m.ComisionesQuienCobraComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_COMMISSIONS_VER)]
      },
      {
        path: 'comisiones/bonos',
        loadComponent: () => import('./modules/comercial/pages/comisiones-bonos.component').then(m => m.ComisionesBonosComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_COMMISSIONS_VER)]
      },
      {
        path: 'comisiones/tabulador',
        loadComponent: () => import('./modules/comercial/pages/comisiones-tabulador.component').then(m => m.ComisionesTabuladorComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_COMMISSIONS_VER)],
        canDeactivate: [unsavedChangesGuard]
      },
      {
        // TK.2 — Tickets de venta: buscar CUALQUIER folio (mostrador U/D/10, telemarketing y
        // crédito U/D/8-12, y pedidos propios PD-) y reimprimirlo en ticket térmico o carta.
        // Permiso PROPIO: alcanza más canales que COMMERCIAL_SALES_DOCS_VER, que es sólo TM.
        path: 'tickets',
        loadComponent: () => import('./modules/comercial/pages/comercial-tickets.component').then(m => m.ComercialTicketsComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_TICKETS_VER)]
      },
      {
        // TK.8 — Reporte por cliente: SU PROPIA sección, no una pestaña de la de arriba. La
        // pantalla de buscar folio responde "dame ESTE documento"; ésta responde "dame TODO lo
        // de este cliente", con filtros que a la otra le estorbarían. Mismo permiso: es la
        // misma superficie de lectura sobre los mismos documentos.
        path: 'tickets/reporte',
        loadComponent: () => import('./modules/comercial/pages/comercial-reporte-cliente.component').then(m => m.ComercialReporteClienteComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_TICKETS_VER)]
      },
      // `[AX.16]` Facturación TM y Expedientes se mudaron a `/telemarketing/documentos` (son
      // la salida del canal, no un reporte de Comercial). Los enlaces y favoritos viejos no se
      // dejan rotos: el `redirectTo` estático conserva los query params (`?doc=` de Cartera).
      { path: 'documentos', redirectTo: '/telemarketing/documentos', pathMatch: 'full' },
      { path: 'documentos/expedientes', redirectTo: '/telemarketing/documentos/expedientes' },
      { path: 'documentos/reportes', redirectTo: '/telemarketing/documentos/expedientes' },
      // Egresos vive ahora en el proyecto Finanzas (deep-links viejos siguen funcionando).
      { path: 'egresos', redirectTo: '/finanzas/egresos' },
      { path: 'egresos/detalle', redirectTo: '/finanzas/egresos/detalle' },
      {
        path: 'thot-chat',
        loadComponent: () => import('./modules/comercial/pages/comercial-thot-chat.component').then(m => m.ComercialThotChatComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_THOT_VER)]
      },
      {
        path: 'thot-curation',
        loadComponent: () => import('./modules/comercial/pages/comercial-thot-curation.component').then(m => m.ComercialThotCurationComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_THOT_GESTIONAR)]
      },
      {
        path: 'razonamiento',
        loadComponent: () => import('./modules/comercial/pages/comercial-razonamiento.component').then(m => m.ComercialRazonamientoComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_THOT_VER)]
      },
      {
        // `[RD.57]` — ¿la ruta GANA dinero? Utilidad bruta + kilómetros del GPS + gasto del
        // departamento. Ruta propia y no `rentabilidad`, que ya es de la Fase MR (margen por
        // producto). Permiso PROPIO: publica nómina y comisiones del área, así que no puede
        // colgar de COMMERCIAL_ROUTE_SALES_VER, que lo tienen los supervisores de ruta.
        path: 'ruta-directa/rentabilidad',
        loadComponent: () => import('./modules/comercial/pages/comercial-ruta-directa-rentabilidad.component').then(m => m.ComercialRutaDirectaRentabilidadComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ROUTE_PROFIT_VER)]
      },
      {
        // [RD.60] El gasto RENGLON por renglon -- la pestana Por plaza lo muestra agregado.
        path: 'ruta-directa/gastos',
        loadComponent: () => import('./modules/comercial/pages/comercial-ruta-directa-gastos.component').then(m => m.ComercialRutaDirectaGastosComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ROUTE_PROFIT_VER)]
      },
      {
        // [RD.CAJA.8] El día de cada ruta: carga, venta, regreso, corte y quién recibió.
        path: 'ruta-directa/cierres',
        loadComponent: () => import('./modules/comercial/pages/comercial-ruta-directa-cierres.component').then(m => m.ComercialRutaDirectaCierresComponent),
        canActivate: [permissionGuard(Permission.RECONCILIATION_VER)]
      },
      {
        // [RD.60] La ficha de cada camioneta, con lo que falta capturar DECLARADO.
        path: 'ruta-directa/flota',
        loadComponent: () => import('./modules/comercial/pages/comercial-ruta-directa-flota.component').then(m => m.ComercialRutaDirectaFlotaComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ROUTE_PROFIT_VER)]
      },
      {
        // [FCT.3.1] Viajes de Telemarketing: venta de Kepler + costo capturado en Logistica (la hoja
        // RENTABILIDAD TLMKT). Mismo permiso que la rentabilidad RD: medido en prod, lo tienen los
        // mismos 4 puestos que Comisiones. Ruta propia y no bajo /telemarketing: esa puerta
        // (televentaGuard) dejaria fuera a finanzas y contabilidad.
        path: 'viajes-tm',
        loadComponent: () => import('./modules/comercial/pages/comercial-viajes-tlmk.component').then(m => m.ComercialViajesTlmkComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ROUTE_PROFIT_VER)]
      },
      {
        // Fase MR — Motor de Rentabilidad: cascada de margen sobre venta real.
        path: 'rentabilidad',
        loadComponent: () => import('./modules/comercial/pages/comercial-rentabilidad.component').then(m => m.ComercialRentabilidadComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PROFITABILITY_VER)]
      },
      {
        path: 'pricing',
        loadComponent: () => import('./modules/comercial/pages/comercial-pricing.component').then(m => m.ComercialPricingComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PRICING_VER)]
      },
      {
        // `[PR.V2]` **Control de margen** — la puerta única del sidebar. No tiene pantalla
        // propia: `preciosHomeGuard` manda a la primera pestaña que esa persona SÍ puede abrir.
        //
        // ⛔ Un `redirectTo` fijo NO sirve. Medido en prod: 5 roles ven las dos pestañas, pero
        //    `compras`/`finanzas` ven **sólo el motor** y `telemarketing` **sólo los
        //    experimentos** — mandarlo a `motor` lo rebota contra su propio guard, que es
        //    exactamente `[AUTHZ.6]`, lo que `landing-guards.spec` existe para impedir.
        path: 'precios',
        pathMatch: 'full',
        canActivate: [preciosHomeGuard],
        // El loadComponent nunca corre: el guard siempre devuelve un UrlTree. Mismo patrón que
        // el landing de `/comercial`.
        loadComponent: () => import('./modules/comercial/pages/comercial-motor-margen.component').then(m => m.ComercialMotorMargenComponent),
      },
      {
        // [PR.V1] El motor de margen: el triage de precio por SKU y plaza, con lo que el motor
        // NO puede ver declarado al lado. Un solo permiso y de lectura — no hay GESTIONAR
        // porque Kepler es read-only (ADR-040) y el precio lo captura una persona allá.
        //
        // ⚠️ Ruta PLANA con el prefijo adentro (`precios/motor`), no una hija anidada. El parser
        //    de `landing-guards.spec` sólo lee hijas a 8 espacios y con un padre anidado
        //    reconstruye mal la URL: todo candidato de esta pantalla saldría como «la ruta no
        //    existe». Es la misma convención que Almacén, que tampoco indenta las hijas del shell.
        path: 'precios/motor',
        loadComponent: () => import('./modules/comercial/pages/comercial-motor-margen.component').then(m => m.ComercialMotorMargenComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_MARGIN_ENGINE_VER)]
      },
      {
        // `[PR.M3]`+`[PR.M6]` La competencia: cuánto vende por marca y a qué precio, desde la
        // medición mensual de ISCAM.
        //
        // ⛔ Mismo permiso que el motor y SIN uno propio: es la misma lectura del mismo módulo,
        //    no un dominio aparte. Un permiso nuevo habría que repartirlo, y repartir uno para
        //    una pestaña de la pantalla que ya se puede abrir es pedir una llave para una
        //    puerta interior de un cuarto en el que ya estás.
        path: 'precios/competencia',
        loadComponent: () => import('./modules/comercial/pages/comercial-competencia.component').then(m => m.ComercialCompetenciaComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_MARGIN_ENGINE_VER)]
      },
      {
        // [PR.D2] El experimento de aterrizaje psicológico del precio: la lista para capturar
        // en Kepler (que es read-only por decisión, ADR-040) y el veredicto de no-inferioridad.
        //
        // ⭐ anyPermissionGuard, no permissionGuard: `landing-guards.spec` lo atrapó. Un rol con
        // sólo GESTIONAR y sin VER rebotaría en el índice del proyecto. La migración de reparto
        // garantiza que GESTIONAR ⊆ VER, pero el guard NO debe depender de que los datos se
        // mantengan así — la puerta se defiende sola.
        path: 'precios/experimentos',
        loadComponent: () => import('./modules/comercial/pages/comercial-experimentos-precio.component').then(m => m.ComercialExperimentosPrecioComponent),
        canActivate: [anyPermissionGuard(
          Permission.COMMERCIAL_PRICE_EXPERIMENT_VER,
          Permission.COMMERCIAL_PRICE_EXPERIMENT_GESTIONAR,
        )]
      },
      // `[PR.V2]` Las dos URLs viejas siguen valiendo: hay marcadores del equipo y enlaces en los
      // docs de fase apuntando ahí. Mismo criterio que `[CAT.1]` cuando el catálogo se mudó.
      { path: 'motor-margen', redirectTo: 'precios/motor', pathMatch: 'full' },
      { path: 'experimentos-precio', redirectTo: 'precios/experimentos', pathMatch: 'full' },
      {
        // [CAT.1] El catálogo se mudó a Compras (/compras/catalogo). Se deja el redirect porque hay
        // enlaces internos y marcadores del equipo apuntando a esta ruta.
        path: 'products',
        redirectTo: '/compras/catalogo',
        pathMatch: 'full'
      },
      // `[MKT.0]` Promociones se mudó al proyecto MKT. Enlaces y marcadores viejos redirigen.
      { path: 'promotions', redirectTo: '/mkt/promotions', pathMatch: 'full' },
      {
        // Thot T.2 — empuje dirigido (marca foco): el negocio decide qué empujar.
        path: 'empuje',
        loadComponent: () => import('./modules/comercial/pages/comercial-thot-directives.component').then(m => m.ComercialThotDirectivesComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PROMOTIONS_GESTIONAR)]
      },
      {
        // Sprint M.3: ventas históricas del ERP Mega_Dulces vía FDW (read-only).
        path: 'historical',
        loadComponent: () => import('./modules/dashboard/historical-analytics/historical-analytics.component').then(m => m.HistoricalAnalyticsComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_HISTORICAL_VER)]
      },
      {
        // [MV.3] Monitoreo vecinal: lo que hace cada vendedor, surtidor y cajera de la preventa.
        path: 'monitoreo-vecinal',
        loadComponent: () => import('./modules/comercial/pages/comercial-monitoreo-vecinal.component').then(m => m.ComercialMonitoreoVecinalComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_MONITOREO_VECINAL_VER)]
      },
      {
        // Cierre de ruta: control de tickets venta/carga/combustible de vendedores.
        path: 'route-tickets',
        loadComponent: () => import('./modules/comercial/pages/comercial-route-tickets.component').then(m => m.ComercialRouteTicketsComponent),
        canActivate: [permissionGuard(Permission.ROUTE_CONTROL_VER)]
      },
      {
        // Ventas de vendedor: parte comercial del ticket OCR de la captura.
        path: 'vendor-sales',
        loadComponent: () => import('./modules/comercial/pages/comercial-vendor-sales.component').then(m => m.ComercialVendorSalesComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_VENDOR_SALES_VER)]
      },
    ]
  },
  // ── Proyecto Logística (Fase J) ─────────────────────────────────────
  // Embarques, flotilla, costos, liquidaciones. Reusa LayoutComponent.
  // ── Proyecto Finanzas ───────────────────────────────────────────────
  // Egresos contables (pólizas 5xx/6xx), documentos y CxP. Separado de Ventas:
  // un rol contable no arrastra permisos comerciales. Reusa LayoutComponent.
  {
    path: 'finanzas',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      // `[SN.4]` Landing dinámico (antes `redirectTo: 'egresos'` fijo): la primera superficie
      // accesible del rol. El loadComponent nunca corre porque el guard siempre redirige.
      {
        path: '',
        pathMatch: 'full',
        canActivate: [finanzasHomeGuard],
        loadComponent: () => import('./modules/comercial/pages/comercial-egresos.component').then(m => m.ComercialEgresosComponent),
      },
      // Compat: Presupuesto se movió a su módulo propio /presupuesto (Fase PU). El viejo enlace redirige.
      { path: 'presupuesto', redirectTo: '/presupuesto', pathMatch: 'full' },
      {
        path: 'egresos',
        loadComponent: () => import('./modules/comercial/pages/comercial-egresos.component').then(m => m.ComercialEgresosComponent),
        canActivate: [permissionGuard(Permission.FINANCE_EXPENSES_VER)]
      },
      {
        // [IG.2] El otro lado del libro. Permiso PROPIO: hay roles que ven la venta y no el gasto.
        path: 'ingresos',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-ingresos.component').then(m => m.FinanzasIngresosComponent),
        canActivate: [permissionGuard(Permission.FINANCE_INCOME_VER)]
      },
      {
        // [CSU.2] Corte de caja POS (cliente CONTADO) → cobro aplicado → arqueo del turno.
        path: 'cortes-sucursales',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-cortes-sucursales.component').then(m => m.FinanzasCortesSucursalesComponent),
        canActivate: [permissionGuard(Permission.FINANCE_CORTES_VER)]
      },
      {
        // [CSU.32] Facturas de contado por tipo y el rastro de una factura hasta el banco. Mismo permiso que Cortes.
        path: 'cortes-sucursales/facturas',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-facturas-contado.component').then(m => m.FinanzasFacturasContadoComponent),
        canActivate: [permissionGuard(Permission.FINANCE_CORTES_VER)]
      },
      {
        // [CSU.42] Anexo TF: los tickets de contado que ninguna factura cubrió y su conversión a UD1201. Ver = el permiso
        // de Cortes; confirmar un día pide FINANCE_CORTES_CONVERTIR (lo revisa la API y la pantalla esconde el botón).
        path: 'cortes-sucursales/tickets-sin-factura',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-tickets-sin-factura.component').then(m => m.FinanzasTicketsSinFacturaComponent),
        canActivate: [permissionGuard(Permission.FINANCE_CORTES_VER)]
      },
      {
        // [CSU.GL.1] Anexo TF §8i: la factura global de contado por sucursal y día. Se entra con el permiso de Cortes; timbrarla pide FINANCE_CORTES_TIMBRAR_GLOBAL (CSU.GL.4).
        path: 'cortes-sucursales/factura-global',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-factura-global.component').then(m => m.FinanzasFacturaGlobalComponent),
        canActivate: [permissionGuard(Permission.FINANCE_CORTES_VER)]
      },
      {
        // [NCC.R1] Lo que la global de contado volvió a facturar por piezas devueltas, para las notas de compensación de Contabilidad. Sólo lee; permiso de Cortes.
        path: 'cortes-sucursales/devoluciones-en-global',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-devoluciones-en-global.component').then(m => m.FinanzasDevolucionesEnGlobalComponent),
        canActivate: [permissionGuard(Permission.FINANCE_CORTES_VER)]
      },
      {
        path: 'egresos/detalle',
        loadComponent: () => import('./modules/comercial/pages/comercial-egreso-detalle.component').then(m => m.ComercialEgresoDetalleComponent),
        canActivate: [permissionGuard(Permission.FINANCE_EXPENSES_VER)]
      },
      {
        path: 'bancos',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-bancos.component').then(m => m.FinanzasBancosComponent),
        canActivate: [permissionGuard(Permission.FINANCE_BANK_VER)]
      },
      {
        // `[CSU.51]` Tres públicos, una lista cada uno (D10): por eso `anyPermissionGuard`. ⛔ Sin `FINANCE_BANK_VER`: aquí nadie ve saldos.
        path: 'depositos-por-identificar',
        loadComponent: () => import('./modules/finanzas/pages/depositos/finanzas-depositos-por-identificar.component').then(m => m.FinanzasDepositosPorIdentificarComponent),
        canActivate: [anyPermissionGuard(Permission.FINANCE_BANK_IDENTIFICAR_TIENDAS, Permission.FINANCE_BANK_IDENTIFICAR_CLIENTES, Permission.FINANCE_BANK_IDENTIFICAR_RESTO)],
        canDeactivate: [unsavedChangesGuard]
      },
      {
        // `[CAU.8.3]` Crédito › Depósitos: qué cobro de crédito ya está en el banco. Sólo lee; su propia llave (D23).
        path: 'credito/depositos',
        loadComponent: () => import('./modules/finanzas/pages/credito/finanzas-credito-depositos.component').then(m => m.FinanzasCreditoDepositosComponent),
        canActivate: [permissionGuard(Permission.FINANCE_CREDITO_DEPOSITOS_VER)]
      },
      {
        // `[CAU.8.6]` Crédito › Cobros de clientes: la misma pieza que la vista de Bancos, en el menú de Crédito (versión 5).
        // ⛔ La llave es la que piden sus datos (`FINANCE_BANK_VER`): quien la abría desde Bancos no se queda sin puerta.
        path: 'credito/cobros-clientes',
        loadComponent: () => import('./modules/finanzas/pages/credito/finanzas-credito-cobros-clientes.component').then(m => m.FinanzasCreditoCobrosClientesComponent),
        canActivate: [permissionGuard(Permission.FINANCE_BANK_VER)]
      },
      {
        path: 'depositos-identificados',
        loadComponent: () => import('./modules/finanzas/pages/depositos/finanzas-depositos-identificados.component').then(m => m.FinanzasDepositosIdentificadosComponent),
        canActivate: [anyPermissionGuard(Permission.FINANCE_BANK_IDENTIFICAR_TIENDAS, Permission.FINANCE_BANK_IDENTIFICAR_CLIENTES, Permission.FINANCE_BANK_IDENTIFICAR_RESTO)],
        canDeactivate: [unsavedChangesGuard]
      },
      // `[GZ.5c]` `gastos-tablero` se movió ABAJO, a los hijos del shell de Gastos: estaba
      // suelta acá, así que la pantalla salía sin la barra de pestañas y sin entrada en
      // ella — a la única manera de llegar era escribir la URL. La URL no cambia (el shell
      // tiene `path: ''`), así que los marcadores siguen valiendo.
      // Las tres rutas viejas quedan como redirect: hay enlaces internos, marcadores del
      // equipo y links compartidos apuntando ahí. `solicitudes` conserva sus query params
      // (periodo/etapa/mias/anejas viajan en la URL), y `capturas-sin-folio` aterriza con
      // su bandeja ya elegida — ahora es una bandeja más del tablero, no una pantalla aparte.
      //
      // ⛔ `[GZ.5c]` Los dos apuntaban a `/finanzas/gastos`, que desde `[GX.17]` es la
      // pantalla de CAPTURA y no entiende ninguno de esos parámetros: un marcador de
      // `solicitudes?etapa=…` aterrizaba en otra pantalla y los perdía en silencio. El
      // destino correcto es el tablero, que es lo que esas rutas eran.
      {
        path: 'solicitudes',
        redirectTo: ({ queryParams, fragment }) =>
          inject(Router).createUrlTree(['/finanzas/gastos-tablero'], { queryParams, fragment: fragment ?? undefined }),
      },
      { path: 'capturar-gasto', pathMatch: 'full', redirectTo: 'gastos' },
      {
        path: 'capturas-sin-folio',
        redirectTo: () =>
          inject(Router).createUrlTree(['/finanzas/gastos-tablero'], { queryParams: { etapa: 'sin_folio' } }),
      },
      {
        path: 'cobranza',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-cobranza.component').then(m => m.FinanzasCobranzaComponent),
        canActivate: [permissionGuard(Permission.FINANCE_COLLECTIONS_VER)]
      },
      {
        /**
         * `[CXC.26]` La misma cartera con el DÍA como eje. Va ANTES de `cartera` a secas: con el
         * matcher de Angular el orden no cambia nada porque los paths son distintos, pero dejarlo
         * pegado deja ver de un vistazo que son dos vistas del mismo dato.
         *
         * ⛔ **Mismo guard, no uno nuevo.** `carteraEntryGuard` exige `FINANCE_RECEIVABLES_VER` y
         * redirige a Cobranza a quien sólo tenga el permiso de ésa — exactamente lo que hace falta
         * acá. Un `permissionGuard` propio dejaría a ese usuario con un 403 seco en vez del rebote.
         *
         * NO se registra como nodo de `AUTHZ_TREE`: no es un módulo, es una lente de `cartera`
         * bajo su mismo permiso. Un nodo propio la haría aparecer como proyecto aparte en
         * «Mi trabajo» y como candidato duplicado del landing de Finanzas (ADR-061).
         */
        path: 'cartera/dia',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-cartera-dia.component').then(m => m.FinanzasCarteraDiaComponent),
        canActivate: [carteraEntryGuard]
      },
      {
        // `[GP.A.3.e]` Los clientes de credito sin limite capturado. Lente propia de Cartera, mismo guard:
        //   contesta otra pregunta que «Por autorizar» y juntarlas seria conflacion.
        path: 'cartera/limites',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-limites-sin-capturar.component').then(m => m.FinanzasLimitesSinCapturarComponent),
        canActivate: [carteraEntryGuard]
      },
      {
        // `[PGP.253]` La cola del gasto que Kepler ya aplicó y nadie pagó. Entre «Mis gastos» —que cierra
        // el vale cuando Kepler aplica el gasto— y la reposición de Caja General —que empieza cuando existe
        // el pago `X-D-26`— no había pantalla: 380 gastos vivos sin pago, medidos el 2026-12-04.
        // El permiso es el de ver los gastos de TODOS: la cola es de toda la empresa, no de quien captura.
        path: 'gastos-por-pagar',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-gastos-por-pagar.component').then(m => m.FinanzasGastosPorPagarComponent),
        canActivate: [permissionGuard(Permission.FINANCE_EXPENSES_VER_ALL)]
      },
      {
        // `[GP.A.4]` Los pedidos de telemarketing por autorizar: otra lente de Cartera, con su mismo guard (ver arriba).
        path: 'cartera/por-autorizar',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-por-autorizar.component').then(m => m.FinanzasPorAutorizarComponent),
        canActivate: [carteraEntryGuard]
      },
      {
        path: 'cartera',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-cartera.component').then(m => m.FinanzasCarteraComponent),
        canActivate: [carteraEntryGuard]
      },
      {
        path: 'pagos-comprobantes',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-pagos-comprobantes.component').then(m => m.FinanzasPagosComprobantesComponent),
        canActivate: [permissionGuard(Permission.FINANCE_PAYMENTS_VER)]
      },
      {
        path: 'calendario-pagos',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-calendario-pagos.component').then(m => m.FinanzasCalendarioPagosComponent),
        canActivate: [permissionGuard(Permission.FINANCE_PAYMENTS_VER)]
      },
      {
        // `[PGP.97]` Salidas del banco: lo que salió a proveedores contra Kepler y el programa. Sólo
        // lectura; mismo permiso que el Calendario (ya repartido a quien ve Pagos).
        path: 'salidas-banco',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-salidas-banco.component').then(m => m.FinanzasSalidasBancoComponent),
        canActivate: [permissionGuard(Permission.FINANCE_PAYMENTS_VER)]
      },
      {
        // `[PGP.20]` TP.7 — las cuentas bancarias del proveedor. Vino de /compras/cuentas-pago el
        // 2026-10-27: es el paso SIGUIENTE del Calendario (sin cuenta no se prepara la
        // transferencia), y quien prepara es Tesoreria. Conserva su permiso de Compras para que
        // la mudanza no le cambie el acceso a nadie.
        path: 'cuentas-pago',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-cuentas-pago.component').then(m => m.FinanzasCuentasPagoComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_OBLIGACIONES_VER)]
      },
      {
        // `[PGP.214]` Contratos de cargos del banco (anexo CR §3.8): lo que el banco cobra solo entra al Calendario cuando
        // Tesorería confirma su contrato. Se ve con la clave de Pagos; confirmar, corregir, terminar y rechazar piden
        // FINANCE_CHARGE_CONTRACTS_GESTIONAR, que el botón y la API revisan (llave de acción, no de entrada).
        path: 'contratos-cargo',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-contratos-cargo.component').then(m => m.FinanzasContratosCargoComponent),
        canActivate: [permissionGuard(Permission.FINANCE_PAYMENTS_VER)]
      },
      {
        /**
         * SM.4 — Supervisor de Movimientos: bandeja de descuadres (caja/inventario/cruce).
         * `[SM.9]` Llegó de `/almacen/cuadre` (redirect allá). El componente se queda en
         * `modules/almacen/` porque consume su servicio — mismo criterio que el vecino
         * `cuadre-proveedor`, que vive acá con el componente en `modules/compras/`.
         */
        path: 'cuadre',
        loadComponent: () => import('./modules/almacen/pages/almacen-cuadre.component').then(m => m.AlmacenCuadreComponent),
        canActivate: [permissionGuard(Permission.RECONCILIATION_VER)]
      },
      {
        // CXP.7 — Cuadre y deuda por proveedor (CxP/Tesorería): estado de cuenta 201 Kepler +
        // deuda real ContPAQi 2120. Vive en Finanzas (el componente sigue en modules/compras
        // porque consume ComprasService). Antes en /compras/cuadre-proveedor (redirect abajo).
        path: 'cuadre-proveedor',
        loadComponent: () => import('./modules/compras/pages/compras-cuadre-proveedor.component').then(m => m.ComprasCuadreProveedorComponent),
        canActivate: [permissionGuard(Permission.FINANCE_PAYMENTS_VER)]
      },
      {
        // [ECA.2] Estado de cuenta de acreedores: cada documento de Kepler con sus pagos casados
        // (kdxe + kdxf), separado en mercancía / servicios / financieros. Sólo lectura.
        path: 'estado-cuenta-acreedores',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-estado-cuenta-acreedores.component').then(m => m.FinanzasEstadoCuentaAcreedoresComponent),
        canActivate: [permissionGuard(Permission.FINANCE_PAYMENTS_VER)]
      },
      {
        // [PGP.229] Las facturas recibidas fuera de norma fiscal que esperan decisión. Se ve con FINANCE_PAYMENTS_VER (el 409
        // del Calendario manda aquí) y se decide con FINANCE_CFDI_NORMA_DECIDIR: la ruta acepta las dos (landing-guards).
        path: 'facturas-fuera-de-norma',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-facturas-fuera-de-norma.component').then(m => m.FinanzasFacturasFueraDeNormaComponent),
        canActivate: [anyPermissionGuard(Permission.FINANCE_PAYMENTS_VER, Permission.FINANCE_CFDI_NORMA_DECIDIR)]
      },
      {
        // `[PGP.118]` Anticipos a proveedor: los X-D-60 sin aplicar, contra qué se aplican. Sólo lectura.
        // Mismo permiso que el resto de Deuda con proveedores (ya repartido: no cambia el acceso de nadie).
        path: 'anticipos',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-anticipos.component').then(m => m.FinanzasAnticiposComponent),
        canActivate: [permissionGuard(Permission.FINANCE_PAYMENTS_VER)]
      },
      {
        // `[ECA.10.3]` Notas de crédito del SAT que Kepler no descontó. Se ven con el permiso del resto de Deuda con
        // proveedores; se marcan con FINANCE_PAYMENTS_GESTIONAR (D-NS2: las dos ya repartidas, no cambia el acceso de nadie).
        path: 'notas-sat',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-notas-sat.component').then(m => m.FinanzasNotasSatComponent),
        canActivate: [permissionGuard(Permission.FINANCE_PAYMENTS_VER)]
      },
      {
        // `[PGP.144]` Anticipos solicitados: el embudo de lo que pide Compras (D17: vive en Pagos). Mismo
        // permiso que el Calendario de pagos (ya repartido: no cambia el acceso de nadie).
        path: 'anticipos-solicitados',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-anticipos-solicitados.component').then(m => m.FinanzasAnticiposSolicitadosComponent),
        canActivate: [permissionGuard(Permission.FINANCE_PAYMENTS_VER)]
      },
      {
        // PP.3 — Programa de Pagos (Tesorería): espejo del Excel de pagos.
        path: 'programa-pagos',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-programa-pagos.component').then(m => m.FinanzasProgramaPagosComponent),
        canActivate: [permissionGuard(Permission.FINANCE_PAYMENTS_VER)]
      },
      {
        // ⭐ `[LE.6.9]` La VENTANILLA toma esta misma ruta para quien tenga FINANCE_CAJA_VENTANILLA (D34:
        // una sola forma de trabajar por persona, nunca las dos a la vez). `canMatch` y no `canActivate`:
        // sin la clave la ruta NO coincide y cae a Captura, la de abajo, sin redirigir. Va ANTES a propósito.
        path: 'caja-general',
        canMatch: [trabajaEnVentanilla],
        loadComponent: () => import('./modules/finanzas/pages/caja-general/finanzas-caja-ventanilla.component').then(m => m.FinanzasCajaVentanillaComponent),
        canActivate: [anyPermissionGuard(Permission.FINANCE_CAJA_VER, Permission.FINANCE_CAJA_GESTIONAR, Permission.FINANCE_CAJA_AUTORIZAR)]
      },
      {
        // CG.14 (ADR-070) — Caja General: donde la plataforma REGISTRA el efectivo. Reemplaza
        // las 6 formas de captura del Access `Control`. Distinta de 'caja', que es la LECTURA
        // del espejo y sigue viva durante el traslape.
        path: 'caja-general',
        loadComponent: () => import('./modules/finanzas/pages/caja-general/finanzas-caja-general.component').then(m => m.FinanzasCajaGeneralComponent),
        canActivate: [anyPermissionGuard(Permission.FINANCE_CAJA_VER, Permission.FINANCE_CAJA_GESTIONAR, Permission.FINANCE_CAJA_AUTORIZAR)]
      },
      {
        // ⭐⭐ `[CGS.2]` **Arqueos**: lo que se contó en el cajón contra lo que el libro dice que
        // debería haber, con su cuenta término por término, su conteo pieza por pieza y los
        // movimientos del día.
        //
        // ⛔ **Fusiona lo que eran DOS pantallas.** Edgar, 2026-10-20: *«Expediente y Arqueos es
        // lo mismo, hay que fusionarlos»*. Eran dos rutas para una sola revisión —la de la
        // mañana— y había que acordarse de ir a la otra para entender la primera.
        //
        // ⚠️ `FINANCE_CAJA_VER` a secas: es lectura, y quien revisa de mañana no tiene por qué
        // poder capturar para poder mirar.
        path: 'caja-general/arqueos',
        loadComponent: () => import('./modules/finanzas/pages/caja-general/finanzas-caja-arqueos.component').then(m => m.FinanzasCajaArqueosComponent),
        canActivate: [permissionGuard(Permission.FINANCE_CAJA_VER)]
      },
      {
        // `[LE.6.38]` El estado de cuenta vive en Arqueos (botón «Estado de cuenta» sobre la tabla de
        // cortes; Edgar, 2026-11-20: «el arqueo y el estado de cuenta en uno solo»). La ruta se
        // redirige para quien la haya guardado.
        path: 'caja-general/estado-de-cuenta',
        redirectTo: 'caja-general/arqueos',
        pathMatch: 'full',
      },
      {
        // ⭐ `[CGA-A.67]` **Cuadre**: la caja contra la Caja General de Kepler, día por día, con el
        // rojo partido en «falta capturar» (lo explica la cola) y «no cuadra». Vivía como vista de
        // `/finanzas/caja` («Control (histórico)»), fuera de la barra de quien opera la caja.
        // ⚠️ VER de caja O de bancos: los 7 roles que lo veían desde Control con BANK_VER lo siguen
        // viendo (medido el 2026-10-30), y quien opera la caja lo ve con el suyo.
        path: 'caja-general/cuadre',
        loadComponent: () => import('./modules/finanzas/pages/caja-general/finanzas-caja-cuadre.component').then(m => m.FinanzasCajaCuadreComponent),
        canActivate: [anyPermissionGuard(Permission.FINANCE_CAJA_VER, Permission.FINANCE_BANK_VER)]
      },
      {
        // ⭐⭐ `[LE.E2]` **Cajas chicas**: el efectivo de cada sucursal y el acto que lo pone a
        // trabajar. La PRIMERA cuenta de una caja la ABRE; no acusa a nadie — el libro dice cero
        // porque nunca la miró. De la segunda en adelante son arqueos, y ésos viven en «Arqueos».
        // ⚠️ Mismo gate que Captura: GESTIONAR es quien abre, y la firma la da AUTORIZAR.
        path: 'caja-general/cajas-chicas',
        loadComponent: () => import('./modules/finanzas/pages/caja-general/finanzas-cajas-chicas.component').then(m => m.FinanzasCajasChicasComponent),
        canActivate: [anyPermissionGuard(Permission.FINANCE_CAJA_VER, Permission.FINANCE_CAJA_GESTIONAR, Permission.FINANCE_CAJA_AUTORIZAR)]
      },
      {
        // ⚠️ La ruta vieja NO se borra: se redirige. `[CG.105]` la publicó y quien la tenga
        // guardada caería en un 404 que se lee como «la pantalla desapareció».
        path: 'caja-general/expediente',
        redirectTo: 'caja-general/arqueos',
        pathMatch: 'full',
      },
      {
        // `[CG.68]` Acá vivía la pantalla del TELÉFONO con sesión, que tecleaba el código de seis.
        // ⭐ `[CG.207]` Edgar, 2026-10-23: *«no necesitamos el código, solo el qr»*. Sin código
        // tecleado esta entrada no tiene nada propio: se firma sólo por QR, en `/firmar`, sin
        // sesión. Se REDIRIGE en vez de borrarse: un favorito o un enlace viejo no da 404.
        path: 'caja-general/firma',
        redirectTo: '/firmar',
        pathMatch: 'full',
      },
      {
        // CS.2 — Caja Fuerte (CAOS): reporte de movimientos de efectivo del dispositivo AST700.
        path: 'caos',
        loadComponent: () => import('./modules/finanzas/pages/caos/finanzas-caos.component').then(m => m.FinanzasCaosComponent),
        canActivate: [anyPermissionGuard(Permission.FINANCE_CAOS_VER)]
      },
      {
        // CG.4 — Caja General (Tesorería): venta diaria → depósito + arqueo + conciliación CB.
        path: 'caja',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-caja.component').then(m => m.FinanzasCajaComponent),
        canActivate: [permissionGuard(Permission.FINANCE_BANK_VER)]
      },
      {
        // Documentos cancelados de Kepler (c43='C') — lo que los cuadres excluyen, aquí se audita.
        path: 'cancelados',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-cancelados.component').then(m => m.FinanzasCanceladosComponent),
        canActivate: [permissionGuard(Permission.FINANCE_BANK_VER)]
      },
      {
        path: 'maat',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-maat-chat.component').then(m => m.FinanzasMaatChatComponent),
        canActivate: [permissionGuard(Permission.FINANCE_AI_CHAT)]
      },
      {
        path: 'hallazgos',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-hallazgos.component').then(m => m.FinanzasHallazgosComponent),
        canActivate: [permissionGuard(Permission.FINANCE_AI_CHAT)]
      },
      {
        path: 'pagos-control',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-pagos-control.component').then(m => m.FinanzasPagosControlComponent),
        canActivate: [permissionGuard(Permission.FINANCE_AI_CHAT)]
      },
      {
        // `[PP.1]` Pronto pago: lo que Tesorería todavía puede ganar, y hasta cuándo.
        // Reusa `FINANCE_PAYMENTS_VER` — la misma familia que Pagos a proveedor; un permiso nuevo
        // la dejaría invisible hasta que alguien lo repartiera (pasó en `[LC.6.2]`).
        path: 'pronto-pago',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-pronto-pago.component').then(m => m.FinanzasProntoPagoComponent),
        canActivate: [permissionGuard(Permission.FINANCE_PAYMENTS_VER)]
      },
      {
        path: 'tareas',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-tareas.component').then(m => m.FinanzasTareasComponent),
        canActivate: [permissionGuard(Permission.FINANCE_BANK_VER)]
      },
      {
        // `[GX.83]` Puerta del área Gastos: manda a la primera pestaña que la persona ve. El
        // componente nunca se carga (el guard siempre redirige o niega).
        path: 'gastos-inicio',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-mis-gastos.component').then(m => m.FinanzasMisGastosComponent),
        canActivate: [gastosAreaEntryGuard]
      },
      // ── `[GX.80]` Área Gastos: UNA barra de pestañas para sus cuatro pantallas ──
      // Padre con `path: ''` (patrón de Almacén, WMS.1): las URLs de los hijos NO cambian, así que
      // los enlaces guardados y los botones que llevan a cada pantalla siguen valiendo. La barra se
      // pinta UNA vez en el shell; la lista de pestañas vive en `modules/finanzas/gastos-tabs.ts`.
      // Va AL FINAL: un padre con path vacío matchea cualquier URL restante.
      {
        path: '',
        loadComponent: () => import('./modules/finanzas/gastos-area-shell.component').then(m => m.GastosAreaShellComponent),
        children: [
      {
        // `[GX.17]` La otra mitad: dar luz verde. Sólo quien puede firmar.
        // `FINANCE_EXPENSES_COMPROBAR` ya existía y ya gateaba approve/validate/reject
        // desde GX.7 — no se inventó un permiso nuevo para la misma puerta.
        // Hoy lo tienen: `tesoreria` + `superadmin` por god-mode + una persona por override
        // (mig 20260924120000). Sin nombres: el repo es público.
        path: 'aprobacion-gastos',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-aprobacion-gastos.component').then(m => m.FinanzasAprobacionGastosComponent),
        canActivate: [permissionGuard(Permission.FINANCE_EXPENSES_COMPROBAR)]
      },
      {
        // `[GX.17]` El tablero de GX.10 NO se borra: 25 personas con `FINANCE_EXPENSES_VER`
        // lo usan para revisar y buscar. Deja de ser lo que sirve `/finanzas/gastos` (que
        // ahora es sólo captura) y pasa a tener ruta propia.
        // `[GX.25]` El historial: de TODAS las fechas, y con dos ambitos segun el permiso.
        // `anyOf` porque quien solo CAPTURA tiene que poder ver lo suyo -- el endpoint
        // `mine` lo acota por token, asi que no hay forma de pedir el de otro.
        // `[GX.33]` El Historial deja de ser de TODOS los que capturan y pasa a ser de
        // quien REVISA. Medido en prod: lo veían 80 personas, y 57 de ellas sólo capturan
        // -- para ésas el servidor ya acotaba a lo suyo, así que la pantalla les prometía
        // un historial de la empresa y les daba el propio. Esas 57 pasan a «Mis gastos».
        //
        // ⛔ Va `VER` además de `COMPROBAR` a propósito: con COMPROBAR a secas quedaba en
        // UNA persona, y `credito_cobranza`, `direccion` y `finanzas` (4 usuarios) se
        // quedaban sin ninguna de las dos pantallas -- no capturan, así que «Mis gastos»
        // tampoco los cubre. Consultar no es aprobar, pero tampoco es no tener nada.
        path: 'gastos-historial',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-gastos-historial.component').then(m => m.FinanzasGastosHistorialComponent),
        // `[GX.71]` + HISTORIAL_TODOS: la llave por persona que abre la pestaña «Todos».
        canActivate: [anyPermissionGuard(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_COMPROBAR, Permission.FINANCE_EXPENSES_HISTORIAL_TODOS)]
      },
      {
        /**
         * [GX.59] EXPEDIENTE - el tramite de gasto de TODAS las personas, agrupado por persona.
         *
         * Pedido del usuario (2026-10-01): «en lugar de historial sera expediente, todos
         * aquellos que tengan el poder de autorizar gastos podran ver los vales de todos».
         *
         * El permiso es el de quien FIRMA (FINANCE_EXPENSES_COMPROBAR), el mismo que guarda la
         * bandeja de aprobacion. El endpoint esta gateado igual: el recorte vive en el
         * servidor, y esta linea es la cortesia de no mostrar una puerta que no abre.
         *
         * ⚠️ `gastos-historial` NO se retiro, y es una decision MEDIDA. Guardar esta pantalla
         * con COMPROBAR deja fuera a 14 personas que hoy si ven el historial (direccion,
         * contabilidad, finanzas_operativo, credito_cobranza, gerente_compras, marketing:
         * todas con _VER y sin _COMPROBAR). Borrar la ruta vieja las dejaba sin ninguna vista
         * de empresa y sin aviso. Queda ABIERTO si Historial se retira: es decision del
         * usuario, no un olvido.
         */
        path: 'expediente',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-expediente.component').then(m => m.FinanzasExpedienteComponent),
        canActivate: [permissionGuard(Permission.FINANCE_EXPENSES_COMPROBAR)]
      },
      {
        // `[GX.33]` Lo que YO levanté y en qué quedó. Mismo alcance que `/mine`, que el
        // servidor acota por token: acá no se filtra del lado del cliente.
        path: 'mis-gastos',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-mis-gastos.component').then(m => m.FinanzasMisGastosComponent),
        canActivate: [anyPermissionGuard(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR)]
      },
      {
        // `[GX.17]` El tablero de GX.10 NO se borró: quien tiene `FINANCE_EXPENSES_VER` lo usa
        // para revisar y buscar el ciclo completo de toda la empresa. Dejó de ser lo que sirve
        // `/finanzas/gastos` (que ahora es sólo captura) y tiene ruta propia.
        // ⛔ `[GZ.5c]` Vivía FUERA de este shell, así que no tenía barra de pestañas ni figuraba
        // en ella: la única forma de entrar era escribir la URL a mano (Edgar, 2026-12-03).
        // Va junto a «Mis gastos» —lo mío / lo de todos— y en el mismo orden que la barra.
        path: 'gastos-tablero',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-solicitudes.component').then(m => m.FinanzasSolicitudesComponent),
        canActivate: [permissionGuard(Permission.FINANCE_EXPENSES_VER)]
      },
      {
        // `[PGP.122.10]` Dentro del área de Gastos (antes, hermana suelta): «Registrar o pedir» tiene su pestaña
        // («Pedir un gasto», `gastos-tabs.ts`) y su barra. Quien aprueba llegaba en 4 clics por un botón de
        // Mis gastos que decía «Capturar gasto»; ahora en 3. La URL no cambia y sigue SIN guard (GX.17).
        // GX.10 — UNA puerta al ciclo del gasto. Antes eran tres rutas para el mismo
        // trámite. El guard deja pasar con CUALQUIERA de los dos permisos y el componente
        // decide la superficie: tablero para quien puede ver, captura mínima para quien
        // sólo captura (75 usuarios activos están en ese segundo grupo — ver el componente).
        path: 'gastos',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-gastos.component').then(m => m.FinanzasGastosComponent),
        // `[GX.17]` SIN permiso: la sección se partió en dos y ésta es la de CAPTURAR —
        // pegar el folio de Kepler, declarar cómo se pagó y subir la foto. Decisión del
        // usuario: «para este tendrán acceso todos».
        //
        // ⛔ Abrir la RUTA no abre el dato: el backend sigue acotando por áreas, y quien no
        // tiene ninguna necesita el folio EXACTO para encontrar una solicitud
        // (`searchSolicitudes`). O sea que nadie puede pasearse por el gasto ajeno.
        // El padre `/finanzas` conserva su `authGuard`: «todos» son los que iniciaron sesión.
        canActivate: []
      },
      {
        // `[EMB.29]` Comisiones y viáticos de logística por corte de 14 días (ADR-091): un vale
        // por persona con SÓLO viajes cerrados y cargas en Kepler. Mismo par de permisos que la API.
        // `[EMB.43]` Es la MISMA pantalla que Logística › Pagos de viaje › Por persona: una sola
        // implementación en los dos lugares (antes eran dos). Aquí lleva su título de Finanzas.
        path: 'comisiones-logistica',
        loadComponent: () => import('./modules/logistica/pages/logistica-pagos-personas.component').then(m => m.LogisticaPagosPersonasComponent),
        data: { titulo: 'Comisiones de logística' },
        canActivate: [anyPermissionGuard(Permission.FINANCE_EXPENSES_COMPROBAR, Permission.LOGISTICS_SHIPMENTS_GESTIONAR)]
      },
      {
        // `[LE.6.19]` La hoja de zona ya no es pantalla: se paga en un acto en Caja General › Reposición
        // (PM, 2026-11-06). Un enlace o un marcador viejo llega a donde ahora vive.
        path: 'hoja-gastos',
        redirectTo: '/finanzas/caja-general',
        pathMatch: 'full'
      },
        ],
      },
    ]
  },
  // ── Proyecto MKT (mercadotecnia) `[MKT.0]` ──────────────────────────
  // Proyecto propio en el espacio Comercial. Nace con las pantallas de promociones que
  // vivían en /comercial; mismos componentes y permisos, sólo cambia la casa.
  {
    path: 'mkt',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      // Landing dinámico: mktHomeGuard redirige a la primera superficie accesible del rol.
      {
        path: '',
        pathMatch: 'full',
        canActivate: [mktHomeGuard],
        loadComponent: () => import('./modules/comercial/pages/comercial-promotions.component').then(m => m.ComercialPromotionsComponent),
      },
      // `[PAM.1.5]` R1.1 El calendario del mes: qué corre, qué arranca y qué espera, sobre las temporadas de Compras.
      // Sólo lee las dos lecturas que ya existen (Acuerdos y Temporadas). Mismas claves que la bandeja de Acuerdos
      // sin la de evidencia: la plaza sigue entrando a su expediente, no al mes de Mercadotecnia.
      {
        path: 'calendario',
        loadComponent: () => import('./modules/comercial/pages/mkt-calendario.component').then(m => m.MktCalendarioComponent),
        canActivate: [anyPermissionGuard(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR)]
      },
      // `[PAM.1.7]` R1.3 Los planes de proveedor del año y el plan de cada uno. Las mismas dos claves que lee la API
      // (`commercial/supplier-plans`): quien sólo ve recibe conteos y porcentajes; capturar y comprometer los recorta
      // el servidor por su llave. El detalle avisa antes de salir con renglones sin guardar.
      {
        path: 'planes',
        loadComponent: () => import('./modules/comercial/pages/mkt-planes.component').then(m => m.MktPlanesComponent),
        canActivate: [anyPermissionGuard(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR)]
      },
      {
        path: 'planes/:id',
        loadComponent: () => import('./modules/comercial/pages/mkt-plan.component').then(m => m.MktPlanComponent),
        canActivate: [anyPermissionGuard(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR)],
        canDeactivate: [unsavedChangesGuard]
      },
      // [MKT.11] Ranking de promociones (reemplaza el Excel semanal de Mercadotecnia), sus objetivos y los
      // incentivos de venta. Mismas claves que los acuerdos: GESTIONAR va en la lista por la misma razón.
      {
        path: 'ranking',
        loadComponent: () => import('./modules/comercial/pages/mkt-ranking.component').then(m => m.MktRankingComponent),
        canActivate: [anyPermissionGuard(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR)]
      },
      {
        path: 'ranking/promociones',
        loadComponent: () => import('./modules/comercial/pages/mkt-ranking-promos.component').then(m => m.MktRankingPromosComponent),
        canActivate: [anyPermissionGuard(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR)]
      },
      {
        path: 'incentivos',
        loadComponent: () => import('./modules/comercial/pages/mkt-incentivos.component').then(m => m.MktIncentivosComponent),
        canActivate: [anyPermissionGuard(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR)]
      },
      {
        path: 'promotions',
        loadComponent: () => import('./modules/comercial/pages/comercial-promotions.component').then(m => m.ComercialPromotionsComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PROMOTIONS_VER)]
      },
      {
        path: 'erp-promos',
        loadComponent: () => import('./modules/comercial/pages/comercial-erp-promos.component').then(m => m.ComercialErpPromosComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ERP_PROMOS_VER)]
      },
      // `[MKT.1]` Acuerdos con proveedor (MKTN001) + su expediente por plaza.
      // `anyPermissionGuard` a propósito: quien sube la evidencia de su sucursal entra con
      // MKT_AGREEMENT_EVIDENCE_SUBIR. Con un guard de sólo VER, el encargado de plaza vería la
      // entrada del menú y rebotaría al entrar. El recorte de QUÉ plazas ve lo hace el alcance.
      {
        path: 'acuerdos',
        loadComponent: () => import('./modules/comercial/pages/mkt-acuerdos.component').then(m => m.MktAcuerdosComponent),
        // GESTIONAR va en la lista aunque hoy nadie lo tenga suelto: el reparto se edita desde
        // /admin/roles y basta con guardar el mapa para dejar a alguien con la clave de gestión
        // sin la de lectura — vería la entrada en la landing y rebotaría al entrar. Lo midió
        // `landing-guards.spec`.
        canActivate: [anyPermissionGuard(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR, Permission.MKT_AGREEMENT_EVIDENCE_SUBIR)]
      },
      // `[MKT.41]` La alta (y continuar un borrador con ?borrador=<id>): sólo quien gestiona.
      // Va ANTES de `acuerdos/:id`, o «nueva» se leería como un id.
      {
        path: 'acuerdos/nueva',
        loadComponent: () => import('./modules/comercial/pages/mkt-acuerdo-alta.component').then(m => m.MktAcuerdoAltaComponent),
        canActivate: [permissionGuard(Permission.MKT_AGREEMENTS_GESTIONAR)]
      },
      // `[MKT.42]` El expediente de una promoción: las mismas tres audiencias que la bandeja; el
      // servidor recorta qué canales y qué dinero ve cada quien.
      {
        path: 'acuerdos/:id',
        loadComponent: () => import('./modules/comercial/pages/mkt-acuerdo-expediente.component').then(m => m.MktAcuerdoExpedienteComponent),
        canActivate: [anyPermissionGuard(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR, Permission.MKT_AGREEMENT_EVIDENCE_SUBIR)]
      },
      // `[MKT.6]` El RESULTADO del acuerdo: ¿movió la aguja? Pantalla aparte de `acuerdos`
      // porque son dos preguntas distintas —"se ejecutó" y "sirvió"— y mezclarlas haría que
      // "subió tres fotos" y "vendió $12,000 más" se lean como el mismo hecho.
      // Mismas dos audiencias que el expediente, y por eso el mismo `anyPermissionGuard`: la
      // plaza que sube la evidencia tiene derecho a saber si su exhibición vendió. El recorte
      // de QUÉ plazas ve lo hace el alcance en el servidor, no este guard.
      {
        path: 'resultado',
        loadComponent: () => import('./modules/comercial/pages/mkt-resultado.component').then(m => m.MktResultadoComponent),
        canActivate: [anyPermissionGuard(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENT_EVIDENCE_SUBIR)]
      },
      // `[MKT.69]` El sell-out en la casa de MKT (PM, 2026-12-04): Mercadotecnia lo usa sin salir de su módulo.
      // Es la MISMA pantalla y el mismo permiso que `/comercial/sell-out` —no una copia—: cada arreglo llega a los
      // dos. `casa: 'mkt'` sólo le quita la barra de pestañas de Comercial.
      {
        path: 'sell-out',
        loadComponent: () => import('./modules/comercial/pages/comercial-sell-out.component').then(m => m.ComercialSellOutComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_SELLOUT_VER)],
        data: { casa: 'mkt' },
      },
    ]
  },
  // ── Proyecto Presupuestos (Fase PU / ADR-066) ───────────────────────
  // Módulo propio, FUERA de Finanzas (decisión usuario 2026-09-17): planeación
  // y control de recursos. Una pantalla con sub-vistas internas (Segmented).
  // ⚠️ La ruta faltaba: el componente/tab/authz-tree existían pero nadie la registró.
  {
    path: 'presupuesto',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      {
        path: '',
        canActivate: [permissionGuard(Permission.PRESUPUESTOS_VER)],
        loadComponent: () => import('./modules/finanzas/pages/finanzas-presupuesto.component').then(m => m.FinanzasPresupuestoComponent),
      },
      // `[TES.15]` Tesorería · diagnóstico — página propia, NO una pestaña más.
      // ⛔ `finanzas-presupuesto.component.ts` tiene 2,719 líneas, lo editan cinco sesiones y se
      // está partiendo ahora mismo: sumarle dos pestañas garantiza la quinta mezcla del día.
      // ⭐ Y operar no es diagnosticar: Flujo/Capacidad/Obligaciones se miran todos los días,
      // esto una vez por semana. Mezclar las dos frecuencias en la misma tira de pestañas es lo
      // que convierte un tablero en una pantalla.
      // Mismo permiso que el resto del proyecto: sin permiso nuevo → sin re-login.
      {
        path: 'tesoreria',
        canActivate: [permissionGuard(Permission.PRESUPUESTOS_VER)],
        loadComponent: () => import('./modules/finanzas/pages/tesoreria-diagnostico.component').then(m => m.TesoreriaDiagnosticoComponent),
      },
      // `[PU.13]` El estimado de ingresos por día, página propia por la misma razón que Tesorería.
      {
        path: 'ingresos',
        canActivate: [permissionGuard(Permission.PRESUPUESTOS_VER)],
        loadComponent: () => import('./modules/finanzas/pages/presupuesto-ingresos.component').then(m => m.PresupuestoIngresosComponent),
      },
    ]
  },
  // ── Proyecto Desarrolladores (Fase DEV, 2026-10-01) ─────────────────
  // Bitácora de proyectos del equipo de desarrollo. Hoy un solo módulo
  // (Proyectos); el índice resuelve por permiso como el resto (`[SN.4]`).
  {
    path: 'desarrolladores',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      {
        path: '',
        pathMatch: 'full',
        canActivate: [desarrolladoresHomeGuard],
        loadComponent: () => import('./modules/desarrolladores/pages/dev-proyectos.component').then(m => m.DevProyectosComponent),
      },
      {
        path: 'proyectos',
        canActivate: [anyPermissionGuard(Permission.DEV_PROJECTS_VER, Permission.DEV_PROJECTS_GESTIONAR)],
        loadComponent: () => import('./modules/desarrolladores/pages/dev-proyectos.component').then(m => m.DevProyectosComponent),
      },
    ]
  },
  // ── Proyecto Personal (Fase RH, ADR-084) ────────────────────────────
  // `[RH.1.7]` La asistencia que hoy vive en Mega Talento: asistencia por persona, incidencias con su
  // cierre semanal, y los relojes checadores. Cada ruta pide lo mismo que su endpoint de lectura: gestionar
  // implica ver (el servidor lo acepta igual), así que ningún permiso del árbol aterriza en un rebote.
  {
    path: 'rh',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      {
        path: '',
        pathMatch: 'full',
        canActivate: [rhHomeGuard],
        loadComponent: () => import('./modules/rh/pages/rh-asistencia.component').then(m => m.RhAsistenciaComponent),
      },
      // `[CAH.1.2]` Caja de ahorro: la bandeja de semanas. Ver la miran RH, Tesoreria, Contabilidad y
      // Direccion; registrar es solo de Tesoreria y lo pide el endpoint, no la ruta.
      {
        path: 'caja-de-ahorro',
        canActivate: [anyPermissionGuard(Permission.HR_CAJA_AHORRO_VER)],
        loadComponent: () => import('./modules/rh/pages/rh-caja-de-ahorro.component').then(m => m.RhCajaDeAhorroComponent),
      },
      // `[CAH.1.0a-d]` Socios de caja de ahorro: el padron del fondo. Mirarlo es la misma llave que
      // la bandeja; inscribir, cambiar la cuota, suspender y dar de baja piden HR_CAJA_AHORRO_PADRON,
      // que los endpoints exigen. La ruta no la pide: quien solo mira tiene que poder entrar.
      {
        path: 'caja-de-ahorro/socios',
        canActivate: [anyPermissionGuard(Permission.HR_CAJA_AHORRO_VER)],
        loadComponent: () => import('./modules/rh/pages/rh-caja-de-ahorro-padron.component').then(m => m.RhCajaDeAhorroPadronComponent),
      },
      // `[CAH.1.4r]` Reglas del prestamo: la tasa de cada plazo y el tope por persona. Mirarlas es la
      // llave de ver; fijarlas pide HR_CAJA_AHORRO_REGLAS, que exigen los endpoints.
      {
        path: 'caja-de-ahorro/reglas',
        canActivate: [anyPermissionGuard(Permission.HR_CAJA_AHORRO_VER)],
        loadComponent: () => import('./modules/rh/pages/rh-caja-de-ahorro-reglas.component').then(m => m.RhCajaDeAhorroReglasComponent),
      },
      // `[CAH.1.4p]` Pedir prestamo: mirar las condiciones es la llave de ver; pedir y cancelar piden
      // HR_CAJA_AHORRO_PRESTAMO_PEDIR, que exigen los endpoints. La pantalla dice si falta la llave.
      {
        path: 'caja-de-ahorro/prestamos/pedir',
        canActivate: [anyPermissionGuard(Permission.HR_CAJA_AHORRO_VER)],
        // Salir por el menú con la solicitud a medias pregunta: la firma del aval no se recupera.
        canDeactivate: [unsavedChangesGuard],
        loadComponent: () => import('./modules/rh/pages/rh-caja-de-ahorro-prestamo-pedir.component').then(m => m.RhCajaDeAhorroPrestamoPedirComponent),
      },
      // `[CAH.1.4a]` Autorizar prestamos: la bandeja de Finanzas. La ruta pide la llave de ver; leer y
      // autorizar piden HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR, que exigen los endpoints. Sin ella la pantalla lo dice.
      {
        path: 'caja-de-ahorro/prestamos/autorizar',
        canActivate: [anyPermissionGuard(Permission.HR_CAJA_AHORRO_VER, Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR)],
        loadComponent: () => import('./modules/rh/pages/rh-caja-de-ahorro-prestamo-autorizar.component').then(m => m.RhCajaDeAhorroPrestamoAutorizarComponent),
      },
      // `[CAH.1.4b]` Entregar prestamos: la bandeja de Tesoreria. La ruta pide la llave de ver; leer, entregar,
      // ligar al banco y marcar vencidos piden HR_CAJA_AHORRO_PRESTAMO_ENTREGAR, que exigen los endpoints.
      {
        path: 'caja-de-ahorro/prestamos/entregar',
        canActivate: [anyPermissionGuard(Permission.HR_CAJA_AHORRO_VER, Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)],
        loadComponent: () => import('./modules/rh/pages/rh-caja-de-ahorro-prestamo-entregar.component').then(m => m.RhCajaDeAhorroPrestamoEntregarComponent),
      },
      // `[CAH.1.4d]` Cobro de prestamos: lo que Nominas captura y dar por saldado lo que el recibo cubrio. La ruta
      // pide la llave de ver; leer y saldar piden HR_CAJA_AHORRO_PRESTAMO_COBRAR, que exigen los endpoints.
      {
        path: 'caja-de-ahorro/prestamos/cobro',
        canActivate: [anyPermissionGuard(Permission.HR_CAJA_AHORRO_VER, Permission.HR_CAJA_AHORRO_PRESTAMO_COBRAR)],
        loadComponent: () => import('./modules/rh/pages/rh-caja-de-ahorro-prestamo-abonos.component').then(m => m.RhCajaDeAhorroPrestamoAbonosComponent),
      },
      // `[CAH.1.1c]` Bajas por entregar: Tesoreria entrega lo ahorrado de quien se dio de baja. La ruta pide
      // la llave de ver; leer, entregar y cancelar piden HR_CAJA_AHORRO_PRESTAMO_ENTREGAR, que exigen los endpoints.
      {
        path: 'caja-de-ahorro/bajas',
        canActivate: [anyPermissionGuard(Permission.HR_CAJA_AHORRO_VER, Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)],
        loadComponent: () => import('./modules/rh/pages/rh-caja-de-ahorro-bajas.component').then(m => m.RhCajaDeAhorroBajasComponent),
      },
      // `[CAH.1.5]` Cierre del ciclo: Tesoreria abre con el saldo del banco, registra el regreso del fondo y
      // entrega; Finanzas autoriza. Cada endpoint exige su llave; la ruta deja entrar con cualquiera de las dos.
      {
        path: 'caja-de-ahorro/cierre',
        canActivate: [anyPermissionGuard(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR, Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR)],
        loadComponent: () => import('./modules/rh/pages/rh-caja-de-ahorro-cierre.component').then(m => m.RhCajaDeAhorroCierreComponent),
      },
      // `[CAH.1.6]` El estado de cuenta de un socio: verlo e imprimirlo con la llave de ver; darle o revocarle
      // su liga pide HR_CAJA_AHORRO_PADRON, que exigen los endpoints. Se llega desde la ficha en Socios.
      {
        path: 'caja-de-ahorro/estado-de-cuenta/:empleado',
        canActivate: [anyPermissionGuard(Permission.HR_CAJA_AHORRO_VER)],
        loadComponent: () => import('./modules/rh/pages/rh-caja-de-ahorro-estado-de-cuenta.component').then(m => m.RhCajaDeAhorroEstadoDeCuentaComponent),
      },
      // `[NE.3.3]` / `[PGP.172]` R1 Cheques de nomina: RH confirma o descarta lo que la Suite propone y
      // lleva la lista. La misma llave que todos los endpoints de `hr/nomina/cheques`.
      {
        path: 'cheques-de-nomina',
        canActivate: [anyPermissionGuard(Permission.HR_NOMINA_CHEQUES)],
        loadComponent: () => import('./modules/rh/pages/rh-cheques-nomina.component').then(m => m.RhChequesNominaComponent),
      },
      // `[NE.3.4]` R2 Costo de nomina por mes, sucursal y area: lo ven Direccion y RH. Solo lee; la
      // misma llave que los dos endpoints de `hr/nomina/costo`.
      {
        path: 'costo-de-nomina',
        canActivate: [anyPermissionGuard(Permission.HR_NOMINA_COSTO_VER)],
        loadComponent: () => import('./modules/rh/pages/rh-costo-nomina.component').then(m => m.RhCostoNominaComponent),
      },
      // `[NE.4.1]` Nomina sin persona: la cola del puente de nomina, la atiende RH (D6). La misma llave
      // que los endpoints de `hr/nomina/cola`.
      {
        path: 'nomina-sin-persona',
        canActivate: [anyPermissionGuard(Permission.HR_NOMINA_GESTIONAR)],
        loadComponent: () => import('./modules/rh/pages/rh-nomina-sin-persona.component').then(m => m.RhNominaSinPersonaComponent),
      },
      // `[NE.4.2]` Prenomina contra NomiPAQ: lo que la Suite mandaria contra lo que RH tecleo, en
      // sombra. La misma llave que `hr/nomina/prenomina/sombra`.
      {
        path: 'prenomina',
        canActivate: [anyPermissionGuard(Permission.HR_NOMINA_GESTIONAR)],
        loadComponent: () => import('./modules/rh/pages/rh-prenomina.component').then(m => m.RhPrenominaComponent),
      },
      // `[NE.4.3]` Lote para NomiPAQ: lo que la Suite mandaria y lo que falta para mandarlo. La misma
      // llave que `hr/nomina/prenomina/lote`.
      {
        path: 'lote-nomipaq',
        canActivate: [anyPermissionGuard(Permission.HR_NOMINA_GESTIONAR)],
        loadComponent: () => import('./modules/rh/pages/rh-lote-nomipaq.component').then(m => m.RhLoteNomipaqComponent),
      },
      // `[NE.4.4]` Sueldo pactado: lo que cada persona recibe a la semana, con vigencia. Su propia llave
      // (RH lo cambia, Direccion lo ve), la misma que `hr/nomina/sueldos`.
      {
        path: 'sueldos',
        canActivate: [anyPermissionGuard(Permission.HR_SUELDO_GESTIONAR)],
        loadComponent: () => import('./modules/rh/pages/rh-sueldos.component').then(m => m.RhSueldosComponent),
      },
      {
        path: 'asistencia',
        canActivate: [anyPermissionGuard(Permission.HR_ATTENDANCE_VER, Permission.HR_ATTENDANCE_GESTIONAR)],
        loadComponent: () => import('./modules/rh/pages/rh-asistencia.component').then(m => m.RhAsistenciaComponent),
      },
      // `[RH.13.5]` Asistencia es UNA pantalla: Tolerancia y Faltas son modos de Checadas (`?ver=`), e Incidencias y
      // Relojes abren en su panel (`?panel=`). Las rutas viejas se quedan para que ningún enlace se rompa y llevan ahí,
      // con lo que traían en la URL. Incidencias y Relojes siguen siendo su página para quien NO ve Asistencia
      // (Contabilidad audita incidencias así, medido en MATRIZ_ACCESOS).
      {
        path: 'asistencia/tolerancia',
        canActivate: [anyPermissionGuard(Permission.HR_ATTENDANCE_VER, Permission.HR_ATTENDANCE_GESTIONAR), aLaPantallaUnica({ ver: 'tolerancia' })],
        loadComponent: () => import('./modules/rh/pages/rh-tolerancia.component').then(m => m.RhToleranciaComponent),
      },
      {
        path: 'asistencia/faltas',
        canActivate: [anyPermissionGuard(Permission.HR_ATTENDANCE_VER, Permission.HR_ATTENDANCE_GESTIONAR), aLaPantallaUnica({ ver: 'faltas' })],
        loadComponent: () => import('./modules/rh/pages/rh-faltas.component').then(m => m.RhFaltasComponent),
      },
      // `[RH.1.10]` El banco de horas extra: lo leen quienes ven la asistencia y quienes capturan o califican
      // incidencias (el mismo `anyOf` que `GET /hr/attendance/overtime`).
      {
        path: 'asistencia/horas-extra',
        canActivate: [anyPermissionGuard(Permission.HR_ATTENDANCE_VER, Permission.HR_ATTENDANCE_GESTIONAR, Permission.HR_INCIDENTS_CAPTURAR, Permission.HR_INCIDENTS_CALIFICAR)],
        loadComponent: () => import('./modules/rh/pages/rh-horas-extra.component').then(m => m.RhHorasExtraComponent),
      },
      // `[RH.7.4]` Cruces de plaza: el mismo `anyOf` que `GET /hr/attendance/crossings`.
      {
        path: 'asistencia/cruces',
        canActivate: [anyPermissionGuard(Permission.HR_ATTENDANCE_VER, Permission.HR_ATTENDANCE_GESTIONAR)],
        loadComponent: () => import('./modules/rh/pages/rh-cruces.component').then(m => m.RhCrucesComponent),
      },
      // `[RH.7.2]` La papelera de empleados de Mega Talento, por plaza: lee quien ve la asistencia o liga personas
      // (el mismo `anyOf` que `GET /hr/attendance/enrollments/site-profiles/inactive`).
      {
        path: 'asistencia/bajas',
        canActivate: [anyPermissionGuard(Permission.HR_ATTENDANCE_VER, Permission.HR_DEVICES_GESTIONAR)],
        loadComponent: () => import('./modules/rh/pages/rh-bajas.component').then(m => m.RhBajasComponent),
      },
      {
        path: 'incidencias',
        canActivate: [anyPermissionGuard(Permission.HR_ATTENDANCE_VER, Permission.HR_INCIDENTS_CAPTURAR, Permission.HR_INCIDENTS_CALIFICAR, Permission.HR_INCIDENTS_AUDITAR, Permission.HR_PERIOD_CLOSE), aLaPantallaUnica({ panel: 'incidencias' }, true)],
        loadComponent: () => import('./modules/rh/pages/rh-incidencias.component').then(m => m.RhIncidenciasComponent),
      },
      {
        path: 'relojes',
        canActivate: [anyPermissionGuard(Permission.HR_ATTENDANCE_VER, Permission.HR_DEVICES_GESTIONAR), aLaPantallaUnica({ panel: 'relojes' }, true)],
        loadComponent: () => import('./modules/rh/pages/rh-relojes.component').then(m => m.RhRelojesComponent),
      },
      // `[RH.2.3]` Reclutamiento (antes el portal de Mega Talento). Las tres pestañas leen con VER o GESTIONAR,
      // igual que `GET /hr/talent/*`: gestionar implica ver.
      {
        path: 'reclutamiento',
        canActivate: [anyPermissionGuard(Permission.HR_RECRUITMENT_VER, Permission.HR_RECRUITMENT_GESTIONAR)],
        loadComponent: () => import('./modules/rh/pages/rh-candidatos.component').then(m => m.RhCandidatosComponent),
      },
      // `[RH.17.1]` Hoy: los pendientes del día, uno por uno (`GET /hr/talent/today`, VER o GESTIONAR; las respuestas
      // usan los POST de candidatos, que piden GESTIONAR). Es la pestaña a la que lleva el menú.
      {
        path: 'reclutamiento/hoy',
        canActivate: [anyPermissionGuard(Permission.HR_RECRUITMENT_VER, Permission.HR_RECRUITMENT_GESTIONAR)],
        loadComponent: () => import('./modules/rh/pages/rh-reclutamiento-hoy.component').then(m => m.RhReclutamientoHoyComponent),
      },
      // `[RH.8.1]` Resumen del reclutamiento: lee lo mismo que la lista (`GET /hr/talent/summary`, VER o GESTIONAR).
      {
        path: 'reclutamiento/resumen',
        canActivate: [anyPermissionGuard(Permission.HR_RECRUITMENT_VER, Permission.HR_RECRUITMENT_GESTIONAR)],
        loadComponent: () => import('./modules/rh/pages/rh-reclutamiento-resumen.component').then(m => m.RhReclutamientoResumenComponent),
      },
      {
        path: 'reclutamiento/vacantes',
        canActivate: [anyPermissionGuard(Permission.HR_RECRUITMENT_VER, Permission.HR_RECRUITMENT_GESTIONAR)],
        loadComponent: () => import('./modules/rh/pages/rh-vacantes.component').then(m => m.RhVacantesComponent),
      },
      {
        path: 'reclutamiento/revisiones',
        canActivate: [anyPermissionGuard(Permission.HR_RECRUITMENT_VER, Permission.HR_RECRUITMENT_GESTIONAR)],
        loadComponent: () => import('./modules/rh/pages/rh-reclutamiento-revisiones.component').then(m => m.RhReclutamientoRevisionesComponent),
      },
    ]
  },
  // ── Proyecto Mesa de Servicio (Fase MS, ADR-081) ────────────────────
  // [AB.46] Pendientes de sucursal — módulo propio (Edgar, 2026-11-03: «como módulo, no como submódulo»).
  // Todo lo que la Suite tiene abierto de una sucursal y quién se encargó de cada cosa. La llave abre la
  // pantalla; qué sucursal ve cada quien lo decide su alcance (oficinas eligen).
  {
    path: 'sucursal',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      // `[AU.47]` A la primera pantalla que la persona PUEDE abrir: quien sólo registra personal rebotaba en Pendientes.
      {
        path: '', pathMatch: 'full',
        redirectTo: () => {
          const p = inject(PermissionsService);
          return destinoDeSucursal((k) => p.has(k));
        },
      },
      {
        path: 'pendientes',
        loadComponent: () => import('./modules/sucursal/pages/sucursal-pendientes.component').then(m => m.SucursalPendientesComponent),
        canActivate: [permissionGuard(Permission.SUCURSAL_PENDIENTES_VER)]
      },
      // `[AU.46]` Personal de la sucursal: encargados y auxiliares completan a quien checa sin registro y dan de alta a
      // quien acaba de entrar. La misma llave que exigen los endpoints de `[RH.23]`.
      {
        path: 'personal',
        loadComponent: () => import('./modules/sucursal/pages/sucursal-personal.component').then(m => m.SucursalPersonalComponent),
        canActivate: [permissionGuard(Permission.HR_PREREGISTRO_CAPTURAR)]
      },
    ]
  },
  // ── Tareas por puesto (Fase MDT, migración de MDTask) ───────────────
  // `hoy` y `entrega` son de CUALQUIER persona con puesto (`TAREAS_PUESTO_ENTREGAR`, repartido a todo rol con
  // personas pero sin destino en el mapa: se llega desde Mi trabajo). `equipo` es de jefaturas; `manual`, de
  // jefaturas y RH. La entrega la abre su dueño o un jefe de su cadena: el servidor decide cuál.
  {
    path: 'tareas',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      {
        // El índice manda a la primera página que la persona ve (quien entrega, a lo suyo; la jefatura sin
        // tareas propias, a su equipo). El componente nunca se carga: el guard siempre redirige o niega.
        path: '',
        pathMatch: 'full',
        canActivate: [tareasHomeGuard],
        loadComponent: () => import('./modules/tareas/pages/tareas-hoy.component').then(m => m.TareasHoyComponent),
      },
      {
        path: 'hoy',
        loadComponent: () => import('./modules/tareas/pages/tareas-hoy.component').then(m => m.TareasHoyComponent),
        canActivate: [permissionGuard(Permission.TAREAS_PUESTO_ENTREGAR)]
      },
      {
        path: 'entrega/:id',
        loadComponent: () => import('./modules/tareas/pages/tareas-entrega.component').then(m => m.TareasEntregaComponent),
        canActivate: [anyPermissionGuard(Permission.TAREAS_PUESTO_ENTREGAR, Permission.TAREAS_PUESTO_EQUIPO_VER)]
      },
      {
        path: 'equipo',
        loadComponent: () => import('./modules/tareas/pages/tareas-equipo.component').then(m => m.TareasEquipoComponent),
        canActivate: [permissionGuard(Permission.TAREAS_PUESTO_EQUIPO_VER)]
      },
      {
        path: 'manual',
        loadComponent: () => import('./modules/tareas/pages/tareas-manual.component').then(m => m.TareasManualComponent),
        canActivate: [anyPermissionGuard(Permission.TAREAS_PUESTO_EQUIPO_VER, Permission.TAREAS_PUESTO_NORMA_GESTIONAR)]
      },
    ]
  },
  // ── Vales de servicio (Fase MDT, D8/D8b: NO es la Mesa de Servicio) ───────────────
  // Una lista y el vale. Las tres llaves abren las dos; qué ve y qué hace cada quien lo decide el servidor.
  {
    path: 'vales',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      {
        path: '',
        pathMatch: 'full',
        canActivate: [valesHomeGuard],
        loadComponent: () => import('./modules/vales/pages/vales-lista.component').then(m => m.ValesListaComponent),
      },
      {
        path: 'lista',
        loadComponent: () => import('./modules/vales/pages/vales-lista.component').then(m => m.ValesListaComponent),
        canActivate: [anyPermissionGuard(Permission.VALE_SERVICIO_LEVANTAR, Permission.VALE_SERVICIO_ATENDER, Permission.VALE_SERVICIO_GESTIONAR)]
      },
      {
        path: 'ver/:id',
        loadComponent: () => import('./modules/vales/pages/vales-detalle.component').then(m => m.ValesDetalleComponent),
        canActivate: [anyPermissionGuard(Permission.VALE_SERVICIO_LEVANTAR, Permission.VALE_SERVICIO_ATENDER, Permission.VALE_SERVICIO_GESTIONAR)]
      },
    ]
  },
  // Tickets de servicio para toda la suite. `solicitudes` es la puerta de CUALQUIER persona
  // (`SERVICIO_REPORTAR`, repartido a todo rol con personas pero sin destino en el mapa: se llega
  // por el botón del header). `bandeja` es de quien atiende; `configuracion`, de la coordinación.
  {
    path: 'servicio',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      {
        path: '',
        pathMatch: 'full',
        canActivate: [servicioHomeGuard],
        loadComponent: () => import('./modules/servicio/pages/servicio-solicitudes.component').then(m => m.ServicioSolicitudesComponent),
      },
      {
        path: 'solicitudes',
        canActivate: [permissionGuard(Permission.SERVICIO_REPORTAR)],
        loadComponent: () => import('./modules/servicio/pages/servicio-solicitudes.component').then(m => m.ServicioSolicitudesComponent),
      },
      {
        path: 'bandeja',
        canActivate: [anyPermissionGuard(Permission.SERVICIO_ATENDER, Permission.SERVICIO_COORDINAR)],
        loadComponent: () => import('./modules/servicio/pages/servicio-bandeja.component').then(m => m.ServicioBandejaComponent),
      },
      {
        path: 'reportes',
        canActivate: [permissionGuard(Permission.SERVICIO_COORDINAR)],
        loadComponent: () => import('./modules/servicio/pages/servicio-reportes.component').then(m => m.ServicioReportesComponent),
      },
      {
        path: 'configuracion',
        canActivate: [permissionGuard(Permission.SERVICIO_COORDINAR)],
        loadComponent: () => import('./modules/servicio/pages/servicio-configuracion.component').then(m => m.ServicioConfiguracionComponent),
      },
    ]
  },
  // ── Proyecto Contabilidad (Fase FISCAL) ─────────────────────────────
  // Cumplimiento SAT / CFDI: listas negras, almacén CFDI, conciliación, DIOT,
  // descarga masiva, materialidad, contabilidad electrónica, impuestos, e.firma.
  // Separado de Finanzas. Reusa LayoutComponent; nav por URL prefix.
  {
    path: 'contabilidad',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      // `[SN.4]` Landing dinámico (antes `redirectTo: 'listas-sat'` fijo).
      {
        path: '',
        pathMatch: 'full',
        canActivate: [contabilidadHomeGuard],
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-listas-sat.component').then(m => m.ContabilidadListasSatComponent),
      },
      // `[CPA.10]` La bandeja: la portada del proyecto para quien lleva los libros. Va PRIMERA en
      // `CONTABILIDAD_LANDING`, así que con `FISCAL_CONTAB_VER` se aterriza acá. El permiso es el
      // mismo que ya abre el semáforo y la balanza — **ya repartido en prod**, sin re-login.
      {
        path: 'mi-cierre',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-mi-cierre.component').then(m => m.ContabilidadMiCierreComponent),
        canActivate: [permissionGuard(Permission.FISCAL_CONTAB_VER)]
      },
      {
        path: 'listas-sat',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-listas-sat.component').then(m => m.ContabilidadListasSatComponent),
        canActivate: [permissionGuard(Permission.FISCAL_LISTAS_VER)]
      },
      {
        path: 'cfdi',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-cfdi.component').then(m => m.ContabilidadCfdiComponent),
        canActivate: [permissionGuard(Permission.FISCAL_CFDI_VER)]
      },
      {
        path: 'facturar',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-facturar.component').then(m => m.ContabilidadFacturarComponent),
        canActivate: [permissionGuard(Permission.FISCAL_FACTURAR_VER)]
      },
      {
        path: 'diagnostico',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-diagnostico.component').then(m => m.ContabilidadDiagnosticoComponent),
        canActivate: [permissionGuard(Permission.FISCAL_FACTURAR_VER)]
      },
      {
        path: 'conciliacion',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-conciliacion.component').then(m => m.ContabilidadConciliacionComponent),
        canActivate: [permissionGuard(Permission.FISCAL_CONCILIACION_VER)]
      },
      {
        path: 'diot',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-diot.component').then(m => m.ContabilidadDiotComponent),
        canActivate: [permissionGuard(Permission.FISCAL_DIOT_VER)]
      },
      {
        path: 'descarga',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-descarga.component').then(m => m.ContabilidadDescargaComponent),
        canActivate: [permissionGuard(Permission.FISCAL_DESCARGA_VER)]
      },
      {
        path: 'materialidad',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-materialidad.component').then(m => m.ContabilidadMaterialidadComponent),
        canActivate: [permissionGuard(Permission.FISCAL_LISTAS_VER)]
      },
      {
        path: 'contabilidad',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-contabilidad.component').then(m => m.ContabilidadContabilidadComponent),
        canActivate: [permissionGuard(Permission.FISCAL_CONTAB_VER)]
      },
      {
        path: 'contpaqi',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-contpaqi.component').then(m => m.ContabilidadContpaqiComponent),
        canActivate: [permissionGuard(Permission.FISCAL_CONTAB_VER)]
      },
      {
        // `[CP.8.33]` El otro sentido del conector: la IDA (egresos de banco → póliza).
        // ⛔ Ruta propia y permiso propio, NO un tab de `/contabilidad/contpaqi`: esa página lee
        // los libros que ContPAQi ya tiene y la gatea `FISCAL_CONTAB_VER`. Colgar el puente ahí
        // lo habría escondido tras el permiso equivocado.
        path: 'contpaqi-puente',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-contpaqi-puente.component').then(m => m.ContabilidadContpaqiPuenteComponent),
        canActivate: [permissionGuard(Permission.FISCAL_CONTPAQI_BRIDGE_VER)]
      },
      {
        path: 'polizas',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-polizas.component').then(m => m.ContabilidadPolizasComponent),
        canActivate: [permissionGuard(Permission.FISCAL_CONTAB_VER)]
      },
      {
        // `[CPA.0]` El semáforo de cierre: qué mes ya está asentado en ContPAQi y cuál no.
        // ⭐ Mismo permiso que Pólizas y ContPAQi — no estrena puerta, así que nadie tiene que
        // repartir nada ni volver a entrar.
        path: 'cierre',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-cierre.component').then(m => m.ContabilidadCierreComponent),
        canActivate: [permissionGuard(Permission.FISCAL_CONTAB_VER)]
      },
      {
        // LC — lo que ContPAQi no tiene atado a ninguna póliza. Es el propósito del módulo:
        // sacar lo que falta en TXT para que contabilidad cierre el trámite.
        path: 'movimientos-no-asociados',
        loadComponent: () => import('./modules/contabilidad/pages/libro-compras/movimientos-no-asociados.component').then(m => m.MovimientosNoAsociadosComponent),
        canActivate: [permissionGuard(Permission.FISCAL_PURCHASE_BOOK_VER)]
      },
      {
        // LC — el libro completo del mes. Solo aplica a un mes que nunca se subió.
        path: 'libro-de-compras',
        loadComponent: () => import('./modules/contabilidad/pages/libro-compras/libro-compras.component').then(m => m.LibroComprasComponent),
        canActivate: [permissionGuard(Permission.FISCAL_PURCHASE_BOOK_VER)]
      },
      {
        path: 'impuestos',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-impuestos.component').then(m => m.ContabilidadImpuestosComponent),
        canActivate: [permissionGuard(Permission.FISCAL_DIOT_VER)]
      },
      {
        path: 'credenciales',
        loadComponent: () => import('./modules/contabilidad/pages/contabilidad-credenciales.component').then(m => m.ContabilidadCredencialesComponent),
        canActivate: [permissionGuard(Permission.FISCAL_CREDENCIALES_GESTIONAR)]
      },
    ]
  },
  // ── Proyecto Compras (Fase RA — ADR-030) ────────────────────────────
  // Reabastecimiento: existencia crítica, punto de reorden, sugerido de compra
  // y requisiciones (HITL). Reusa LayoutComponent; nav por URL prefix.
  {
    path: 'compras',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      // Landing dinámico: aterriza en la primera vista accesible del rol (no fijo a Pedido).
      {
        path: '',
        pathMatch: 'full',
        canActivate: [comprasHomeGuard],
        loadComponent: () => import('./modules/compras/pages/compras-pedido-real.component').then(m => m.ComprasPedidoRealComponent),
      },
      {
        // RA-PRO.17 — Pedido UNIFICADO (demand-driven + requisición + export + stock muerto).
        // Fusiona las 3 vistas previas: pedido(que-toca) + compra-sugerida + existencia-critica.
        path: 'pedido',
        loadComponent: () => import('./modules/compras/pages/compras-pedido-real.component').then(m => m.ComprasPedidoRealComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_PEDIDO_VER)],
        canDeactivate: [unsavedChangesGuard]
      },
      {
        // `[PQ.97]` «En curso»: las luces de la temporada que se está vendiendo y, desde el cierre, su remate. Se abre
        // desde el calendario (?fecha=<id>). Sólo lee: las mismas dos claves que Temporadas (NO REBOTE).
        path: 'temporadas/en-curso',
        loadComponent: () => import('./modules/compras/pages/compras-temporadas-en-curso.component').then(m => m.ComprasTemporadasEnCursoComponent),
        canActivate: [anyPermissionGuard(Permission.COMPRAS_TEMPORADAS_VER, Permission.COMPRAS_TEMPORADAS_GESTIONAR)]
      },
      {
        // `[PQ.94]` Temporadas: el calendario de temporadas (ventana de venta del mayorista) y los
        // productos que la venta propone para cada una; las areas confirman o descartan (D35).
        path: 'temporadas',
        // anyPermissionGuard: el árbol de accesos abre esta ruta con VER o con GESTIONAR, y
        // `landing-guards.spec` (NO REBOTE) exige que la ruta acepte las dos claves.
        loadComponent: () => import('./modules/compras/pages/compras-temporadas.component').then(m => m.ComprasTemporadasComponent),
        canActivate: [anyPermissionGuard(Permission.COMPRAS_TEMPORADAS_VER, Permission.COMPRAS_TEMPORADAS_GESTIONAR)]
      },
      {
        // `[PQ.3.5]` Calendario de compras: a qué proveedor le toca la revisión y dónde (reglas por alcance,
        // estado leído de Kepler). Plan: FASE_PQ_ANEXO_CALENDARIO_COMPRAS §10.6. Las tres claves abren la ruta
        // (NO REBOTE: el árbol de accesos la ofrece con VER, GESTIONAR o CICLO).
        path: 'calendario',
        loadComponent: () => import('./modules/compras/pages/compras-calendario.component').then(m => m.ComprasCalendarioComponent),
        canActivate: [anyPermissionGuard(Permission.COMPRAS_CALENDARIO_VER, Permission.COMPRAS_CALENDARIO_GESTIONAR, Permission.COMPRAS_CALENDARIO_CICLO)]
      },
      {
        // `[PQ.3.8]` Proveedores › Citas: la agenda de reuniones con el proveedor (anexo C §9.1, §10.19). Las dos llaves
        // abren la ruta (NO REBOTE: el árbol de accesos la ofrece con VER o AGENDAR; DC41).
        path: 'citas',
        loadComponent: () => import('./modules/compras/pages/compras-citas.component').then(m => m.ComprasCitasComponent),
        canActivate: [anyPermissionGuard(Permission.COMPRAS_CITAS_VER, Permission.COMPRAS_CITAS_AGENDAR)]
      },
      {
        // `[PQ.3.10]` Proveedores › Acuerdos: lo que se decide en una reunión, con dueño y fecha (anexo C §10.20). Con las
        // llaves de Citas, sin llaves nuevas (DC44): las dos abren la ruta (NO REBOTE). «Mi trabajo» llega con ?de=mios.
        path: 'acuerdos',
        loadComponent: () => import('./modules/compras/pages/compras-acuerdos.component').then(m => m.ComprasAcuerdosComponent),
        canActivate: [anyPermissionGuard(Permission.COMPRAS_CITAS_VER, Permission.COMPRAS_CITAS_AGENDAR)]
      },
      {
        // `[PQ.3.9]` Proveedores › Revisión: a quién le debemos la revisión de negocio del periodo y su ficha (anexo C
        // §10.21). Con las llaves de Citas (las dos abren: NO REBOTE); la periodicidad la guarda la llave del ciclo.
        path: 'revision',
        loadComponent: () => import('./modules/compras/pages/compras-revision.component').then(m => m.ComprasRevisionComponent),
        canActivate: [anyPermissionGuard(Permission.COMPRAS_CITAS_VER, Permission.COMPRAS_CITAS_AGENDAR)]
      },
      { path: 'que-toca', redirectTo: 'pedido', pathMatch: 'full' },
      { path: 'pedido-real', redirectTo: 'pedido', pathMatch: 'full' },        // fusionada en Pedido
      { path: 'existencia-critica', redirectTo: 'pedido', pathMatch: 'full' }, // fusionada en Pedido
      {
        // EXISTENCIA — la MISMA pantalla que /almacen/inventory/existencia, mismo componente y
        // mismo permiso. Acá el comprador ve qué hay antes de decidir qué pedir; el componente
        // vive en modules/almacen porque Almacén es el dueño del censo (igual que /dashboard
        // importa los componentes de logistica/).
        path: 'existencia',
        loadComponent: () => import('./modules/almacen/pages/almacen-existencia.component').then(m => m.AlmacenExistenciaComponent),
        canActivate: [permissionGuard(Permission.EXISTENCIA_VER)]
      },
      {
        // [EX.H2] Consulta históricos: se abre con el botón de Existencia; mismo componente y mismo
        // permiso en los dos proyectos, igual que Existencia.
        path: 'existencia/historico',
        loadComponent: () => import('./modules/almacen/pages/almacen-existencia-historico.component').then(m => m.AlmacenExistenciaHistoricoComponent),
        canActivate: [permissionGuard(Permission.EXISTENCIA_VER)]
      },
      {
        path: 'asistente',
        loadComponent: () => import('./modules/compras/pages/compras-asistente.component').then(m => m.ComprasAsistenteComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_PEDIDO_GESTIONAR)]
      },
      {
        path: 'requisiciones',
        loadComponent: () => import('./modules/compras/pages/compras-requisiciones.component').then(m => m.ComprasRequisicionesComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_REQUISICIONES_VER)]
      },
      {
        path: 'hallazgos',
        loadComponent: () => import('./modules/compras/pages/compras-hallazgos.component').then(m => m.ComprasHallazgosComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_HALLAZGOS_VER)]
      },
      {
        // `[FLT.13]` Faltantes de piso: lo que el mostrador reportó que un cliente pidió y no
        // había. Reusa el permiso de Hallazgos porque es la misma persona (el comprador) la que
        // abre las tres bandejas — mismo criterio que WMS-REC.8 tomó para Reclamos.
        //
        // Es la única señal de demanda que NO sale de un feed: una venta que no ocurrió no deja
        // rastro en el ERP, así que el barrido nocturno de Hallazgos nunca la puede ver.
        path: 'faltantes',
        loadComponent: () => import('./modules/compras/pages/compras-faltantes.component').then(m => m.ComprasFaltantesComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_HALLAZGOS_VER)]
      },
      {
        // WMS-REC.8 — reclamos de faltantes de recepción (ADR-053). Reusa el permiso de
        // Hallazgos: es la misma persona (el comprador) la que abre las dos bandejas, así
        // que no se agrega un permiso nuevo (ni su backfill ni su re-login).
        path: 'reclamos',
        loadComponent: () => import('./modules/compras/pages/compras-reclamos.component').then(m => m.ComprasReclamosComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_HALLAZGOS_VER)]
      },
      {
        // RA-PRO.45 — la vista inversa del "En camino" del Pedido: las OCs de Kepler que quedaron
        // abiertas. Mismo permiso que Pedido porque es la otra cara del mismo dato.
        path: 'oc-abiertas',
        loadComponent: () => import('./modules/compras/pages/compras-oc-abiertas.component').then(m => m.ComprasOcAbiertasComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_PEDIDO_VER)]
      },
      {
        // `[PQ.151]` Emparejar una factura del proveedor con sus OC (anexo P §4b). Se abre desde el detalle de una OC
        // abierta, porque la factura no dice a qué sucursal va. Llave propia, sin repartir (Edgar); salir con cambios
        // sin guardar pregunta. Antes de `:id` para que «emparejar» no se lea como un id.
        path: 'avisos-entrega/emparejar',
        loadComponent: () => import('./modules/compras/pages/compras-aviso-entrega.component').then(m => m.ComprasAvisoEntregaComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_AVISO_ENTREGA)],
        canDeactivate: [unsavedChangesGuard]
      },
      {
        // `[PQ.112.5]` N2 — el apartado «Vale de entrada»: las facturas del SAT que esperan su vale (abre en Padre
        // Hidalgo, DN4) y los avisos confirmados. La llave del aviso (DN2).
        path: 'vale-entrada',
        loadComponent: () => import('./modules/compras/pages/compras-vale-entrada.component').then(m => m.ComprasValeEntradaComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_AVISO_ENTREGA)],
        data: { vista: 'pendientes' }
      },
      {
        // `[PQ.112.5]` N2.4 — una factura en preguntas: sólo las dudas, con botones, y al final el vale. Salir con
        // respuestas sin confirmar pregunta. La tabla completa sigue en `avisos-entrega/emparejar`.
        path: 'vale-entrada/registrar',
        loadComponent: () => import('./modules/compras/pages/compras-vale-preguntas.component').then(m => m.ComprasValePreguntasComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_AVISO_ENTREGA)],
        canDeactivate: [unsavedChangesGuard]
      },
      {
        path: 'vale-entrada/confirmadas',
        loadComponent: () => import('./modules/compras/pages/compras-vale-entrada.component').then(m => m.ComprasValeEntradaComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_AVISO_ENTREGA)],
        data: { vista: 'confirmadas' }
      },
      {
        // `[PQ.151]` Un aviso de entrega ya confirmado (o cancelado), con lo que se decidió de cada concepto.
        path: 'avisos-entrega/:id',
        loadComponent: () => import('./modules/compras/pages/compras-aviso-entrega.component').then(m => m.ComprasAvisoEntregaComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_AVISO_ENTREGA)]
      },
      {
        // [PQ.20] Interruptor de la escritura a Kepler, sin desplegar. Cambiarlo pide COMPRAS_KEPLER_ESCRITURA.
        path: 'kepler-escritura',
        loadComponent: () => import('./modules/compras/pages/compras-kepler-escritura.component').then(m => m.ComprasKeplerEscrituraComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_REQUISICIONES_VER)]
      },
      {
        // [CAT.1] El catálogo se muda de Ventas (/comercial/products) a Compras: quien lo mantiene
        // es el comprador (da de alta el producto, negocia el costo y captura el precio en Kepler).
        // Adentro trae su pestaña de códigos de barras repetidos (CATALOGO_TABS).
        path: 'catalogo',
        loadComponent: () => import('./modules/compras/pages/compras-catalogo.component').then(m => m.ComprasCatalogoComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PRODUCTS_VER)]
      },
      {
        // [CAT-OPS.1] Centro operativo. Las rutas usan el mismo cascarón mientras cada bandeja
        // recibe sus datos y reglas de negocio en entregas posteriores.
        path: 'catalogo/resumen',
        loadComponent: () => import('./modules/compras/pages/compras-catalogo-apartado.component').then(m => m.ComprasCatalogoApartadoComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PRODUCTS_VER)],
        data: { catalogoApartado: 'resumen' }
      },
      {
        path: 'catalogo/solicitudes',
        loadComponent: () => import('./modules/compras/pages/compras-catalogo-apartado.component').then(m => m.ComprasCatalogoApartadoComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PRODUCTS_VER)],
        data: { catalogoApartado: 'solicitudes' }
      },
      {
        path: 'catalogo/incidencias',
        loadComponent: () => import('./modules/compras/pages/compras-catalogo-apartado.component').then(m => m.ComprasCatalogoApartadoComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PRODUCTS_VER)],
        data: { catalogoApartado: 'incidencias' }
      },
      {
        // [CAT-COSTO.4] Costos deja de ser cascarón: Etapa 1, costo estándar entre sucursales.
        // Permiso del costo estándar, no el del catálogo: el costo es dato sensible (decisión de Compras).
        path: 'catalogo/costos',
        loadComponent: () => import('./modules/compras/pages/compras-catalogo-costos.component').then(m => m.ComprasCatalogoCostosComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_COSTO_ESTANDAR_VER)]
      },
      {
        // Las listas recibidas de proveedores viven separadas del flujo que aplica cambios al ERP.
        path: 'catalogo/listas-precios',
        loadComponent: () => import('./modules/compras/pages/compras-catalogo-apartado.component').then(m => m.ComprasCatalogoApartadoComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PRODUCTS_VER)],
        data: { catalogoApartado: 'listas-precios' }
      },
      {
        // [NP.7.L.3b] Catálogo digital › Por revisar: lo que levantó el personal, para publicar, pedir otra
        // foto o descartar. Clave propia: quien levanta no publica.
        path: 'catalogo/digital',
        loadComponent: () => import('./modules/compras/pages/compras-catalogo-digital.component').then(m => m.ComprasCatalogoDigitalComponent),
        canActivate: [permissionGuard(Permission.CATALOGO_FICHAS_REVISAR)]
      },
      {
        // [CPK.1.4] Cambios de costo y precio: lo que espera decisión y lo aprobado para capturarlo en el Concentrador.
        // La abre quien propone o quien aprueba: las dos claves son actos, y cualquiera de las dos ve la bandeja.
        path: 'catalogo/cambios',
        loadComponent: () => import('./modules/compras/pages/compras-cambios-precio.component').then(m => m.ComprasCambiosPrecioComponent),
        canActivate: [anyPermissionGuard(Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR)]
      },
      {
        // [CPK.1.9.5] Lo que conviene corregir: una unidad más barata suelta que por la mayor, o un costo nuevo que dejó el precio sin redondear.
        path: 'catalogo/cambios/por-revisar',
        loadComponent: () => import('./modules/compras/pages/compras-precios-por-revisar.component').then(m => m.ComprasPreciosPorRevisarComponent),
        canActivate: [anyPermissionGuard(Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR)]
      },
      {
        // [CPK.1.4] Proponer un cambio de costo o precio: sólo quien propone (quien sólo aprueba no captura).
        path: 'catalogo/cambios/nuevo',
        loadComponent: () => import('./modules/compras/pages/compras-cambio-precio-nuevo.component').then(m => m.ComprasCambioPrecioNuevoComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PRICE_CHANGE_PROPONER)],
        // Lo tecleado no se pierde al navegar: la captura dice si tiene un cambio sin proponer.
        canDeactivate: [unsavedChangesGuard]
      },
      {
        // [NP.22] Productos nuevos se unio a Productos (decision de David, 2026-11-04): «Mostrar › Productos nuevos».
        // La ruta vieja NO se rompe: marcadores y enlaces aterrizan en la lista con el filtro puesto, conservando lo
        // demas de la URL (p. ej. ?resultado=sacar). El permiso lo pide la ruta destino (el mismo del catalogo).
        path: 'catalogo/nuevos',
        redirectTo: ({ queryParams, fragment }) =>
          inject(Router).createUrlTree(['/compras/catalogo'], { queryParams: { ...queryParams, mostrar: 'nuevos' }, fragment: fragment ?? undefined }),
      },
      {
        // [CAT-PRECIO.1]/[CAT-PRECIO.5] Mantenimiento: la ficha que no coincide entre sucursales y
        // lo que está sin clasificar. Mismo permiso que el catálogo: es lectura de la misma ficha.
        path: 'catalogo/mantenimiento',
        loadComponent: () => import('./modules/compras/pages/compras-catalogo-mantenimiento.component').then(m => m.ComprasCatalogoMantenimientoComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PRODUCTS_VER)]
      },
      {
        // [CAT-PRECIO.2] El catálogo de precios de una sucursal, con la historia de cada precio.
        path: 'catalogo/precios',
        loadComponent: () => import('./modules/compras/pages/compras-catalogo-precios.component').then(m => m.ComprasCatalogoPreciosComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PRODUCTS_VER)]
      },
      {
        path: 'catalogo/codigos',
        loadComponent: () => import('./modules/compras/pages/compras-catalogo-codigos.component').then(m => m.ComprasCatalogoCodigosComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PRODUCTS_VER)]
      },
      {
        // [MOS.2] Lo que se escaneó en el mostrador y Kepler no tiene en esa sucursal. Sale solo de
        // la lista cuando lo dan de alta en Kepler. Mismo permiso que su endpoint.
        path: 'catalogo/no-registrados',
        loadComponent: () => import('./modules/compras/pages/compras-catalogo-no-registrados.component').then(m => m.ComprasCatalogoNoRegistradosComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PRODUCTS_VER)]
      },
      {
        // [CAT.7] El reporte imprimible de precios por proveedor. Mismo permiso que el resto del
        // catálogo: es el mismo dato, mirado para llevárselo en papel a la negociación.
        path: 'catalogo/reporte',
        loadComponent: () => import('./modules/compras/pages/compras-catalogo-reporte.component').then(m => m.ComprasCatalogoReporteComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PRODUCTS_VER)]
      },
      {
        path: 'proveedores',
        loadComponent: () => import('./modules/compras/pages/compras-proveedores.component').then(m => m.ComprasProveedoresComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_PROVEEDORES_VER)]
      },
      {
        // Fase TP (ADR-064) — la cuenta por pagar a proveedor que alimenta el Calendario de
        // Pagos. La página y el backend existían desde TP; faltaba la ruta.
        path: 'obligaciones',
        loadComponent: () => import('./modules/compras/pages/compras-obligaciones.component').then(m => m.ComprasObligacionesComponent),
        // [RE.32] Finanzas entra a confirmar lo que Compras le entregó (sólo ve la pestaña Entregas).
        canActivate: [anyPermissionGuard(Permission.COMPRAS_OBLIGACIONES_VER, Permission.FINANCE_PAYMENTS_GESTIONAR)]
      },
      {
        // `[PGP.123]` La puerta de Compras a Anticipos: la MISMA pantalla que `/finanzas/anticipos`
        // (una interfaz por flujo), con las pestañas de Pago a proveedor. Sin ella, «Pedir anticipo»
        // sólo le llegaba a Coordinación de Compras: el resto de Compras no tiene FINANCE_PAYMENTS_VER.
        path: 'anticipos',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-anticipos.component').then(m => m.FinanzasAnticiposComponent),
        data: { puerta: 'compras' },
        canActivate: [permissionGuard(Permission.COMPRAS_OBLIGACIONES_VER)]
      },
      {
        // `[PGP.144]` La puerta de Compras al embudo de sus anticipos solicitados: la MISMA pantalla que
        // `/finanzas/anticipos-solicitados`, con las pestañas de Pago a proveedor (8 de Compras no entran a Pagos).
        path: 'anticipos-solicitados',
        loadComponent: () => import('./modules/finanzas/pages/finanzas-anticipos-solicitados.component').then(m => m.FinanzasAnticiposSolicitadosComponent),
        data: { puerta: 'compras' },
        canActivate: [permissionGuard(Permission.COMPRAS_OBLIGACIONES_VER)]
      },
      {
        path: 'red',
        loadComponent: () => import('./modules/compras/pages/compras-red.component').then(m => m.ComprasRedComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_RED_VER)]
      },
      {
        // RE.13.1 — "Mis pendientes": la worklist del capturista de sucursal (scopeada por
        // alcance, lo más viejo primero, con cámara). Es la puerta del proceso.
        //
        // RE.16.9 — pide GESTIONAR, no VER: acá TODO lo que se puede hacer (OCR, adjuntar,
        // lote) exige GESTIONAR en el backend. Con VER a secas la pantalla se abría entera y
        // el 403 llegaba recién al soltar el PDF. `direccion` ya está en ese caso hoy
        // (VER sí, GESTIONAR no). El que sólo observa entra por el Centro de control.
        path: 'entradas',
        loadComponent: () => import('./modules/compras/pages/compras-entradas-pendientes.component').then(m => m.ComprasEntradasPendientesComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_ENTRADAS_GESTIONAR)],
        // RE.17.2 — la bandeja de PDFs ya leídos por OCR no vive en el servidor hasta que se
        // envía: salir sin avisar tira el trabajo (y las llamadas de visión ya pagadas).
        canDeactivate: [unsavedChangesGuard]
      },
      {
        // RE.3 — el calendario de pago. Permiso de LECTURA de entradas: es una vista derivada
        // del vencimiento que ya trae la orden, no una operación sobre dinero.
        path: 'vencimientos',
        loadComponent: () => import('./modules/compras/pages/compras-vencimientos.component').then(m => m.ComprasVencimientosComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_ENTRADAS_VER)]
      },

      // ── RE.16 — Centro de control: lo que el administrador OBSERVA, en 4 pestañas ────────
      // Antes eran items de sidebar sueltos y se leían como módulos distintos. Las rutas
      // viejas quedan como redirect: hay links pegados en chats y en Compras 360.
      {
        // RE.16.2 — cobertura por sucursal + quién tiene permiso de subir en cada una.
        path: 'entradas/control',
        loadComponent: () => import('./modules/compras/pages/compras-entradas-control.component').then(m => m.ComprasEntradasControlComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_ENTRADAS_VER)]
      },
      {
        // CC ext — la vista completa (auditoría por línea + conciliación + validación). Es el
        // único camino "tengo el papel y no sé de qué entrada es", por eso sigue viva.
        path: 'entradas/control/ordenes',
        loadComponent: () => import('./modules/compras/pages/compras-entradas.component').then(m => m.ComprasEntradasComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_ENTRADAS_VER)]
      },
      {
        // RE.20.1 — la MISMA pantalla con el otro lente. `Compras 360` era un componente aparte
        // (1,059 líneas), con su propio endpoint, su propio detalle y su propia paginación
        // **sobre la misma entidad**: una fila por orden de entrada. No era solape de datos —
        // era la misma fila con dos preguntas, y nadie sabía cuál de las dos abrir. Tanto que
        // la otra ya se había construido adentro un lente de "cumplimiento".
        //
        // Absorbe ÉSTA y no al revés por dos razones medidas (2026-08-29):
        //   1. `COMPRAS_360_VER` ⊂ `COMPRAS_ENTRADAS_VER` — todo rol con 360 tiene ENT_VER, y
        //      `auxiliar_tienda` (4 personas) tiene ENT_VER SIN 360. Fusionar hacia 360 los
        //      dejaba afuera; hacia acá no pierde nadie.
        //   2. Acá viven las escrituras (adjuntar/validar/devolver/descartar, 3 permisos), el
        //      alcance, el carril y la conciliación por línea RE.11. Mover columnas hacia
        //      adentro es aditivo; mover escrituras hacia afuera es riesgoso.
        //
        // Ruta propia y no un `?lente=` a secas para que el sidebar no marque dos items a la vez.
        //
        // `[RE.47]` Se llamaba «Costo por compra» y ya no era eso: desde RE.35.5 abre en la
        // bandeja «Por revisar» — la cola donde se valida la factura antes de entregarla a
        // Finanzas. El nombre sale del estado (Por revisar → Revisión). El costo neto por compra
        // sigue en sus columnas (Ajuste, Neto); el análisis de costo vive en «Costo por proveedor».
        path: 'revision-facturas',
        loadComponent: () => import('./modules/compras/pages/compras-entradas.component').then(m => m.ComprasEntradasComponent),
        data: { lente: 'dinero' },
        canActivate: [permissionGuard(Permission.COMPRAS_ENTRADAS_VER)]
      },
      // Los nombres viejos siguen vivos como redirect: hay links pegados en chats y en el detalle
      // de otras pantallas. Misma regla que los redirects de RE.16.
      { path: 'costo-por-compra', redirectTo: 'revision-facturas', pathMatch: 'full' },
      { path: 'compras-360', redirectTo: 'revision-facturas', pathMatch: 'full' },
      {
        // RE.14 — la misma recepción capturada dos veces (sucursal + oficinas 9.95). Ver el par y
        // dictaminar los dudosos. Se entra con VER; los botones piden VALIDAR (mueve el conteo).
        path: 'entradas/control/gemelas',
        loadComponent: () => import('./modules/compras/pages/compras-entradas-gemelas.component').then(m => m.ComprasEntradasGemelasComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_ENTRADAS_VER)]
      },
      {
        // [RE.35.3] Entradas sin orden de compra por quién las capturó en Kepler (sólo lectura).
        path: 'entradas/control/sin-oc',
        loadComponent: () => import('./modules/compras/pages/compras-entradas-sin-oc.component').then(m => m.ComprasEntradasSinOcComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_ENTRADAS_VER)]
      },
      {
        // RE.16.3 — parámetros del proceso (arranque, tolerancia, los dos SLA, tope de lote).
        // VALIDAR y no VER: mover la fecha de arranque cambia el tablero de toda la red.
        path: 'entradas/control/ajustes',
        loadComponent: () => import('./modules/compras/pages/compras-entradas-ajustes.component').then(m => m.ComprasEntradasAjustesComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_ENTRADAS_VALIDAR)],
        // RE.17.2 — mover el arranque o el SLA recalcula el tablero de las 9 sucursales; la
        // pantalla ya decía "hay cambios sin guardar" y después te dejaba salir en silencio.
        canDeactivate: [unsavedChangesGuard]
      },

      // Rutas viejas → su lugar nuevo. `lote` desaparece como pantalla: soltar N PDFs en la
      // tabla de pendientes ES el lote (una pantalla menos que aprender).
      { path: 'entradas/lote', redirectTo: 'entradas', pathMatch: 'full' },
      { path: 'entradas/todas', redirectTo: 'entradas/control/ordenes', pathMatch: 'full' },
      { path: 'entradas/gemelas', redirectTo: 'entradas/control/gemelas', pathMatch: 'full' },
      // `[RE.24]` La cabina de revisión sale de uso (decisión de Edgar, 2026-09-02). Validar y
      // rechazar ya viven en la lista de órdenes, que además es la pantalla donde se llega
      // buscando un folio. Se redirige y NO se borra: el componente queda en el repo, y una
      // ruta muerta que tira 404 es peor que una que lleva a donde sí se trabaja (hay links
      // guardados y el Centro de control apuntaba acá). Angular conserva los query params, así
      // que el `?suc=30` con el que llegaba desde Cobertura sigue filtrando.
      { path: 'entradas/revision', redirectTo: 'entradas/control/ordenes', pathMatch: 'full' },
      {
        // RE.10 — descuentos/apoyos + facturas duplicadas (ajustes de compra X-D-40/55).
        path: 'descuentos',
        loadComponent: () => import('./modules/compras/pages/compras-descuentos.component').then(m => m.ComprasDescuentosComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_DESCUENTOS_VER)]
      },
      {
        // CXP.4 — Costo neto (landed cost) por proveedor: compras − descuento efectivo.
        path: 'costo-neto',
        loadComponent: () => import('./modules/compras/pages/compras-costo-neto.component').then(m => m.ComprasCostoNetoComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_COSTO_NETO_VER)]
      },
      {
        // [CE.6] Costo estándar del catálogo de Kepler (el que fija el precio) contra el costo
        // de reposición del ERP. Sólo lectura: se corrige en Kepler, que es el SoR del catálogo.
        // Recableada: el componente y su servicio vienen en ESTE commit.
        path: 'costo-estandar',
        loadComponent: () => import('./modules/compras/pages/compras-costo-estandar.component').then(m => m.ComprasCostoEstandarComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_COSTO_ESTANDAR_VER)]
      },
      {
        // CXP.7 — "Cuadre y deuda por proveedor" SE MUDÓ a Finanzas (CxP/Tesorería). Redirects
        // para bookmarks/links viejos de Compras.
        path: 'cuadre-proveedor',
        redirectTo: '/finanzas/cuadre-proveedor',
        pathMatch: 'full',
      },
      {
        path: 'deuda-contpaqi',
        redirectTo: '/finanzas/cuadre-proveedor',
        pathMatch: 'full',
      },
      {
        path: 'categorias',
        loadComponent: () => import('./modules/compras/pages/compras-categorias.component').then(m => m.ComprasCategoriasComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_CATEGORIAS_VER)]
      },
      {
        path: 'requisiciones/:id',
        loadComponent: () => import('./modules/compras/pages/compras-requisicion-detalle.component').then(m => m.ComprasRequisicionDetalleComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_REQUISICIONES_VER)]
      },
      {
        path: 'ordenes',
        loadComponent: () => import('./modules/compras/pages/compras-ordenes.component').then(m => m.ComprasOrdenesComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_ORDENES_VER)]
      },
      {
        path: 'ordenes/:id',
        loadComponent: () => import('./modules/compras/pages/compras-orden-detalle.component').then(m => m.ComprasOrdenDetalleComponent),
        canActivate: [permissionGuard(Permission.COMPRAS_ORDENES_VER)]
      },
    ]
  },
  // ── Proyecto Almacén ────────────────────────────────────────────────
  // Existencias, conteo físico (ciego/doble), FEFO, ABC/cíclico, pasillos.
  // Operación de almacén, no de venta. Reusa permisos COMMERCIAL_INVENTORY_*.
  {
    path: 'almacen',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      // Landing dinámico: primera superficie accesible del rol (guard → UrlTree).
      {
        path: '',
        pathMatch: 'full',
        canActivate: [almacenHomeGuard],
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory.component').then(m => m.ComercialInventoryComponent),
      },
      // ── Pantallas de FOCO (handheld) — Fase WMS.1 ─────────────────────
      // Cuelgan FUERA del shell de área a propósito: NO llevan barra de tabs.
      // Una barra acá invita al operario a irse a otra pantalla a media tarima
      // (el conteo además tiene `countFocusGuard` en canDeactivate). Van ANTES
      // del shell porque el router matchea en orden y el shell tiene path ''.
      {
        // Fase I.2 — página del contador (handheld, conteo ciego)
        path: 'inventory/count',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-count.component').then(m => m.ComercialInventoryCountComponent),
        // `[IC.27]` La clave CONTAR o estar asignado al folio: el equipo se arma con gente de
        // otras sucursales y de oficinas (90 promotoras activas, ninguna con la clave).
        canActivate: [contarInventarioGuard],
        canDeactivate: [countFocusGuard]
      },
      {
        /**
         * ⭐ `[ICR.13+13.O6.C3]` **«Recontar»**: el teléfono del recontador de fuera y del supervisor del folio
         * (tercer conteo) en un inventario 13+13. Pantalla de foco, fuera del shell, por la misma razón que el conteo.
         * Sin guard propio a propósito: la llave es la asignación en el folio y la decide el servidor
         * (`GET trece/mios`, `ContarOAsignadoGuard`); la pantalla dice por qué cuando no hay folio, en vez de
         * mandar a «sin acceso» a quien sólo falta agregar al equipo.
         */
        path: 'inventory/recuento',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-recuento.component').then(m => m.ComercialInventoryRecuentoComponent),
        // `[ICR.R4c]` (D39) Salir con una respuesta sin enviar (o con algo escrito) se confirma, con el texto de la pantalla.
        canDeactivate: [unsavedChangesGuard],
      },
      {
        /**
         * ⭐ `[ICR.SEG.4]` **«Buscar y recontar»**: el teléfono de la sucursal en el seguimiento del inventario. Pantalla de
         * foco, fuera del shell, como Recontar. Sin guard propio: la llave es la tarea que Prevención designó y la decide el
         * servidor (`GET follow-up-tasks/mine` sólo devuelve las de quien pregunta).
         * `[ICR.SEG.14]` Desde el recorrido (DS13–DS15) se cuenta por lugar: toda la tienda, luego la bodega, pasillo por
         * pasillo (`GET follow-up-tasks/mine/route`).
         */
        path: 'inventory/seguimiento',
        loadComponent: () => import('./modules/almacen/pages/almacen-seguimiento-recorrido.component').then(m => m.AlmacenSeguimientoRecorridoComponent),
      },
      {
        // `[CE.2.2]` La estación vieja de un vale se retiró (Anexo CE, D5): cerraba vales sin pedir
        // una sola fecha. El vale se trabaja en el Andén; la URL vieja queda viva como redirect.
        path: 'inventory/recepcion-sesiones/:id',
        redirectTo: '/almacen/entradas',
      },
      {
        /**
         * `[RD.45]` **Contar un camión** — pantalla de FOCO: el producto en grande, «Igual» o
         * «Difiere», y seguir. Va acá arriba, fuera del shell de áreas, por la misma razón que
         * el conteo de almacén: una barra de tabs invita a irse a otra pantalla a mitad del
         * camión, y el avance de un conteo a medias no se recupera solo.
         *
         * Permiso `COMMERCIAL_ROUTE_COUNT_REGISTRAR` y no un `*_VER`: esta pantalla **escribe**,
         * y lo que escribe RESETEA el saldo publicado de la ruta.
         */
        path: 'rutas/contar/:ruta',
        loadComponent: () => import('./modules/almacen/pages/almacen-rutas-contar.component').then(m => m.AlmacenRutasContarComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ROUTE_COUNT_REGISTRAR)]
      },
      {
        /**
         * `[GP.3b]` **Surtir desde el celular** — pantalla de FOCO: "Tomar siguiente", marcar renglón
         * por renglón y cerrar. Fuera del shell por la misma razón que contar un camión: una barra
         * de tabs invita a irse a mitad del surtido.
         *
         * `COMMERCIAL_PICKING_GESTIONAR` y no `*_VER`: tomar trabajo ARRANCA la ola y cada toque
         * escribe lo levantado. Lo tienen los 6 almacenistas desde `[VEC.0]`.
         */
        path: 'surtir',
        loadComponent: () => import('./modules/almacen/pages/almacen-surtir.component').then(m => m.AlmacenSurtirComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PICKING_GESTIONAR)]
      },
      {
        /**
         * `[MCP.3.6]` **Surtir la ruta de un vendedor como un pedido global** (Recolectar → Repartir).
         * Se entra desde la tarjeta de la ruta en Surtir › Sucursal. Ruta propia para que una recarga
         * del celular regrese aquí. Mismo permiso que Surtir: arrancar y cerrar escriben.
         */
        path: 'surtir/ruta/:id',
        loadComponent: () => import('./modules/almacen/pages/almacen-surtir-ruta.component').then(m => m.AlmacenSurtirRutaComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PICKING_GESTIONAR)]
      },
      {
        /**
         * `[GP.RF.32]` **Retirada** (decisión de Edgar, 2026-11-17): la preventa se surte en Surtir ›
         * Sucursal. Quien surte llega ahí con su `?pedido=`; quien sólo la ve, al Tablero filtrado por
         * preventa. La dirección sigue viva por los enlaces viejos (la campana, la bandeja de pendientes).
         */
        path: 'surtir-preventa',
        redirectTo: aSurtirPreventa
      },
      {
        /**
         * `[MCP.3.8]` **Clientes nuevos por dar de alta en Kepler**: los que dio de alta el vendedor,
         * con sus pedidos, para teclear su clave de Kepler y ligarlos. Mismos permisos del surtido:
         * ver = `_VER`, ligar = `_GESTIONAR` (lo exige el servidor). Se llega desde el aviso de Surtir.
         */
        path: 'clientes-nuevos',
        loadComponent: () => import('./modules/almacen/pages/almacen-clientes-nuevos.component').then(m => m.AlmacenClientesNuevosComponent),
        canActivate: [anyPermissionGuard(Permission.COMMERCIAL_PICKING_VER, Permission.COMMERCIAL_PICKING_GESTIONAR)]
      },
      {
        /**
         * `[GP.4]` **Checar** desde el celular o handheld — pantalla de FOCO, igual que Surtir: sin
         * barra de tabs para no invitar a irse a mitad del pedido. Clave propia
         * `ALMACEN_CHECADO_GESTIONAR` (rol `checador` + `almacenista`).
         */
        path: 'checar',
        loadComponent: () => import('./modules/almacen/pages/almacen-checar.component').then(m => m.AlmacenChecarComponent),
        canActivate: [permissionGuard(Permission.ALMACEN_CHECADO_GESTIONAR)]
      },
      {
        // `[GP.15]` **Embarque**: cargar la unidad escaneando cada bulto (tipo piso). Clave propia ALMACEN_EMBARQUE_GESTIONAR.
        path: 'embarque',
        loadComponent: () => import('./modules/almacen/pages/almacen-embarque.component').then(m => m.AlmacenEmbarqueComponent),
        canActivate: [permissionGuard(Permission.ALMACEN_EMBARQUE_GESTIONAR)]
      },
      {
        // `[GP.16]` **Por regresar**: la devolución de un pedido que Kepler canceló a medio camino (tipo bandeja).
        // Misma clave que Embarque: quien embarca es quien regresa lo que ya no sale.
        path: 'por-regresar',
        loadComponent: () => import('./modules/almacen/pages/almacen-por-regresar.component').then(m => m.AlmacenPorRegresarComponent),
        canActivate: [permissionGuard(Permission.ALMACEN_EMBARQUE_GESTIONAR)]
      },
      {
        // WMS-BI.1 — detalle de UN documento, abierto en pestaña nueva desde Análisis BI.
        // Foco: sin barra de tabs. Ruta propia (no /almacen/movimientos) — ver el comentario
        // en AlmacenAnalisisBiComponent.openDocument().
        path: 'analisis-bi/documento',
        loadComponent: () => import('./modules/almacen/pages/almacen-bi-documento.component').then(m => m.AlmacenBiDocumentoComponent),
        canActivate: [permissionGuard(Permission.ALMACEN_BI_VER)]
      },
      {
        // WMS-REC — **Entradas** (antes «Andén de Entrada»; renombrado el 2026-12-16): las dos
        // puertas (cotejo+acceso, y fechado+acomodo) en una sola pasada junto al camión, y desde
        // [PQ.112.13] recibir contra la OC. Reemplaza el recorrido de 4 pantallas: 79 toques por
        // vale de 5 líneas → 24. Pantalla de foco: no lleva barra de tabs.
        path: 'entradas',
        loadComponent: () => import('./modules/almacen/anden/anden.component').then(m => m.AndenComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_INVENTORY_RECIBIR)]
      },
      {
        // [SDB.1] Salidas de bodega: registrar lo que sale de la bodega hacia el piso (foco, teléfono).
        path: 'salidas-bodega',
        loadComponent: () => import('./modules/almacen/pages/salidas-de-bodega.component').then(m => m.SalidasDeBodegaComponent),
        canActivate: [permissionGuard(Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR)]
      },
      {
        // [SDB.1] Lo que salió de la bodega en el día, para el gerente y el almacenista (foco).
        path: 'salidas-bodega/dia',
        loadComponent: () => import('./modules/almacen/pages/salidas-de-bodega-dia.component').then(m => m.SalidasDeBodegaDiaComponent),
        canActivate: [anyPermissionGuard(Permission.ALMACEN_SALIDAS_BODEGA_VER, Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR)]
      },
      {
        // DM — Diario de movimientos (mejora del reporte Kepler): entradas/salidas agregadas + drill por folio.
        // También es superficie de auditoría/prevención → accesible con RECONCILIATION_VER.
        //
        // ⛔ INTOCABLE (decisión del equipo, 2026-08-31): queda como estaba —
        // item propio de sidebar, FUERA del shell de áreas y por lo tanto SIN
        // barra de tabs. No moverlo a un área en refactors futuros.
        path: 'movimientos',
        loadComponent: () => import('./modules/almacen/pages/almacen-movimientos.component').then(m => m.AlmacenMovimientosComponent),
        canActivate: [anyPermissionGuard(Permission.COMMERCIAL_MOVEMENTS_VER, Permission.RECONCILIATION_VER)]
      },
      {
        // [MX.3.2] Incidencias de movimientos: sólo lo que el motor no pudo dar por bueno (el Diario queda
        // como reportería). Ruta hermana y no hija de /almacen/movimientos: el item del Diario se activa por
        // prefijo y se encenderían los dos. Mismo permiso que el Diario mientras llega el propio (MX.2.5).
        path: 'incidencias',
        loadComponent: () => import('./modules/almacen/pages/almacen-incidencias.component').then(m => m.AlmacenIncidenciasComponent),
        canActivate: [anyPermissionGuard(Permission.COMMERCIAL_MOVEMENTS_VER, Permission.RECONCILIATION_VER)]
      },
      {
        // La dirección vieja del Andén (renombrado «Entradas» el 2026-12-16) sigue viva: está en
        // marcadores, en la PC del andén y en avisos ya enviados. Misma llave que el destino
        // (COMMERCIAL_INVENTORY_RECIBIR), así que no deja a nadie sin puerta.
        path: 'anden',
        redirectTo: '/almacen/entradas',
        pathMatch: 'full',
      },
      {
        /**
         * `[SM.9]` El Supervisor de Movimientos (SM.4) se fue a `/finanzas/cuadre`: su
         * permiso siempre fue `RECONCILIATION_*` —dominio propio, ADR-029— y lo que
         * cuadra es dinero (arqueo ciego contra corte de caja) con una pata en inventario.
         * Queda el redirect porque la URL vieja está viva en las alertas WS ya enviadas
         * y en el marcador de quien la abría a diario.
         * ⚠️ Va ANTES del shell de áreas, no adentro: el shell pinta la barra de tabs de
         * almacén, y esta URL ya no es de almacén.
         */
        path: 'cuadre',
        redirectTo: '/finanzas/cuadre',
        pathMatch: 'full'
      },
      // ── Áreas con barra de tabs — Fase WMS.1 ──────────────────────────
      // Padre con `path: ''`: las URLs de los hijos NO cambian, así que los
      // deep-links y los redirects viejos (`/comercial/inventory/**`) siguen
      // valiendo. La barra `liquid` se pinta UNA sola vez en el shell, en vez
      // de repetir `<app-page-tabs>` en los ~19 componentes. El mapa
      // área → tabs vive en `modules/almacen/almacen-tabs.ts`.
      // Va AL FINAL: un padre con path vacío matchea cualquier URL restante.
      {
        path: '',
        loadComponent: () => import('./modules/almacen/almacen-area-shell.component').then(m => m.AlmacenAreaShellComponent),
        children: [
      {
        // AUTOABASTO (Fase AB) — la mesa del almacenista y del encargado. Sirve los MISMOS
        // números que /compras/pedido (mismo CommercialReplenishmentService) para la OTRA
        // audiencia, con llave propia: `almacenista` tiene COMPRAS_PEDIDO_VER en `false`
        // explícito y por eso no alcanza la pantalla del comprador. Hoy sólo LEE; solicitar y
        // autorizar entran en el PR siguiente de la fase.
        path: 'autoabasto',
        loadComponent: () => import('./modules/almacen/pages/almacen-autoabasto.component').then(m => m.AlmacenAutoabastoComponent),
        // `anyPermissionGuard` y no `permissionGuard(VER)`: quien PREPARA solicitudes tiene que
        // poder abrir la mesa. Con sólo VER en la puerta, `AUTOABASTO_SOLICITAR` queda como
        // candidato de aterrizaje que rebota — el defecto "manage sin view" que SN.4 ya arrastra
        // veinte veces como deuda declarada. Acá no se declara: se evita.
        canActivate: [anyPermissionGuard(Permission.AUTOABASTO_VER, Permission.AUTOABASTO_SOLICITAR)]
      },
      {
        // [AB.46] Pendientes de sucursal se volvió módulo propio (`/sucursal`). La ruta vieja se queda
        // como redirección: un marcador o un enlace viejo no puede terminar en 404.
        path: 'pendientes',
        redirectTo: '/sucursal/pendientes',
        pathMatch: 'full'
      },
      {
        // [AB.39] «Mi pedido» y la mesa son UNA pantalla desde el 2026-10-26 (eran la misma cuenta
        // pintada dos veces). La ruta vieja se queda como redirección: un marcador o un enlace viejo
        // no puede terminar en 404.
        path: 'autoabasto/pedido',
        redirectTo: '/almacen/autoabasto',
        pathMatch: 'full'
      },
      {
        // Análisis BI — espacio de indicadores cruzados del almacén. Arranca SIN indicadores
        // publicados a propósito: ver el doc del componente.
        path: 'analisis-bi',
        loadComponent: () => import('./modules/almacen/pages/almacen-analisis-bi.component').then(m => m.AlmacenAnalisisBiComponent),
        canActivate: [permissionGuard(Permission.ALMACEN_BI_VER)]
      },
      {
        // [UB.3] Asignación por producto y presentación (Fase UB, ADR-090).
        path: 'ubicaciones/asignacion',
        loadComponent: () => import('./modules/almacen/pages/almacen-ubicaciones-asignacion.component').then(m => m.AlmacenUbicacionesAsignacionComponent),
        canActivate: [anyPermissionGuard(Permission.ALMACEN_UBICACIONES_VER, Permission.ALMACEN_UBICACIONES_ACOMODAR, Permission.ALMACEN_UBICACIONES_GESTIONAR)]
      },
      {
        // [UB.1] Mapa de ubicaciones (Fase UB, ADR-090): catálogo con código BA053 por zona.
        path: 'ubicaciones',
        loadComponent: () => import('./modules/almacen/pages/almacen-ubicaciones-mapa.component').then(m => m.AlmacenUbicacionesMapaComponent),
        // Cualquiera de las tres: quien acomoda o gestiona también tiene que poder ver el mapa
        // (si no, la landing lo manda aquí y la ruta lo rebota — candado SN.4).
        canActivate: [anyPermissionGuard(Permission.ALMACEN_UBICACIONES_VER, Permission.ALMACEN_UBICACIONES_ACOMODAR, Permission.ALMACEN_UBICACIONES_GESTIONAR)]
      },
      {
        // [MCP.5] Guías de carga de preventa (la caja imprime la guía que firma el repartidor).
        path: 'pedidos/guias',
        loadComponent: () => import('./modules/almacen/pages/almacen-preventa-guias.component').then(m => m.AlmacenPreventaGuiasComponent),
        canActivate: [permissionGuard(Permission.PREVENTA_GUIAS_GESTIONAR)]
      },
      {
        // [MCP.10] Revisión en caja de la preventa surtida, antes de cobrar. Mismo permiso de la caja que las guías.
        path: 'pedidos/revision',
        loadComponent: () => import('./modules/almacen/pages/almacen-revision-preventa.component').then(m => m.AlmacenRevisionPreventaComponent),
        canActivate: [permissionGuard(Permission.PREVENTA_GUIAS_GESTIONAR)]
      },
      {
        // [MCP.94] Reimprimir el ticket de un pedido de preventa ya cobrado. Mismo permiso de la caja que la revisión.
        path: 'pedidos/tickets',
        loadComponent: () => import('./modules/almacen/pages/almacen-tickets-preventa.component').then(m => m.AlmacenTicketsPreventaComponent),
        canActivate: [permissionGuard(Permission.PREVENTA_GUIAS_GESTIONAR)]
      },
      {
        // [MCP.72] Devoluciones de clientes: lo que regresan de un pedido de preventa ya cobrado. Registra la caja, autoriza la encargada.
        path: 'pedidos/devoluciones',
        loadComponent: () => import('./modules/almacen/pages/almacen-devoluciones-clientes.component').then(m => m.AlmacenDevolucionesClientesComponent),
        canActivate: [anyPermissionGuard(Permission.PREVENTA_DEVOLUCION_REGISTRAR, Permission.PREVENTA_DEVOLUCION_AUTORIZAR)]
      },
      {
        // [MCP.2] Mesa de Control de Preventa: pedidos PD- del vendedor + su documento de Kepler.
        // [GP.10.4c] D1: sin pestaña. Es el detalle de un PD- del Tablero (?pedido=<id>); sin pedido,
        // lleva al Tablero filtrado por preventa.
        path: 'pedidos/preventa',
        loadComponent: () => import('./modules/almacen/pages/almacen-preventa.component').then(m => m.AlmacenPreventaComponent),
        // [MCP.39] También quien ve el Tablero sólo de preventa: la Mesa es sólo preventa y recorta por sucursal.
        canActivate: [anyPermissionGuard(Permission.ALMACEN_PEDIDOS_VER, Permission.ALMACEN_PEDIDOS_PREVENTA_VER), mesaSoloConPedido]
      },
      {
        // [GP.1] Tablero de pedidos Kepler U-D-40 (telemarketing y sucursal), sólo lectura.
        // [MCP.3.2] El surtidor también entra, a una vista de sólo folio y cliente (sin dinero).
        // [GP.10.4c] Y quien coordina el surtido, que tiene aquí su «Fila de surtido» (la ex consola).
        path: 'pedidos',
        loadComponent: () => import('./modules/almacen/pages/almacen-pedidos.component').then(m => m.AlmacenPedidosComponent),
        // [MCP.39] Y la caja de la ruta vecinal, con el Tablero recortado a su preventa.
        canActivate: [anyPermissionGuard(Permission.ALMACEN_PEDIDOS_VER, Permission.COMMERCIAL_PICKING_GESTIONAR, Permission.ALMACEN_SURTIDO_COORDINAR, Permission.ALMACEN_PEDIDOS_PREVENTA_VER)]
      },
      {
        // [GP.3d] Entrega del surtido a Facturación: qué corregir en Kepler y si ya se pasó a
        // SURTIDO (lo detecta solo). Sólo lectura: misma clave que el Tablero.
        path: 'pedidos-por-capturar',
        loadComponent: () => import('./modules/almacen/pages/almacen-por-capturar.component').then(m => m.AlmacenPorCapturarComponent),
        canActivate: [anyPermissionGuard(Permission.ALMACEN_PEDIDOS_VER, Permission.ALMACEN_KEPLER_REINTENTAR)],
        // [GP.12.3] Arriba, lo que la Suite no pudo escribir en Kepler; «Reintentar» pide ALMACEN_KEPLER_REINTENTAR.
        providers: [KeplerNoEscritoApi]
      },
      {
        // [GP.3c.2] Consola de surtido: el coordinador ordena la fila de "Tomar siguiente".
        // [GP.10.4c] D2: es la vista «Fila de surtido» del Tablero (?vista=fila), que exige la misma
        // clave (ALMACEN_SURTIDO_COORDINAR). La ruta vieja queda como redirección: la usan la bandeja de
        // pendientes de sucursal y el árbol de permisos.
        path: 'surtido-consola',
        redirectTo: aFilaDeSurtido
      },
      /**
       * `[RD.45]` ── **Ruta Directa dentro de Almacén** ────────────────────────────────────
       *
       * Las tres pantallas que ya existían en `/comercial` se sirven acá con **el MISMO
       * componente**, no con una copia. Es el precedente vivo de *Existencia*, que vive en
       * `modules/almacen` y se sirve desde dos lugares: duplicar el archivo sería garantizar
       * que dentro de un mes las dos versiones digan cosas distintas sobre el mismo camión.
       *
       * Las URLs viejas de `/comercial/*` siguen funcionando sin cambios: nadie pierde un
       * marcador ni un enlace de un reporte ya enviado.
       *
       * ⚠️ Los permisos son los de origen, **no los de almacén**: ver cuánto vendió una ruta
       * (`ROUTE_SALES_VER`) y ver cuánto cobra su chofer (`COMMISSIONS_VER`) siguen siendo
       * cosas distintas, y lo segundo es nómina. Meterlas en Almacén cambia por dónde se
       * llega, no quién puede.
       */
      {
        path: 'rutas/ventas',
        loadComponent: () => import('./modules/comercial/pages/comercial-ventas-por-ruta.component').then(m => m.ComercialVentasPorRutaComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ROUTE_SALES_VER)]
      },
      {
        path: 'rutas/inventario',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventario-ruta.component').then(m => m.ComercialInventarioRutaComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ROUTE_SALES_VER)]
      },
      {
        // El índice del conteo: elegir el camión. Gateado por el permiso de ESCRITURA porque
        // su única acción es abrir un conteo; con un `*_VER` entraría gente que al tocar
        // "Contar" se comería un 403.
        path: 'rutas/conteos',
        loadComponent: () => import('./modules/almacen/pages/almacen-rutas-conteos.component').then(m => m.AlmacenRutasConteosComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_ROUTE_COUNT_REGISTRAR)]
      },
      {
        path: 'rutas/comisiones',
        loadComponent: () => import('./modules/comercial/pages/comercial-comisiones.component').then(m => m.ComercialComisionesComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_COMMISSIONS_VER)]
      },
      {
        // EXISTENCIA — el censo físico, derivado del ERP (el ODS). MISMO componente que
        // /compras/existencia y MISMO permiso: es la misma pantalla para las dos audiencias
        // (precedente vivo: Caducidades en /almacen + /tienda).
        path: 'inventory/existencia',
        loadComponent: () => import('./modules/almacen/pages/almacen-existencia.component').then(m => m.AlmacenExistenciaComponent),
        canActivate: [permissionGuard(Permission.EXISTENCIA_VER)]
      },
      {
        // [EX.H2] Consulta históricos — la misma de /compras/existencia/historico.
        path: 'inventory/existencia/historico',
        loadComponent: () => import('./modules/almacen/pages/almacen-existencia-historico.component').then(m => m.AlmacenExistenciaHistoricoComponent),
        canActivate: [permissionGuard(Permission.EXISTENCIA_VER)]
      },
      {
        // [CANON.7.4a] «Existencia y apartados». Hasta el 2026-11-19 fue «Ajustes de stock»: leía la copia
        // `commercial.stock` (91% contra el POS) y ajustaba ahí. Ahora la cantidad sale del ERP (ODS) más el
        // apartado de la app, y ya no ajusta (eso es de Kepler). Es la vista de existencia de quien no tiene
        // EXISTENCIA_VER (surtidor, almacenista).
        path: 'inventory',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory.component').then(m => m.ComercialInventoryComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_INVENTORY_VER)]
      },
      {
        // [IC.0] Diferencias del conteo físico de Kepler — el descuadre que ya existe y no
        // se veía en ninguna pantalla. Gate VER: es lectura, y ese permiso ya está repartido.
        path: 'inventory/diferencias',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-variance.component').then(m => m.ComercialInventoryVarianceComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_INVENTORY_VER)]
      },
      {
        // Fase I.3 — supervisor: lista + apertura de folios.
        // [IC.23] También entra quien ASIGNA: el encargado de sucursal arma el equipo del
        // conteo diario (decisión 2026-10-06) y ésta es la única puerta a sus folios. El
        // backend ya servía esta lista con INVENTORY_VER, así que la ruta era MÁS estricta
        // que el dato que protege. No se abre a VER a secas: `prevencion` y `customer_b2b`
        // lo tienen, y esta pantalla además abre y congela almacenes.
        path: 'inventory/sessions',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-sessions.component').then(m => m.ComercialInventorySessionsComponent),
        // [ICR.13+13.F] También FIRMAR_ACTA: Dirección llega por aquí al panel del 13+13 para firmar el acta.
        canActivate: [anyPermissionGuard(Permission.COMMERCIAL_INVENTORY_SUPERVISAR, Permission.COMMERCIAL_INVENTORY_ASIGNAR, Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA)]
      },
      {
        // Fase I.3 — supervisor: detalle del folio + reconciliación.
        // ⛔ [IC.23] Ésta NO se abre a ASIGNAR: carga `:id/items`, que trae el TEÓRICO fila por
        // fila. Quien sólo asigna va a `:id/teams` (abajo), que es su pantalla.
        path: 'inventory/sessions/:id',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-session-detail.component').then(m => m.ComercialInventorySessionDetailComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)]
      },
      {
        // ⭐ `[ICR.13+13.O6.C3]` El supervisor del 13+13: qué detiene el acta, lo que espera y quién trae qué. Ciega
        // (`trece/estado` no trae cantidades). Se asigna como supervisor a quien tiene SUPERVISAR o es encargado de
        // tienda (el capitán del folio); abrir el panel es por asignación, no por la clave pesada (`[ICR.13+13.SUP]`).
        path: 'inventory/sessions/:id/trece',
        // [ICR.13+13.F] También FIRMAR_ACTA (Dirección): ve el acta y la firma; no el tablero ni el teórico.
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-trece.component').then(m => m.ComercialInventoryTreceComponent),
        // [ICR.13+13.SUP] La clave pesada, la de Dirección, O ser el supervisor ASIGNADO a ESTE folio (panel ciego).
        canActivate: [supervisorTreceGuard]
      },
      {
        // [ICR.Z1.9] [ICR.Z7] Ajuste y exportación a Kepler del inventario total (agente E). Leer
        // pide SUPERVISAR; generar, exportar y acusar piden RECONCILIAR (lo valida el servidor).
        path: 'inventory/sessions/:id/ajuste',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-ajuste-kepler.component').then(m => m.ComercialInventoryAjusteKeplerComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)]
      },
      {
        // [ICR.Z.A3] Indicadores y reporte final del folio, con el rastro por producto (agente G).
        path: 'inventory/sessions/:id/indicadores',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-indicadores.component').then(m => m.ComercialInventoryIndicadoresComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)]
      },
      {
        // [ICR.Z.K] Informe final del inventario total (secciones 0-9, hallazgos, versión y firmas), agente K.
        path: 'inventory/sessions/:id/informe',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-informe-final.component').then(m => m.ComercialInventoryInformeFinalComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)]
      },
      {
        // Fase I.5 — KPI de exactitud de inventario (IRA)
        path: 'inventory/ira',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-ira.component').then(m => m.ComercialInventoryIraComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)]
      },
      {
        // P2.2c — lotes por vencer / vencidos (FEFO)
        path: 'inventory/expiring',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-expiring.component').then(m => m.ComercialInventoryExpiringComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_INVENTORY_VER)]
      },
      {
        // WMS-REC (ADR-044) — Auditor de recepción por caducidad (foto+OCR+semáforo 🟢🟡🔴)
        path: 'inventory/recepcion',
        loadComponent: () => import('./modules/almacen/pages/almacen-recepcion-auditor.component').then(m => m.AlmacenRecepcionAuditorComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_INVENTORY_RECIBIR)]
      },
      {
        // `[CE.2.2]` La lista vieja de vales se retiró (Anexo CE, D5): una sola interfaz por flujo.
        path: 'inventory/recepcion-sesiones',
        redirectTo: '/almacen/entradas',
      },
      {
        // WMS-REC Pieza 3 (ADR-044) — Ubicaciones bin-level (auxiliar + put-away + FEFO)
        path: 'inventory/ubicaciones',
        loadComponent: () => import('./modules/almacen/pages/almacen-ubicaciones.component').then(m => m.AlmacenUbicacionesComponent),
        // Tambien entra quien RECIBE: medido en prod, el rol `almacenista` (4 de los 5
        // usuarios que reciben) solo tiene RECIBIR, asi que acomodaba la tarima y no
        // podia volver a ver donde la dejo. No se le reparte INVENTORY_VER porque ese
        // permiso abre ademas la consola de ajustes de stock.
        canActivate: [anyPermissionGuard(Permission.COMMERCIAL_INVENTORY_VER, Permission.COMMERCIAL_INVENTORY_RECIBIR)]
      },
      {
        // WMS-REC (ADR-044, Opción A) — Caducidades · Por fechar: la cola del bodeguero.
        // Ruta hermana de 'inventory/caducidades' (hojas de anaquel), no su reemplazo:
        // son dos trabajos distintos y los dos siguen existiendo.
        path: 'inventory/por-fechar',
        loadComponent: () => import('./modules/almacen/pages/almacen-caducidades-por-fechar.component').then(m => m.AlmacenCaducidadesPorFecharComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_EXPIRY_CAPTURAR)]
      },
      {
        // [WMS-REC.22] Llegadas al andén: qué camiones llegaron, qué traían y si se les capturó la
        // caducidad. Permiso propio sin repartir: hoy sólo lo ve el modo god.
        path: 'inventory/llegadas',
        loadComponent: () => import('./modules/almacen/pages/almacen-llegadas.component').then(m => m.AlmacenLlegadasComponent),
        canActivate: [permissionGuard(Permission.ALMACEN_LLEGADAS_VER)]
      },
      // `[PQ.112.12]` Las etiquetas de caja NO tienen módulo propio (Edgar, 2026-12-15: «todo es sobre el mismo
      // módulo de entradas»): se imprimen en el Andén al recibir cada producto (E2, `[PQ.112.13]`). Las direcciones
      // viejas de «Etiquetas de caja» (`[RE.ETQ]`, usada un solo día en prod) llevan al Andén.
      { path: 'etiquetas', redirectTo: '/almacen/entradas', pathMatch: 'full' },
      { path: 'etiquetas/recibir', redirectTo: '/almacen/entradas', pathMatch: 'full' },
      { path: 'etiquetas/catalogo', redirectTo: '/almacen/entradas', pathMatch: 'full' },
      {
        // P2.6 — Control de Caducidades: lista de hojas de inspección de anaquel
        path: 'inventory/caducidades',
        loadComponent: () => import('./modules/comercial/pages/comercial-expiry-reviews.component').then(m => m.ComercialExpiryReviewsComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_EXPIRY_VER)]
      },
      {
        // P2.6 — Control de Caducidades: detalle/captura de una hoja
        path: 'inventory/caducidades/:id',
        loadComponent: () => import('./modules/comercial/pages/comercial-expiry-review-detail.component').then(m => m.ComercialExpiryReviewDetailComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_EXPIRY_VER)]
      },
      {
        // ABC.3b — conteo cíclico (clasificación ABC + agenda)
        path: 'inventory/abc',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-abc.component').then(m => m.ComercialInventoryAbcComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)]
      },
      {
        // PA.3 — tablero de equipos por folio (staffing por pasillo)
        path: 'inventory/sessions/:id/teams',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-teams.component').then(m => m.ComercialInventoryTeamsComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_INVENTORY_ASIGNAR)]
      },
      {
        path: 'warehouses',
        loadComponent: () => import('./modules/comercial/pages/comercial-warehouses.component').then(m => m.ComercialWarehousesComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_WAREHOUSES_VER)]
      },
      {
        path: 'dead-stock',
        loadComponent: () => import('./modules/comercial/pages/comercial-dead-stock.component').then(m => m.ComercialDeadStockComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_DEADSTOCK_VER)]
      },
      {
        path: 'inventory-health',
        loadComponent: () => import('./modules/comercial/pages/comercial-inventory-health.component').then(m => m.ComercialInventoryHealthComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_INVHEALTH_VER)]
      },
      {
        // PREV.1 — Prevención de Inventarios: expediente de investigación de diferencias + timeline SKU
        path: 'prevencion',
        loadComponent: () => import('./modules/almacen/pages/almacen-prevencion.component').then(m => m.AlmacenPrevencionComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PREVENTION_VER)]
      },
      {
        // [ICR.SEG.4] Seguimiento del inventario: la lista que la sucursal busca o recuenta después de un 13+13.
        path: 'seguimiento',
        loadComponent: () => import('./modules/almacen/pages/almacen-seguimiento.component').then(m => m.AlmacenSeguimientoComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PREVENTION_VER)]
      },
      {
        // PREV.2 — Monitoreo intensivo + ventanas de pérdida
        path: 'monitoreo',
        loadComponent: () => import('./modules/almacen/pages/almacen-monitoreo.component').then(m => m.AlmacenMonitoreoComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PREVENTION_VER)]
      },
      {
        // PREV.3 — Índice de riesgo de inventario (prioridad de Prevención)
        path: 'riesgo',
        loadComponent: () => import('./modules/almacen/pages/almacen-riesgo.component').then(m => m.AlmacenRiesgoComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PREVENTION_VER)]
      },
        ]
      },
    ]
  },
  // ── Proyecto Tienda ─────────────────────────────────────────────────
  // Monitor de tickets de venta EN VIVO por sucursal (WebSocket /store).
  {
    // `[NP.7.L.4a]` Levantamiento del Catálogo digital: el celular del personal de sucursal, sin el marco de la
    // app (mobile-first, safe-area propia). Con sesión y permiso: NO va en RUTAS_PUBLICAS.
    path: 'levantamiento',
    canActivate: [authGuard, permissionGuard(Permission.CATALOGO_LEVANTAR)],
    loadComponent: () => import('./modules/levantamiento/pages/levantamiento.component').then(m => m.LevantamientoComponent),
  },
  {
    // `[PDV.33]` La pantalla del cliente de la caja: segundo monitor, SIN el marco de la app (va antes que
    // `tienda` para que su ruta completa gane). Escucha a /tienda/caja por el canal del navegador.
    path: 'tienda/caja/cliente',
    canActivate: [authGuard, anyPermissionGuard(Permission.STORE_LIVE_VER, Permission.STORE_ARQUEO_CAPTURAR)],
    loadComponent: () => import('./modules/tienda/pages/tienda-caja-cliente.component').then(m => m.TiendaCajaClienteComponent),
  },
  {
    path: 'tienda',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      {
        // `[PDV.31]` Caja de mostrador, MODO PRÁCTICA: precio real de Kepler por el verificador; no guarda, no
        // imprime ni manda a Kepler (espera D0/D1 de la fase PDV). Mismo gate que `cajas` hasta PDV.26.
        path: 'caja',
        loadComponent: () => import('./modules/tienda/pages/tienda-caja.component').then(m => m.TiendaCajaComponent),
        // La abre quien supervisa (en vivo) y la cajera (captura su arqueo): la práctica no guarda nada y lo
        // único que escribe, el arqueo, ya es suyo. Las claves propias llegan con PDV.26.
        canActivate: [anyPermissionGuard(Permission.STORE_LIVE_VER, Permission.STORE_ARQUEO_CAPTURAR)]
      },
      // Redirect condicional (determinista): monitor en vivo si tiene STORE_LIVE_VER /
      // manage:all; si solo tiene etiquetas (rol etiquetas_tienda), cae en /tienda/etiquetas.
      { path: '', pathMatch: 'full', redirectTo: storeEntryRedirect },
      {
        path: 'live',
        loadComponent: () => import('./modules/tienda/pages/tienda-live.component').then(m => m.TiendaLiveComponent),
        canActivate: [permissionGuard(Permission.STORE_LIVE_VER)]
      },
      {
        path: 'branches',
        loadComponent: () => import('./modules/tienda/pages/tienda-branches.component').then(m => m.TiendaBranchesComponent),
        canActivate: [permissionGuard(Permission.STORE_LIVE_VER)]
      },
      {
        path: 'pace',
        loadComponent: () => import('./modules/tienda/pages/tienda-pace.component').then(m => m.TiendaPaceComponent),
        canActivate: [permissionGuard(Permission.STORE_LIVE_VER)]
      },
      {
        // `[ETQ-CAMBIOS.1]` VA ANTES que `etiquetas`: esa ruta es una hoja (component, sin
        // children), así que declarada primero se comería el prefijo y `etiquetas/cambios`
        // nunca resolvería. Mismo permiso: quien imprime una etiqueta puede ver cuáles quedaron
        // viejas — es la misma decisión.
        path: 'etiquetas/cambios',
        loadComponent: () => import('./modules/tienda/pages/tienda-cambios-precio.component').then(m => m.TiendaCambiosPrecioComponent),
        canActivate: [permissionGuard(Permission.STORE_LABELS_VER)]
      },
      {
        // [ETQ-HISTORIAL.4] Ventana aparte junto a «Cambios de precio»: buscar un producto y ver su historial completo.
        path: 'etiquetas/historial',
        loadComponent: () => import('./modules/tienda/components/historial-precio.component').then(m => m.HistorialPrecioComponent),
        canActivate: [permissionGuard(Permission.STORE_LABELS_VER)]
      },
      {
        path: 'etiquetas',
        loadComponent: () => import('./modules/tienda/pages/tienda-etiquetas.component').then(m => m.TiendaEtiquetasComponent),
        canActivate: [permissionGuard(Permission.STORE_LABELS_VER)]
      },
      {
        path: 'cajas',
        loadComponent: () => import('./modules/tienda/pages/tienda-cajas.component').then(m => m.TiendaCajasComponent),
        // [MCP.71] D-71.9: aquí se abre la caja de la ruta. Quien sólo tiene esa llave ve el panel, no el monitor.
        canActivate: [anyPermissionGuard(Permission.STORE_LIVE_VER, Permission.PREVENTA_ABRIR_CAJA_KEPLER)],
        canDeactivate: [unsavedChangesGuard]
      },
      {
        // [SM.55] Revisión de turnos: la encargada justifica los turnos con retiros o cajón sin contar.
        // RECONCILIATION_VER, como «Por cajera»: muestra montos de Kepler (el arqueo de la cajera es ciego).
        // El backend también la cobra (403 en /store/arqueo-revision): el guard es comodidad.
        path: 'arqueo/revision',
        loadComponent: () => import('./modules/tienda/pages/tienda-arqueo-revision.component').then(m => m.TiendaArqueoRevisionComponent),
        canActivate: [permissionGuard(Permission.RECONCILIATION_VER)],
        canDeactivate: [unsavedChangesGuard]
      },
      {
        // [MKT.18] Pestaña del arqueo: quién vendió cada ticket con promoción del turno (opcional, no bloquea el conteo).
        path: 'arqueo/promociones',
        loadComponent: () => import('./modules/tienda/pages/tienda-arqueo-promos.component').then(m => m.TiendaArqueoPromosComponent),
        canActivate: [permissionGuard(Permission.STORE_ARQUEO_CAPTURAR)],
        canDeactivate: [unsavedChangesGuard]
      },
      {
        path: 'arqueo',
        loadComponent: () => import('./modules/tienda/pages/tienda-arqueo.component').then(m => m.TiendaArqueoComponent),
        canActivate: [anyPermissionGuard(Permission.STORE_ARQUEO_VER, Permission.STORE_ARQUEO_CAPTURAR, Permission.STORE_ARQUEO_SIN_CAJA_CAPTURAR)],
        canDeactivate: [unsavedChangesGuard]
      },
      {
        // `[CB.132.3]` Con qué número deposita la tienda el efectivo de un día de venta (`SSMMDDV`).
        // Llave propia, NO la del arqueo: la referencia también la ven Finanzas y Tesorería, que no
        // tienen `STORE_ARQUEO_VER` (medido en prod el 2026-12-26). Sólo lee.
        path: 'deposito',
        loadComponent: () => import('./modules/tienda/pages/tienda-deposito.component').then(m => m.TiendaDepositoComponent),
        canActivate: [permissionGuard(Permission.STORE_DEPOSITO_REFERENCIA_VER)]
      },
      {
        path: 'arqueos',
        loadComponent: () => import('./modules/tienda/pages/tienda-arqueo-historial.component').then(m => m.TiendaArqueoHistorialComponent),
        // SM.33 — Supervision: el historial por cajera no es de la cajera.
        // Antes pedia STORE_ARQUEO_VER, que ella tiene. El backend ademas
        // devuelve 403 en /store/arqueo/por-cajera: el guard es comodidad,
        // la negativa real esta del otro lado.
        canActivate: [permissionGuard(Permission.RECONCILIATION_VER)]
      },
      {
        // `[TDA.A1]` Análisis de ventas — cuatro secciones sobre el MISMO recorte
        // (rango + sucursal): Tráfico · Productos y proveedores · Clientes · Promociones.
        //
        // El shell monta el encabezado, el filtro y la barra de pestañas una sola vez; el
        // estado va en `providers` de ESTA ruta (no `providedIn: 'root'`) para que entrar
        // al módulo arranque limpio y salir lo suelte. Al ser providers de ruta, las 4
        // hijas comparten la misma instancia sin depender del injector del outlet.
        //
        // La URL no cambió aunque la pantalla ya no sea sólo semanal: renombrarla rompería
        // marcadores y el nav sin ganar nada. Los hijos cuelgan de ella, así que
        // `/tienda/analisis-semanal` sigue abriendo Tráfico.
        path: 'analisis-semanal',
        loadComponent: () => import('./modules/tienda/analisis/analisis-shell.component').then(m => m.TiendaAnalisisShellComponent),
        canActivate: [permissionGuard(Permission.STORE_ANALYTICS_VER)],
        providers: [AnalisisStateService],
        children: [
          {
            path: '',
            loadComponent: () => import('./modules/tienda/analisis/analisis-trafico.component').then(m => m.TiendaAnalisisTraficoComponent),
          },
          {
            path: 'productos',
            loadComponent: () => import('./modules/tienda/analisis/analisis-productos.component').then(m => m.TiendaAnalisisProductosComponent),
          },
          {
            // `[TDA.A3]` Productos TOP: Pareto + Línea/Tipo/Grupo. Separada de
            // «Proveedores y productos» porque son dos preguntas distintas.
            path: 'top',
            loadComponent: () => import('./modules/tienda/analisis/analisis-top.component').then(m => m.TiendaAnalisisTopComponent),
          },
          {
            path: 'clientes',
            loadComponent: () => import('./modules/tienda/analisis/analisis-clientes.component').then(m => m.TiendaAnalisisClientesComponent),
          },
          {
            path: 'promociones',
            loadComponent: () => import('./modules/tienda/analisis/analisis-promociones.component').then(m => m.TiendaAnalisisPromocionesComponent),
          },
        ],
      },
      {
        // [CV.24] Verificador de precios de mostrador (kiosco con lector de barras).
        // Los endpoints que consume son `@Public()` (`/api/kp/*`, `/api/sucursales`) porque
        // también los lee un kiosco sin sesión; el permiso gatea la PANTALLA. Acepta
        // `?sucursal=NN` para la máquina del mostrador que no tiene cuenta de esa tienda.
        path: 'verificador',
        loadComponent: () => import('./modules/tienda/pages/tienda-verificador.component').then(m => m.TiendaVerificadorComponent),
        canActivate: [permissionGuard(Permission.STORE_PRICE_CHECK_VER)]
      },
      {
        // `[FLT.10]` Lista de faltantes: la venta que NO ocurrió, capturada en el piso. Es el
        // único dato de la suite que ningún feed puede ver — una venta que no pasó no deja rastro.
        //
        // Gate de CUALQUIERA de los dos permisos, no sólo VER: la cajera tiene únicamente
        // CAPTURAR (medido — `cajero` ni siquiera tiene el del verificador), y con
        // `permissionGuard(VER)` no podría entrar a la pantalla donde trabaja. Es la misma
        // corrección que ya necesitó Caducidades.
        //
        // Acepta `?sucursal=NN` igual que el verificador, para la máquina del mostrador que no
        // tiene cuenta de esa tienda.
        path: 'faltantes',
        loadComponent: () => import('./modules/tienda/pages/tienda-faltantes.component').then(m => m.TiendaFaltantesComponent),
        canActivate: [anyPermissionGuard(Permission.STORE_STOCKOUT_VER, Permission.STORE_STOCKOUT_CAPTURAR)]
      },
      {
        // `[BP.8]` Retiros en caja: el renglón que se quitó del ticket, con quién lo autorizó.
        // Medido el 2026-09-28 — Kepler exige la contraseña del supervisor y después NO guarda
        // el hecho en ningún lado, así que el único instrumento que queda es la persona.
        //
        // Gate de CUALQUIERA de los dos, igual que Faltantes y Caducidades: quien sólo registra
        // tiene que poder entrar a la pantalla donde registra y ver lo que registró.
        path: 'retiros',
        loadComponent: () => import('./modules/tienda/pages/tienda-retiros.component').then(m => m.TiendaRetirosComponent),
        canActivate: [anyPermissionGuard(Permission.STORE_POS_VOID_VER, Permission.STORE_POS_VOID_CAPTURAR)]
      },
      {
        // `[PDV.PV]` DM: lo que pasa en las cajas de la Suite. Lo que comparten sus secciones lo provee la pantalla, no esta ruta:
        // importarlo aquí lo metería, con todo lo que usa, en lo primero que carga la app.
        path: 'punto-de-venta',
        loadComponent: () => import('./modules/tienda/punto-de-venta/pv-shell.component').then(m => m.PuntoDeVentaComponent),
        canActivate: [permissionGuard(Permission.STORE_POS_PANEL_VER)],
        children: [
          { path: '', loadComponent: () => import('./modules/tienda/punto-de-venta/pv-resumen.component').then(m => m.PvResumenComponent) },
          { path: 'tickets', loadComponent: () => import('./modules/tienda/punto-de-venta/pv-tickets.component').then(m => m.PvTicketsComponent) },
          { path: 'turnos', loadComponent: () => import('./modules/tienda/punto-de-venta/pv-turnos.component').then(m => m.PvTurnosComponent) },
          { path: 'ventas', loadComponent: () => import('./modules/tienda/punto-de-venta/pv-ventas.component').then(m => m.PvVentasComponent) },
          {
            // La sección que vivía en «Arqueo de caja › Por cajera», con la llave de su servidor.
            path: 'cajeras',
            loadComponent: () => import('./modules/tienda/punto-de-venta/pv-cajeras.component').then(m => m.PvCajerasComponent),
            canActivate: [permissionGuard(Permission.RECONCILIATION_VER)],
          },
        ],
      },
      {
        // `[PDV.AUT]` AUT.3 R2: el límite de efectivo de las cajas lo fija quien supervisa (DL2), con su llave.
        path: 'limites-gaveta',
        loadComponent: () => import('./modules/tienda/pages/tienda-limites-gaveta.component').then(m => m.TiendaLimitesGavetaComponent),
        canActivate: [permissionGuard(Permission.STORE_POS_LIMITE_FIJAR)]
      },
      {
        // `[PDV.DIS]` Lo que una caja pide autorizar a quien no está en la tienda.
        path: 'solicitudes-caja',
        loadComponent: () => import('./modules/tienda/pages/tienda-solicitudes-caja.component').then(m => m.TiendaSolicitudesCajaComponent),
        canActivate: [permissionGuard(Permission.STORE_POS_AUTORIZAR)]
      },
      {
        // `[PDV.QR]` El teléfono de quien autoriza en la caja: su QR y su PIN de respaldo.
        path: 'autorizar',
        loadComponent: () => import('./modules/tienda/pages/tienda-autorizar.component').then(m => m.TiendaAutorizarComponent),
        canActivate: [permissionGuard(Permission.STORE_POS_AUTORIZAR)]
      },
      {
        // `[PDV.VAL]` R2 de la factura por QR: los pedidos de factura del QR del ticket, en la sucursal que los atiende (D2 a).
        path: 'facturas-pedidas',
        loadComponent: () => import('./modules/tienda/pages/tienda-facturas-pedidas.component').then(m => m.TiendaFacturasPedidasComponent),
        canActivate: [permissionGuard(Permission.STORE_POS_FACTURA_ATENDER)]
      },
      {
        // Caducidades de tienda (2026-09-08): captura directa, un producto a la
        // vez, en la sucursal del usuario. Reemplaza el alta por "hoja" que
        // vivía acá; `/almacen/inventory/caducidades` sigue con la lista de hojas.
        //
        // Gate de CUALQUIERA de los dos permisos, no solo VER: el colaborador de
        // sucursal tiene únicamente CAPTURAR y con `permissionGuard(VER)` no
        // podía ni entrar a la pantalla donde trabaja. La pantalla adentro decide
        // qué le muestra a cada uno (captura / historial).
        path: 'caducidades',
        loadComponent: () => import('./modules/tienda/pages/tienda-caducidades.component').then(m => m.TiendaCaducidadesComponent),
        canActivate: [anyPermissionGuard(Permission.COMMERCIAL_EXPIRY_VER, Permission.COMMERCIAL_EXPIRY_CAPTURAR)]
      },
      {
        // Expediente: las hojas (una por producto) archivadas por sucursal.
        // Va ANTES de `caducidades/:id` — Angular matchea en orden y `:id` se
        // tragaría `expediente` como si fuera el id de una hoja.
        path: 'caducidades/expediente',
        loadComponent: () => import('./modules/tienda/pages/tienda-caducidades-expediente.component').then(m => m.TiendaCaducidadesExpedienteComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_EXPIRY_VER)]
      },
      {
        // Capturas por día: qué días cada sucursal subió caducidades. Vista del expediente,
        // mismo gate (VER) y mismo orden-antes-de-`:id` que `expediente`.
        path: 'caducidades/dias',
        loadComponent: () => import('./modules/tienda/pages/tienda-caducidades-dias.component').then(m => m.TiendaCaducidadesDiasComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_EXPIRY_VER)]
      },
      {
        // El formato imprimible de UNA hoja. Acepta folio (`CAD-03-2026-00001`) o
        // el id del renglón. Gate de cualquiera de los dos permisos: quien
        // capturó tiene que poder imprimir su hoja para firmarla y archivarla.
        path: 'caducidades/hoja/:folioOrId',
        loadComponent: () => import('./modules/tienda/pages/tienda-caducidad-hoja.component').then(m => m.TiendaCaducidadHojaComponent),
        canActivate: [anyPermissionGuard(Permission.COMMERCIAL_EXPIRY_VER, Permission.COMMERCIAL_EXPIRY_CAPTURAR)]
      },
      {
        path: 'caducidades/:id',
        loadComponent: () => import('./modules/comercial/pages/comercial-expiry-review-detail.component').then(m => m.ComercialExpiryReviewDetailComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_EXPIRY_VER)]
      },
    ]
  },
  {
    path: 'logistica',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      // Landing dinámico: primera superficie accesible del rol (guard → UrlTree).
      {
        path: '',
        pathMatch: 'full',
        canActivate: [logisticaHomeGuard],
        loadComponent: () => import('./modules/logistica/pages/logistica-dashboard.component').then(m => m.LogisticaDashboardComponent),
      },
      {
        path: 'dashboard',
        loadComponent: () => import('./modules/logistica/pages/logistica-dashboard.component').then(m => m.LogisticaDashboardComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_SHIPMENTS_VER)]
      },
      {
        path: 'shipments',
        loadComponent: () => import('./modules/logistica/pages/logistica-shipments.component').then(m => m.LogisticaShipmentsComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_SHIPMENTS_VER)]
      },
      {
        // [EMB.56] La hoja de ruta del chofer: escoge su viaje del día e imprime la guía. Sin importes.
        path: 'guia-reparto',
        loadComponent: () => import('./modules/logistica/pages/logistica-guia-reparto.component').then(m => m.LogisticaGuiaRepartoComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_GUIA_REPARTO_VER)]
      },
      {
        path: 'guides',
        loadComponent: () => import('./modules/logistica/pages/logistica-guides.component').then(m => m.LogisticaGuidesComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_GUIDES_VER)]
      },
      {
        // FC.1 — El padrón de personal vive como pestaña dentro de Flotilla
        // (misma tabla `logistics.drivers`, mismo permiso). Esta ruta se
        // conserva para no romper links guardados, pero salió del nav: dos
        // puertas a la misma población confundían.
        path: 'staff',
        loadComponent: () => import('./modules/logistica/pages/logistica-staff.component').then(m => m.LogisticaStaffComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_FLEET_VER)]
      },
      {
        path: 'costs',
        loadComponent: () => import('./modules/logistica/pages/logistica-costs.component').then(m => m.LogisticaCostsComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_EXPENSES_VER)]
      },
      {
        // RD.4 + RD.5 — gasto de flota y operación (odómetro / $/km) de Ruta Directa.
        // La ruta la declara `authz-tree.ts` desde RD.4; hasta hoy no tenía componente.
        path: 'gasto-ruta',
        loadComponent: () => import('./modules/logistica/pages/logistica-gasto-ruta.component').then(m => m.LogisticaGastoRutaComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_ROUTE_EXPENSES_VER)]
      },
      {
        // Fase T — Traspasos (movimientos que NO son venta): consolidación UD06, recepción UA50, traspasos.
        path: 'traspasos',
        loadComponent: () => import('./modules/logistica/pages/logistica-traspasos.component').then(m => m.LogisticaTraspasosComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_TRANSFERS_VER)]
      },
      {
        // EMB.12 — «Nuevo embarque» toma el viaje que almacén ya dio de salida en Kepler.
        // ⚠️ Van ANTES de 'shipments/:id': si no, Angular resuelve «nuevo» como un id.
        path: 'shipments/nuevo',
        loadComponent: () => import('./modules/logistica/pages/logistica-nuevo-embarque.component').then(m => m.LogisticaNuevoEmbarqueComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_SHIPMENTS_GESTIONAR)]
      },
      {
        path: 'shipments/nuevo/:sucursal/:guia',
        loadComponent: () => import('./modules/logistica/pages/logistica-nuevo-embarque-form.component').then(m => m.LogisticaNuevoEmbarqueFormComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_SHIPMENTS_GESTIONAR)]
      },
      {
        path: 'shipments/:id',
        loadComponent: () => import('./modules/logistica/pages/logistica-shipment-detail.component').then(m => m.LogisticaShipmentDetailComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_SHIPMENTS_VER)]
      },
      // J.8 — checklists, fotos, reports
      {
        path: 'shipments/:shipmentId/checklists',
        loadComponent: () => import('./modules/logistica/pages/logistica-checklist.component').then(m => m.LogisticaChecklistComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_SHIPMENTS_VER)]
      },
      {
        path: 'shipments/:shipmentId/photos',
        loadComponent: () => import('./modules/logistica/pages/logistica-photos.component').then(m => m.LogisticaPhotosComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_SHIPMENTS_VER)]
      },
      {
        path: 'reports',
        loadComponent: () => import('./modules/logistica/pages/logistica-reports.component').then(m => m.LogisticaReportsComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_SHIPMENTS_VER)]
      },
      // J.9.7 — Driver Assignments (mobile-first "mis entregas" del chofer)
      {
        path: 'my-assignments',
        loadComponent: () => import('./modules/logistica/pages/logistica-driver-assignments.component').then(m => m.LogisticaDriverAssignmentsComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_SHIPMENTS_VER)]
      },
      {
        path: 'fleet',
        loadComponent: () => import('./modules/logistica/pages/logistica-fleet.component').then(m => m.LogisticaFleetComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_FLEET_VER)]
      },
      // J12.1 — Flota en vivo (rastreo web del chofer)
      {
        path: 'live',
        loadComponent: () => import('./modules/logistica/pages/logistica-live.component').then(m => m.LogisticaLiveComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_FLEET_VER)]
      },
      // LT — Rastreo de flota logística (foráneas/embarques/motos). Solo route_number IS NULL.
      {
        path: 'rastreo',
        data: { fleet: 'logistics' },
        loadComponent: () => import('./modules/logistica/pages/logistica-rastreo.component').then(m => m.LogisticaRastreoComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_FLEET_VER)]
      },
      // LTV.0 + LTV.5 — Actividad de la flota logística
      {
        path: 'actividad',
        data: { fleet: 'logistics' },
        loadComponent: () => import('./modules/logistica/pages/logistica-actividad.component').then(m => m.LogisticaActividadComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_FLEET_VER)]
      },
      // Hub "Rastreo" (flota logística): Flota en vivo + Rastreo GPS + Actividad en tabs ruteadas.
      {
        path: 'tracking',
        loadComponent: () => import('./shared/components/tab-shell/tab-shell.component').then(m => m.TabShellComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_FLEET_VER)],
        data: { tabs: [
          { label: 'Flota en vivo', path: 'live', icon: 'pi-map-marker' },
          { label: 'Rastreo GPS', path: 'gps', icon: 'pi-map' },
          { label: 'Actividad', path: 'actividad', icon: 'pi-chart-bar' },
        ] },
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'live' },
          { path: 'live', loadComponent: () => import('./modules/logistica/pages/logistica-live.component').then(m => m.LogisticaLiveComponent) },
          { path: 'gps', data: { fleet: 'logistics' }, loadComponent: () => import('./modules/logistica/pages/logistica-rastreo.component').then(m => m.LogisticaRastreoComponent) },
          { path: 'actividad', data: { fleet: 'logistics' }, loadComponent: () => import('./modules/logistica/pages/logistica-actividad.component').then(m => m.LogisticaActividadComponent) },
        ],
      },
      // J12.3 — Planeador de ruta (mapa + optimización)
      {
        path: 'planner',
        loadComponent: () => import('./modules/logistica/pages/logistica-planner.component').then(m => m.LogisticaPlannerComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_SHIPMENTS_VER)]
      },
      {
        path: 'payroll',
        loadComponent: () => import('./modules/logistica/pages/logistica-payroll.component').then(m => m.LogisticaPayrollComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_PAYROLL_VER)]
      },
      {
        path: 'config',
        loadComponent: () => import('./modules/logistica/pages/logistica-config.component').then(m => m.LogisticaConfigComponent),
        // [EMB.28.1] También el autorizador de tarifas (dirección), que no siempre configura.
        canActivate: [anyPermissionGuard(Permission.LOGISTICS_CONFIG_GESTIONAR, Permission.LOGISTICS_TARIFAS_AUTORIZAR)]
      },
      {
        // [EMB.43] Pagos de viaje: comisión, viáticos y carga por caja, con permiso propio. Tres
        // pestañas (Por completar · Por persona · Tarifas) bajo un shell; cada una con su guard.
        path: 'pagos',
        loadComponent: () => import('./modules/logistica/pagos-viaje-area-shell.component').then(m => m.PagosViajeAreaShellComponent),
        canActivate: [permissionGuard(Permission.LOGISTICS_PAGOS_VER)],
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'viajes' },
          {
            path: 'viajes',
            // [CML.K] Historial: se consulta y se reabre con motivo; los viajes se cierran en Embarques › Cerrar viajes.
            data: { modo: 'historial' },
            loadComponent: () => import('./modules/logistica/pages/logistica-pagos-viajes.component').then(m => m.LogisticaPagosViajesComponent),
            canActivate: [permissionGuard(Permission.LOGISTICS_PAGOS_VER)]
          },
          {
            path: 'personas',
            loadComponent: () => import('./modules/logistica/pages/logistica-pagos-personas.component').then(m => m.LogisticaPagosPersonasComponent),
            canActivate: [permissionGuard(Permission.LOGISTICS_PAGOS_VER)]
          },
          {
            path: 'tarifas',
            loadComponent: () => import('./modules/logistica/pages/logistica-pagos-tarifas.component').then(m => m.LogisticaPagosTarifasComponent),
            canActivate: [permissionGuard(Permission.LOGISTICS_PAGOS_VER)]
          },
        ]
      },
      {
        // [FCU.3] Costo por unidad: lo que hacía la hoja «TRANSPORTES 2026», con pantalla. Cinco
        // pestañas (COSTO_UNIDAD_TABS), cada una con su guard; la nómina administrativa es dato
        // sensible y pide GESTIONAR.
        path: 'costo-unidad',
        canActivate: [permissionGuard(Permission.LOGISTICS_COSTO_UNIDAD_VER)],
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'unidades' },
          {
            path: 'unidades',
            loadComponent: () => import('./modules/logistica/pages/logistica-costo-unidad.component').then(m => m.LogisticaCostoUnidadComponent),
            canActivate: [permissionGuard(Permission.LOGISTICS_COSTO_UNIDAD_VER)]
          },
          {
            path: 'pendientes',
            loadComponent: () => import('./modules/logistica/pages/logistica-costo-unidad-pendientes.component').then(m => m.LogisticaCostoUnidadPendientesComponent),
            canActivate: [permissionGuard(Permission.LOGISTICS_COSTO_UNIDAD_VER)]
          },
          {
            path: 'presupuesto',
            loadComponent: () => import('./modules/logistica/pages/logistica-costo-unidad-presupuesto.component').then(m => m.LogisticaCostoUnidadPresupuestoComponent),
            canActivate: [permissionGuard(Permission.LOGISTICS_COSTO_UNIDAD_VER)]
          },
          {
            path: 'nomina',
            loadComponent: () => import('./modules/logistica/pages/logistica-costo-unidad-nomina.component').then(m => m.LogisticaCostoUnidadNominaComponent),
            canActivate: [permissionGuard(Permission.LOGISTICS_COSTO_UNIDAD_GESTIONAR)]
          },
          {
            path: 'reposicion',
            loadComponent: () => import('./modules/logistica/pages/logistica-costo-unidad-reposicion.component').then(m => m.LogisticaCostoUnidadReposicionComponent),
            canActivate: [permissionGuard(Permission.LOGISTICS_COSTO_UNIDAD_VER)]
          },
        ]
      },
    ]
  },
  // ── Proyecto Administración (cross-cutting) ─────────────────────────
  // Gestión de usuarios + roles + permisos. No pertenece a un proyecto operativo.
  {
    path: 'admin',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      // `[SN.4]` Landing dinámico (antes `redirectTo: 'users'` fijo, que exige USUARIOS_GESTIONAR
      // y rebotaba a quien sólo tiene ROLES_VER).
      {
        path: '',
        pathMatch: 'full',
        canActivate: [adminHomeGuard],
        loadComponent: () => import('./modules/admin/pages/admin-personas.component').then(m => m.AdminPersonasComponent),
      },
      {
        /*
         * `[AU.1]` La puerta abre con `USUARIOS_VER`, no con `USUARIOS_GESTIONAR`.
         *
         * El árbol de authz declara esta pantalla como `view: [USUARIOS_VER]`
         * (`authz-tree.ts`), y la ruta exigía el permiso de ESCRIBIR. Medido en
         * prod: entraban **sólo los 9 superadmin**, y otras **10 personas con
         * `USUARIOS_VER` rebotaban** — 6 encargados de tienda, 3 supervisores de
         * ventas y 1 jefe de mercadotecnia. Un permiso que el árbol promete y la
         * ruta no honra es una compuerta muerta, que es lo que ADR-054 midió
         * cuatro veces.
         *
         * ⛔ No afloja nada: escribir sigue exigiendo `USUARIOS_GESTIONAR`, y lo
         * valida el BACKEND en cada `POST`/`PUT`/`DELETE` — el botón escondido es
         * cortesía, la barrera está del otro lado.
         *
         * Y el alcance ya estaba resuelto: `alcanceDelPadron()` (`[ID.27]`/`[ID.35]`)
         * acota a cada quien. Medido, lo que ve cada uno de los 10 al abrir:
         * los 6 encargados 5–13 (el personal de SU sucursal), los 3 supervisores
         * 7–14 (su equipo).
         *
         * ⚠️ `anyPermissionGuard`, no `permissionGuard(USUARIOS_VER)`: con la clave
         * sola, quien tuviera `USUARIOS_GESTIONAR` **sin** `USUARIOS_VER` quedaría
         * afuera de la pantalla que administra. Hoy nadie está así (los 2 roles que
         * conceden GESTIONAR conceden VER), pero el gate es literal y el editor de
         * roles deja dejarlo en ese estado con dos clics. Lo atrapó
         * `landing-guards.spec.ts`, que es para lo que existe.
         */
        path: 'users',
        loadComponent: () => import('./modules/admin/pages/admin-personas.component').then(m => m.AdminPersonasComponent),
        canActivate: [anyPermissionGuard(Permission.USUARIOS_VER, Permission.USUARIOS_GESTIONAR)]
      },
      {
        /*
         * `[GX.16]` Áreas de gasto: con cuál nombre de «solicitante» de Kepler se le
         * reconocen sus gastos a cada persona.
         *
         * Existe porque el selector por usuario no alcanzaba: medido el 2026-09-24,
         * **0 de 76** personas que capturan o revisan gastos tenían un área asignada, y
         * asignarlas era abrir 76 diálogos. El efecto no se veía como error — la persona
         * abría su bandeja y encontraba una lista vacía.
         *
         * `USUARIOS_GESTIONAR` y no un permiso nuevo: lo que se escribe es un campo de
         * `users`, y quien administra usuarios ya podía hacer esto mismo diálogo por
         * diálogo. Un permiso nuevo exigiría migración y re-login sin dar nada que no
         * se tuviera ya.
         */
        path: 'areas-gasto',
        loadComponent: () => import('./modules/dashboard/admin-users/areas-gasto.component').then(m => m.AreasGastoComponent),
        canActivate: [permissionGuard(Permission.FINANCE_EXPENSE_AREAS_GESTIONAR)]
      },
      {
        /*
         * `[OBS.0.5]` Buzones de correo: desde que buzon sale el correo que manda la Suite.
         *
         * Nace porque el correo de la empresa esta organizado por PUESTO y por PLAZA, no por
         * persona (37 de sus 50 cuentas son buzones de funcion), y cinco areas tienen MAS DE UN
         * buzon: Compras son 10 personas y 3 buzones; RH, 4 personas y 6. Ninguna maquina puede
         * elegir cual, y sin pantalla esa decision se toma por mensaje y se pierde.
         *
         * `USUARIOS_GESTIONAR` y no una clave nueva, por la misma razon que `[GX.16]`: quien ya
         * administra personas puede cambiarle el rol a alguien, que es mas que cambiarle el buzon.
         * Una clave nueva pediria migracion y re-login sin dar nada que no se tuviera.
         */
        path: 'buzones',
        loadComponent: () => import('./modules/admin/pages/admin-buzones.component').then(m => m.AdminBuzonesComponent),
        canActivate: [permissionGuard(Permission.USUARIOS_GESTIONAR)]
      },
      {
        // `[AU.3]` El catálogo de puestos y la cadena de mando. Hasta ahora sólo
        // se administraba por migración.
        path: 'puestos',
        loadComponent: () => import('./modules/admin/pages/admin-puestos.component').then(m => m.AdminPuestosComponent),
        canActivate: [anyPermissionGuard(Permission.USUARIOS_VER, Permission.USUARIOS_GESTIONAR)]
      },
      {
        // `[AU.4]` De qué responde cada puesto, con el diagnóstico de si su
        // perfil puede abrirlo.
        path: 'responsabilidades',
        loadComponent: () => import('./modules/admin/pages/admin-responsabilidades.component').then(m => m.AdminResponsabilidadesComponent),
        canActivate: [anyPermissionGuard(Permission.USUARIOS_VER, Permission.USUARIOS_GESTIONAR)]
      },
      {
        // `[DP.3.1]` Definiciones de negocio: la regla que falta se pregunta en el sistema. CONTESTAR abre la
        // bandeja propia (llega desde «Mi trabajo»); VER y GESTIONAR, todas y el reparto.
        path: 'definiciones',
        loadComponent: () => import('./modules/admin/pages/admin-definiciones.component').then(m => m.AdminDefinicionesComponent),
        canActivate: [anyPermissionGuard(Permission.DEFINICIONES_CONTESTAR, Permission.DEFINICIONES_VER, Permission.DEFINICIONES_GESTIONAR)]
      },
      {
        // P2.6 — asignar marcas a promotores (scoping del Control de Caducidades)
        path: 'promotores',
        loadComponent: () => import('./modules/dashboard/admin-promoters/admin-promoters.component').then(m => m.AdminPromotersComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PROMOTERS_GESTIONAR)]
      },
      {
        // La cartera de ventas vive en /comercial/cartera (dominio comercial).
        // Redirect para no romper enlaces viejos a /admin/cartera.
        path: 'cartera',
        redirectTo: '/comercial/cartera',
        pathMatch: 'full',
      },
      {
        path: 'roles',
        loadComponent: () => import('./modules/dashboard/admin-catalogs/admin-catalogs.component').then(m => m.AdminCatalogsComponent),
        canActivate: [permissionGuard(Permission.ROLES_VER)]
      },
      // `[PAS.3.1]` Pregúntale a la Suite (ADR-137): llave explícita, sin paso libre de admin (espeja @SinGodMode).
      {
        path: 'agente-suite',
        loadComponent: () => import('./modules/agente-suite/pages/agente-suite.component').then(m => m.AgenteSuiteComponent),
        canActivate: [explicitPermissionGuard(Permission.PLATFORM_AGENTE_PREGUNTAR)]
      },
      // `[TOR.3]` Las torres de control reemplazan a «Salud DB». La ruta vieja redirige: la usan
      // la bandeja de Mi trabajo y el aviso global de salud.
      { path: 'db-health', redirectTo: 'torre/desarrollo', pathMatch: 'full' },
      {
        path: 'torre/sistemas',
        loadComponent: () => import('./modules/dashboard/torres/torre-sistemas.component').then(m => m.TorreSistemasComponent),
        canActivate: [permissionGuard(Permission.PLATFORM_HEALTH_VER)]
      },
      {
        path: 'torre/desarrollo',
        loadComponent: () => import('./modules/dashboard/torres/torre-desarrollo.component').then(m => m.TorreDesarrolloComponent),
        canActivate: [permissionGuard(Permission.PLATFORM_HEALTH_VER)]
      },
      {
        path: 'roles/:role_name/permissions',
        loadComponent: () => import('./modules/dashboard/admin-roles/admin-roles-permissions.component').then(m => m.AdminRolesPermissionsComponent),
        canActivate: [permissionGuard(Permission.ROLES_CONFIGURAR)]
      },
    ]
  },
  {
    /**
     * `[E.13]` Monta el layout común, como los otros 13 proyectos. Tenía un shell propio
     * (header + nav arriba, sin sidebar, sin migaja) y era el ÚNICO que no lo hacía.
     *
     * Lo que gana por montar el layout, medido, no son sólo pixeles:
     *  · el sidebar, la migaja Espacio › Proyecto y la vuelta a "Mi trabajo" dejan de estar
     *    escritos a mano en un archivo aparte;
     *  · hereda el outlet `panel` — el bloque del final de este archivo lo deriva de
     *    `component === LayoutComponent`, así que la pantalla partida nunca le llegó.
     *
     * ⚠️ El shell proveía `MessageService` y pintaba el `p-toast` para sus 5 páginas hijas.
     * El layout NO provee ninguno de los dos (medido): cada página se los da ahora a sí misma,
     * que es lo que hacen las otras 105 de la app.
     */
    path: 'telemarketing',
    // `[AX.16]` La puerta del proyecto ya no exige OPERATE: Facturación TM vive acá y la ven 10
    // roles que no operan el canal (medido en prod 2026-10-29: vendedor_ruta, encargado_tienda,
    // credito_cobranza, facturacion…). OPERATE se exige ahora en cada pantalla del operador.
    canActivate: [televentaGuard],
    component: LayoutComponent,
    children: [
      // `[AX.16]` Índice dinámico: quien sólo ve Facturación aterriza ahí y no rebota en el dashboard.
      { path: '', canActivate: [telemarketingHomeGuard], children: [] },
      // E.4 — Dashboard métricas
      {
        path: 'dashboard',
        canActivate: [permissionGuard(Permission.COMMERCIAL_TELEVENTA_OPERATE)],
        loadComponent: () =>
          import('./modules/televenta/pages/televenta-dashboard.component').then(
            (m) => m.TeleventaDashboardComponent,
          ),
      },
      {
        path: 'queue',
        canActivate: [permissionGuard(Permission.COMMERCIAL_TELEVENTA_OPERATE)],
        loadComponent: () =>
          import('./modules/televenta/pages/televenta-queue.component').then(
            (m) => m.TeleventaQueueComponent,
          ),
      },
      {
        // AX.2 — facturas de telemarketing (vistas en vivo sobre kepler_ods) + anexo imprimible.
        // `[AX.16]` Se mudó de `/comercial/documentos` (ahí queda un redirect).
        path: 'documentos',
        canActivate: [permissionGuard(Permission.COMMERCIAL_SALES_DOCS_VER)],
        loadComponent: () =>
          import('./modules/comercial/pages/comercial-documentos.component').then(
            (m) => m.ComercialDocumentosComponent,
          ),
      },
      {
        // GT.12 — Expedientes: historial de las Guías de Cobranza emitidas. Va DESPUÉS de
        // 'documentos' y como ruta propia (no hija) porque cada tab es una página hermana.
        path: 'documentos/expedientes',
        canActivate: [permissionGuard(Permission.COMMERCIAL_SALES_DOCS_VER)],
        loadComponent: () =>
          import('./modules/comercial/pages/comercial-expedientes.component').then(
            (m) => m.ComercialExpedientesComponent,
          ),
      },
      // La pestaña se llamaba "Reportes" y ahí se seleccionaban las facturas (GT.2). Eso se
      // movió a Facturación TM, que es donde están; el deep-link viejo no se deja roto.
      { path: 'documentos/reportes', redirectTo: 'documentos/expedientes' },
      // [E.12] Cotizaciones de mayoreo. Guard PROPIO: cotizar es otra llave (COMMERCIAL_QUOTES_VER).
      // `[AX.16]` OPERATE va explícito porque antes lo ponía la puerta del proyecto: sin él,
      // supervisor/supervisor_ventas/direccion (QUOTES_VER sin OPERATE) entrarían por primera vez.
      // Abrirles cotizaciones es decisión aparte, no efecto de una mudanza.
      {
        path: 'cotizaciones',
        canActivate: [permissionGuard(Permission.COMMERCIAL_QUOTES_VER), permissionGuard(Permission.COMMERCIAL_TELEVENTA_OPERATE)],
        loadComponent: () =>
          import('./modules/televenta/pages/televenta-quotes.component').then(
            (m) => m.TeleventaQuotesComponent,
          ),
      },
      // [E.12.1] Alta. Va ANTES que cualquier ':id' de cotizaciones y con permiso de GESTIONAR,
      // no el de ver: entrar al alta es empezar a ofrecer precio.
      {
        path: 'cotizaciones/nueva',
        canActivate: [permissionGuard(Permission.COMMERCIAL_QUOTES_GESTIONAR), permissionGuard(Permission.COMMERCIAL_TELEVENTA_OPERATE)],
        loadComponent: () =>
          import('./modules/televenta/pages/televenta-quote-new.component').then(
            (m) => m.TeleventaQuoteNewComponent,
          ),
      },
      {
        /**
         * `[COT.1b]` El detalle: es donde se le cargan los renglones. Hasta ahora NO existía, así
         * que la mesa era un callejón sin salida — se podía crear una cotización y después no se
         * podía abrir, aunque `getOne` y `cancel` ya estuvieran en el servicio.
         *
         * ⚠️ Va DESPUÉS de `cotizaciones/nueva`: un `:id` declarado antes se comería la palabra
         * "nueva" como si fuera un identificador.
         *
         * Permiso de VER y no de GESTIONAR: mirar lo que se cotizó no es ofrecer precio. La
         * pantalla esconde sola los controles de edición cuando falta la llave o la cotización
         * ya no es borrador.
         */
        path: 'cotizaciones/:id',
        canActivate: [permissionGuard(Permission.COMMERCIAL_QUOTES_VER)],
        loadComponent: () =>
          import('./modules/televenta/pages/televenta-quote-detail.component').then(
            (m) => m.TeleventaQuoteDetailComponent,
          ),
      },
      {
        path: 'my',
        canActivate: [permissionGuard(Permission.COMMERCIAL_TELEVENTA_OPERATE)],
        // Reusa el mismo queue component (muestra Mis reservas activas arriba).
        loadComponent: () =>
          import('./modules/televenta/pages/televenta-queue.component').then(
            (m) => m.TeleventaQueueComponent,
          ),
      },
      {
        path: 'lead/:customer_id',
        canActivate: [permissionGuard(Permission.COMMERCIAL_TELEVENTA_OPERATE)],
        loadComponent: () =>
          import('./modules/televenta/pages/televenta-lead.component').then(
            (m) => m.TeleventaLeadComponent,
          ),
      },
      {
        path: 'lead/:customer_id/take-order',
        canActivate: [permissionGuard(Permission.COMMERCIAL_TELEVENTA_OPERATE)],
        loadComponent: () =>
          import('./modules/televenta/pages/televenta-take-order.component').then(
            (m) => m.TeleventaTakeOrderComponent,
          ),
      },
      // E.12 — Cotizaciones de mayoreo
      /**
       * `[COT.1b]` Acá vivía una SEGUNDA declaración de `path: 'cotizaciones'` en este mismo
       * `children`. Angular toma la primera, así que era código muerto — y era la **más
       * permisiva**: su `anyPermissionGuard(QUOTES_VER, TELEVENTA_OPERATE)` habría vuelto
       * decorativo el permiso nuevo (cualquiera que opere telemarketing entraría sin la llave
       * de cotizar). Se borró: dos guards que dicen proteger la misma URL, y el que alguien lee
       * segundo es el que nunca corre. Queda el `permissionGuard(COMMERCIAL_QUOTES_VER)` exacto
       * de arriba. La fase lo había anotado en `FASE_E12` §6 y seguía vivo.
       */
    ],
  },
  {
    // E.9 — la ruta canónica es /telemarketing (el ERP, el rol de prod y toda la pantalla
    // llaman así al canal). `/televenta/*` sigue viva como redirect porque hay enlaces
    // guardados y marcadores: el `**` conserva los segmentos, así que
    // /televenta/lead/123/take-order aterriza en /telemarketing/lead/123/take-order.
    // Sin componente a propósito: no debe existir una segunda copia de la pantalla en la
    // URL vieja — una sola URL canónica.
    //
    // Devuelve UrlTree, no string: un `redirectTo` FUNCIONAL que devuelve string **tira los
    // query params** (el `redirectTo` estático sí los conserva — la asimetría no está en la
    // doc y la cazó el spec). Con el UrlTree armado a mano viajan query params y fragment.
    path: 'televenta',
    children: [
      {
        path: '**',
        redirectTo: ({ url, queryParams, fragment }) =>
          inject(Router).createUrlTree(['/telemarketing', ...url.map((s) => s.path)], {
            queryParams,
            fragment: fragment ?? undefined,
          }),
      },
    ],
  },
  {
    // Módulo Reparto — personal de tienda: asignar pedidos a domicilio + cortes de caja.
    path: 'reparto',
    canActivate: [repartoGuard],
    component: LayoutComponent,
    children: [
      // `[SU.2.1]` El índice ya no manda fijo a 'asignar': quien sólo tiene Surtido rebotaría.
      { path: '', canActivate: [repartoHomeGuard], children: [] },
      // ⚠️ Las 4 pantallas de a domicilio ganan su `permissionGuard`. No lo tenían porque el
      // guard del proyecto exigía REPARTO_DESPACHAR para todo `/reparto` y hacía de control
      // único; al abrir la puerta para Surtido, sin esto alguien con COMMERCIAL_PICKING_VER
      // entraría a los cortes del repartidor.
      {
        path: 'asignar',
        loadComponent: () =>
          import('./modules/reparto/pages/home-delivery-dispatch.component').then((m) => m.HomeDeliveryDispatchComponent),
        canActivate: [permissionGuard(Permission.REPARTO_DESPACHAR)],
      },
      {
        path: 'pedidos-whatsapp',
        loadComponent: () =>
          import('./modules/reparto/pages/whatsapp-orders.component').then((m) => m.WhatsAppOrdersComponent),
        canActivate: [permissionGuard(Permission.REPARTO_DESPACHAR)],
      },
      {
        path: 'seguimiento',
        loadComponent: () =>
          import('./modules/reparto/pages/home-delivery-tracking.component').then((m) => m.HomeDeliveryTrackingComponent),
        canActivate: [permissionGuard(Permission.REPARTO_DESPACHAR)],
      },
      {
        path: 'cortes',
        loadComponent: () =>
          import('./modules/reparto/pages/rider-liquidation.component').then((m) => m.RiderLiquidationComponent),
        canActivate: [permissionGuard(Permission.REPARTO_DESPACHAR)],
      },
      {
        // Fase SU (ADR-067) — Surtido: UNA pantalla para UNA persona (arma el recorrido, lo
        // camina, lo cierra). Vive en Reparto porque prepara lo que se reparte.
        path: 'surtido',
        loadComponent: () =>
          import('./modules/reparto/pages/reparto-surtido.component').then((m) => m.RepartoSurtidoComponent),
        canActivate: [permissionGuard(Permission.COMMERCIAL_PICKING_VER)],
      },
    ],
  },
  {
    path: '',
    redirectTo: '/projects',
    pathMatch: 'full'
  },
  {
    // 403. Dentro del layout, igual que el 404: el sidebar es la salida.
    // Recibe ?from= (ruta vedada) y ?perm= (permiso que faltó) del guard.
    path: 'sin-acceso',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./modules/errors/forbidden.component').then((m) => m.ForbiddenComponent),
      },
    ],
  },
  {
    // 404. Va DENTRO del layout: el sidebar es la salida más rápida, y como el
    // layout deduce el proyecto leyendo la URL, un 404 bajo /comercial/… sale con
    // el menú de Comercial al lado. Antes esto redirigía a /login, que con la
    // sesión viva se leía como "se te cayó la sesión" por un dedazo en la URL.
    // Sin sesión, authGuard sigue mandando a /login, que es lo correcto.
    path: '**',
    canActivate: [authGuard],
    component: LayoutComponent,
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./modules/errors/not-found.component').then((m) => m.NotFoundComponent),
      },
    ],
  }
];

/**
 * `[MT.5]` — El PANEL de la pantalla partida, **en la RAÍZ**.
 *
 * ⛔ Antes este bloque le colgaba un aux route `panel` a cada una de las 12
 * áreas. Funcionaba mientras no te movieras de área, y se caía en cuanto te
 * movías: el outlet vivía DENTRO del área, así que al ir a «Mi trabajo»
 * (`/projects`, que ni siquiera usa el layout) no había dónde dibujar el panel
 * y la partición se perdía entera. Reportado por Edgar el 2026-10-16.
 *
 * ── Por qué la raíz lo arregla sin tocar un solo enlace ──────────────────────
 * `createUrlTree` **conserva los outlets que los comandos no nombran, en el
 * grupo donde están**. Con el panel colgando del área, saltar a otra área arma
 * un grupo nuevo y el panel no viaja. Con el panel colgando de la raíz es
 * hermano del outlet primario, así que cualquier navegación que no lo nombre
 * lo deja intacto. Medido sobre el router real:
 *
 *   panel en el ÁREA  → createUrlTree(['/projects']) = '/projects'            (se pierde)
 *   panel en la RAÍZ  → createUrlTree(['/projects']) = '/projects(panel:…)'  (sobrevive)
 *
 * O sea que el sidebar, las migas y el botón de Mi trabajo no cambian: siguen
 * siendo `routerLink` normales.
 *
 * ⚠️ La FORMA de la URL del split cambia con esto:
 *   antes  /comercial/(command-center//panel:comercial/command-center)
 *   ahora  /comercial/command-center(panel:comercial/command-center)
 * Un split viejo guardado en favoritos ya no matchea. Se asume: una URL de
 * pantalla partida se arma haciendo clic, no se guarda.
 *
 * ── Por qué no cuesta nada mientras nadie parta la pantalla ──────────────────
 * Es UN objeto de ruta con `loadChildren`: el espejo no se arma hasta que el
 * router tiene que resolver un segmento del outlet `panel`, o sea hasta que
 * alguien abre algo al lado. Y no toca el matching del outlet primario: una
 * ruta con `outlet` sólo se considera para ESE outlet.
 *
 * ⚠️ El shell NO dibuja chrome — ni barra, ni sidebar, ni padding. Envuelve
 * también a `login`, `captura/:token` y `firmar`, y ahí el panel mide 0: una
 * pantalla sin sesión se ve exactamente igual que antes.
 */
export const rutasDeLaApp: Routes = [
  {
    path: '',
    component: SplitShellComponent,
    children: [
      ...routes,
      { matcher: soloSiPidenPanel, outlet: 'panel', loadChildren: () => rutasDelPanel(routes, esArea) },
    ],
  },
];
