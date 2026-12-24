import { inject } from '@angular/core';
import { Router, CanActivateFn } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { PermissionsService } from '../services/permissions.service';
import { Permission } from '../constants/permissions';
import { findProject } from '../constants/suite-map';
import { loginUrlTree } from '../auth/login-redirect';
import { primeraPestanaVisible } from '../../shared/components/page-tabs/pestanas-de-area';
import { GASTOS_TABS } from '../../modules/finanzas/gastos-tabs';

/**
 * Redirección a la pantalla de 403 con el contexto necesario para explicarla.
 *
 * Antes cada denegación mandaba MUDO a /dashboard o /dashboard/captures: el
 * usuario hacía clic, aparecía en otro lado, y no sabía si le faltaba permiso,
 * si la sección se había movido o si le había errado. Se lleva `from` (a dónde
 * iba) y `perm` (qué permiso faltó) para que la pantalla lo diga en castellano.
 */
const denied = (router: Router, url: string, perm?: Permission) =>
  router.createUrlTree(['/sin-acceso'], {
    queryParams: { from: url, perm: perm ?? null },
  });

export const permissionGuard = (requiredPermission: Permission): CanActivateFn => {
  return (_route, state) => {
    const authService = inject(AuthService);
    const perms = inject(PermissionsService);
    const router = inject(Router);

    if (!authService.isAuthenticated) {
      return loginUrlTree(router, state.url, 'required');
    }

    // Gate por CLAVE EXACTA del permiso (espeja al backend, que ya no colapsa
    // Permission→subject) o god-mode de plataforma. Antes aceptaba
    // `can('read', subject)`, lo que mostraba nav que el API ahora 403ea.
    //
    // `[ID.30]` Lee `PermissionsService`, no `authService.user()?.permissions`.
    // Los tres guards leían el mapa **decodificado del JWT** y usaban el
    // servicio sólo para `isAdmin()`, así que había dos fuentes para la misma
    // pregunta. Hoy da igual —el servicio se llena con ese mismo mapa— pero es
    // la condición para que sacar el permiso del token sea cambiar UNA carga y
    // no cazar tres lecturas repartidas.
    if (!perms.has(requiredPermission)) {
      return denied(router, state.url, requiredPermission);
    }

    return true;
  };
};

/**
 * `[PAS.3.1]` La clave EXPLÍCITA, sin el paso libre de admin/superadmin: espeja a `@SinGodMode()` del
 * servidor. Para lo que un administrador no debe abrir sólo por su rol (el agente lee nómina y banco).
 */
export const explicitPermissionGuard = (requiredPermission: Permission): CanActivateFn => {
  return (_route, state) => {
    const authService = inject(AuthService);
    const perms = inject(PermissionsService);
    const router = inject(Router);
    if (!authService.isAuthenticated) return loginUrlTree(router, state.url, 'required');
    return perms.hasExplicit(requiredPermission) ? true : denied(router, state.url, requiredPermission);
  };
};

/**
 * Variante OR: deja pasar si el usuario tiene CUALQUIERA de los permisos.
 * Útil para superficies que sirven a dos roles (ej. Mapa de Campo: tracking
 * con RUTAS_VER o inteligencia comercial con COMMERCIAL_MAP_VER).
 */
export const anyPermissionGuard = (...requiredPermissions: Permission[]): CanActivateFn => {
  return (_route, state) => {
    const authService = inject(AuthService);
    const perms = inject(PermissionsService);
    const router = inject(Router);

    if (!authService.isAuthenticated) {
      return loginUrlTree(router, state.url, 'required');
    }

    // `[ID.30]` Una sola fuente: `hasAny` ya resuelve god-mode + clave exacta.
    if (!perms.hasAny(...requiredPermissions)) {
      // Se nombra el primero: con varios permisos alternativos, cualquiera
      // alcanza, y pedir uno concreto es más accionable que listarlos todos.
      return denied(router, state.url, requiredPermissions[0]);
    }

    return true;
  };
};

/**
 * Landing de un proyecto (índice): redirige a la primera superficie que el rol
 * puede ver, en orden de prioridad. Antes los índices redirigían SIEMPRE a una
 * página fija (command-center/inventory/dashboard) que exige un permiso — un rol
 * acotado a un solo reporte quedaba rebotado y sin forma de llegar a su página.
 * Devuelve un UrlTree (redirección) siempre; el componente nunca se renderiza.
 */
export interface LandingCandidate {
  perm: Permission;
  url: string;
}

/**
 * `[SN.4]` — Candidatos de un landing: los ESCRITOS A MANO primero (llevan el orden que el
 * negocio decidió: "el trabajo del almacén empieza en el censo", "Pedido antes de Existencia")
 * y, detrás, TODOS los permisos de los módulos con ruta del proyecto en `AUTHZ_TREE` que la lista
 * a mano no cubra, apuntando a la ruta de su módulo.
 *
 * Por qué: la landing (`/projects`, ADR-061) abre un proyecto a quien tenga CUALQUIER clave de
 * sus módulos. Si el guard del índice sólo conoce una lista corta, la puerta que la landing abre
 * rebota en `denied()` — medido en prod (2026-09-10): 32 cajeros con sólo
 * `FINANCE_EXPENSES_CAPTURAR` habrían caído en `/sin-acceso` porque `/finanzas` mandaba fijo a
 * `egresos`. Con el relleno derivado, la cobertura es por construcción: cada clave que abre el
 * proyecto tiene un candidato. Lo que el relleno NO garantiza es que la ruta del módulo acepte
 * esa clave (el árbol y los guards de ruta pueden discrepar) — eso lo vigila
 * `landing-guards.spec.ts`, con la deuda declarada por nombre.
 */
export function withTreeCandidates(projectId: string, hand: LandingCandidate[]): LandingCandidate[] {
  const seen = new Set<Permission>(hand.map((c) => c.perm));
  const out = [...hand];
  for (const mod of findProject(projectId)?.modules ?? []) {
    if (!mod.route) continue;
    for (const perm of [...mod.view, ...mod.manage]) {
      if (seen.has(perm)) continue;
      seen.add(perm);
      out.push({ perm, url: mod.route });
    }
  }
  return out;
}

export const landingRedirectGuard = (
  candidates: LandingCandidate[],
  fallbackUrl: string,
): CanActivateFn => (_route, state) => {
  const authService = inject(AuthService);
  const perms = inject(PermissionsService);
  const router = inject(Router);

  if (!authService.isAuthenticated) return router.parseUrl('/login');

  // `[ID.30]` Misma fuente única que los otros dos guards.
  for (const c of candidates) {
    if (perms.has(c.perm)) return router.parseUrl(c.url);
  }

  /**
   * `[AUTHZ.6]` Sin candidato: el fallback es una página FIJA que a su vez exige un permiso, así
   * que mandar ahí a quien no empató produce un segundo rebote y termina en un lugar que no
   * explica nada. Le pasó al `almacenista`: `/almacen` → fallback `/almacen/inventory` →
   * `permissionGuard(COMMERCIAL_INVENTORY_VER)` → fuera.
   *
   * El fallback se reserva para quien SÍ puede abrirlo (god-mode ya salió arriba por el primer
   * candidato; esto cubre el caso de un proyecto cuyos candidatos todavía no están declarados).
   * Al resto se le dice qué le falta, nombrando el primer candidato — que es la puerta principal
   * del proyecto y la respuesta accionable a "¿por qué no puedo entrar?".
   */
  const puedeElFallback = candidates.length === 0;
  if (puedeElFallback) return router.parseUrl(fallbackUrl);
  return denied(router, state.url, candidates[0].perm);
};

/**
 * `[SN.4]` — Candidatos por proyecto, EXPORTADOS para que `landing-guards.spec.ts` pueda
 * comprobar dos cosas que un guard encerrado en un closure no deja ver: que cada clave que abre
 * el proyecto desde la landing tiene un candidato, y que la ruta del candidato acepta esa clave.
 */
export const COMERCIAL_LANDING: LandingCandidate[] = withTreeCandidates('comercial', [
  { perm: Permission.COMMERCIAL_ANALYTICS_VER, url: '/comercial/command-center' },
  { perm: Permission.COMMERCIAL_ORDERS_VER, url: '/comercial/orders' },
  { perm: Permission.COMMERCIAL_CUSTOMERS_VER, url: '/comercial/customers' },
  { perm: Permission.COMMERCIAL_PRICING_VER, url: '/comercial/pricing' },
  { perm: Permission.COMMERCIAL_PRICE_EXPERIMENT_VER, url: '/comercial/precios/experimentos' },
  { perm: Permission.COMMERCIAL_MARGIN_ENGINE_VER, url: '/comercial/precios/motor' },
  { perm: Permission.COMMERCIAL_SELLOUT_VER, url: '/comercial/sell-out' },
  { perm: Permission.COMMERCIAL_SALIDAS_VER, url: '/comercial/salidas' },
  { perm: Permission.COMMERCIAL_ROUTE_SALES_VER, url: '/comercial/ventas-por-ruta' },
  // `[AX.16]` COMMERCIAL_SALES_DOCS_VER salió: Facturación TM es del proyecto Telemarketing.
  { perm: Permission.COMMERCIAL_CUSTOMERS360_VER, url: '/comercial/customers-360' },
  { perm: Permission.COMMERCIAL_HISTORICAL_VER, url: '/comercial/historical' },
  { perm: Permission.COMMERCIAL_VENDOR_SALES_VER, url: '/comercial/vendor-sales' },
  // `[SN.4]` Medido en prod: `contabilidad` (2 usuarios) entra a Ventas sólo por COMISIONES, y
  // ninguna de las 12 de arriba la cubría → `denied()`.
  { perm: Permission.COMMERCIAL_COMMISSIONS_VER, url: '/comercial/comisiones' },
  // `[RD.57]` COMMERCIAL_ROUTE_PROFIT_VER NO va a mano: `withTreeCandidates` lo deriva del
  // nodo `route-profit` de `authz-tree.ts`, que ya trae su ruta. Ponerlo acá además sería una
  // segunda copia de la misma decisión, y el candado exige que no se repita la clave.
  { perm: Permission.COMMERCIAL_SELLOUT_ANALYSIS_VER, url: '/comercial/analisis' },
  { perm: Permission.COMMERCIAL_CARTERA_VER, url: '/comercial/cartera' },
  { perm: Permission.COMMERCIAL_THOT_VER, url: '/comercial/thot-chat' },
  { perm: Permission.ROUTE_CONTROL_VER, url: '/comercial/route-tickets' },
]);

/**
 * `[PR.V2]` Landing de `/comercial/precios` — Control de margen.
 *
 * ⚠️ **El destino NO puede ser fijo.** Medido en prod: 5 roles ven las dos pestañas, pero
 * `compras` y `finanzas` ven **sólo el motor** y `telemarketing` ve **sólo los experimentos**.
 * Un `redirectTo: 'motor'` rebotaría a `telemarketing` contra su propio guard — que es
 * exactamente `[AUTHZ.6]`, el rebote que `landing-guards.spec` existe para impedir.
 *
 * `GESTIONAR` va como candidato propio: hay roles con GESTIONAR y sin VER, y sin esta fila
 * caerían al fallback.
 */
export const PRECIOS_LANDING: LandingCandidate[] = [
  { perm: Permission.COMMERCIAL_MARGIN_ENGINE_VER, url: '/comercial/precios/motor' },
  { perm: Permission.COMMERCIAL_PRICE_EXPERIMENT_VER, url: '/comercial/precios/experimentos' },
  { perm: Permission.COMMERCIAL_PRICE_EXPERIMENT_GESTIONAR, url: '/comercial/precios/experimentos' },
];

/** Landing de `/comercial/precios`. */
export const preciosHomeGuard: CanActivateFn = landingRedirectGuard(PRECIOS_LANDING, '/comercial/precios/motor');

/** Landing de `/comercial`. */
export const comercialHomeGuard: CanActivateFn = landingRedirectGuard(COMERCIAL_LANDING, '/comercial/command-center');

/** `[MKT.0]` Promociones y Promos ERP salieron de COMERCIAL_LANDING y viven acá. */
export const MKT_LANDING: LandingCandidate[] = withTreeCandidates('mkt', [
  // `[PAM.1.5]` R1.1 Quien gestiona acuerdos abre en el calendario del mes; quien sólo ve sigue en el Ranking.
  { perm: Permission.MKT_AGREEMENTS_GESTIONAR, url: '/mkt/calendario' },
  // [MKT.11] El ranking semanal es la superficie que Mercadotecnia usa; el motor de promociones está vacío.
  { perm: Permission.MKT_AGREEMENTS_VER, url: '/mkt/ranking' },
  // [MKT.57] Los descuentos de caja (datos reales) antes que el motor de la Suite (0 filas).
  { perm: Permission.COMMERCIAL_ERP_PROMOS_VER, url: '/mkt/erp-promos' },
  { perm: Permission.COMMERCIAL_PROMOTIONS_VER, url: '/mkt/promotions' },
]);

/** Landing de `/mkt`. */
export const mktHomeGuard: CanActivateFn = landingRedirectGuard(MKT_LANDING, '/mkt/promotions');

export const ALMACEN_LANDING: LandingCandidate[] = withTreeCandidates('almacen', [
  // El trabajo del almacén empieza en el CENSO, así que Existencia va primera.
  { perm: Permission.EXISTENCIA_VER, url: '/almacen/inventory/existencia' },
  { perm: Permission.COMMERCIAL_INVENTORY_VER, url: '/almacen/inventory' },
  { perm: Permission.COMMERCIAL_WAREHOUSES_VER, url: '/almacen/warehouses' },
  { perm: Permission.COMMERCIAL_DEADSTOCK_VER, url: '/almacen/dead-stock' },
  { perm: Permission.COMMERCIAL_INVHEALTH_VER, url: '/almacen/inventory-health' },
  // `[SM.9]` El Cuadre se mudó a Finanzas: su candidatura vive ahora en FINANZAS_LANDING.
  // Ojo — quien sólo tenga `RECONCILIATION_VER` ya no es candidato a aterrizar en `/almacen`,
  // que es justo lo correcto: nunca tuvo un permiso de almacén.
  // `[AUTHZ.6]` El piso de almacén. Ninguno de estos era candidato, así que el `almacenista`
  // caía al fallback `/almacen/inventory` — que exige `_INVENTORY_VER`, el permiso que NO tiene
  // — y de ahí a `/sin-acceso`. Su landing es el trabajo del día: los vales por recibir.
  // `[CE.2.2]` Aterrizaba en la estación vieja de vales, que cerraba sin pedir una sola fecha; el
  // Andén estaba oculto del menú y era la puerta correcta. Ahora el almacenista entra al Andén.
  { perm: Permission.COMMERCIAL_INVENTORY_RECIBIR, url: '/almacen/entradas' },
  { perm: Permission.COMMERCIAL_INVENTORY_SUPERVISAR, url: '/almacen/inventory/sessions' },
  // `[IC.23]` El encargado de sucursal: su trabajo del día es armar el equipo del conteo. Va
  // DESPUÉS de SUPERVISAR a propósito — los 5 roles que tienen las dos claves no cambian de
  // aterrizaje. Antes `encargado_tienda` (sólo `_VER`) caía al fallback `/almacen/inventory`,
  // que es la consola de AJUSTE de stock: abrible, pero no es su trabajo.
  { perm: Permission.COMMERCIAL_INVENTORY_ASIGNAR, url: '/almacen/inventory/sessions' },
  // `[SN.4]` Decía `/almacen/inventory/sessions`, que exige SUPERVISAR: el contador (sólo CONTAR)
  // rebotaba en el índice. Su pantalla es la del handheld. Lo destapó `landing-guards.spec.ts`.
  { perm: Permission.COMMERCIAL_INVENTORY_CONTAR, url: '/almacen/inventory/count' },
  { perm: Permission.COMMERCIAL_EXPIRY_VER, url: '/almacen/inventory/caducidades' },
  { perm: Permission.COMMERCIAL_MOVEMENTS_VER, url: '/almacen/movimientos' },
  { perm: Permission.COMMERCIAL_PREVENTION_VER, url: '/almacen/prevencion' },
  // `[GP.4]` El piso de pedidos. Sin estos, `withTreeCandidates` mandaba al `surtidor` y al
  // `checador` (que también traen `ALMACEN_UBICACIONES_VER`) al Mapa de Ubicaciones, que va antes
  // en el árbol. Van AL FINAL: quien tiene cualquier clave de arriba no cambia de aterrizaje.
  { perm: Permission.COMMERCIAL_PICKING_GESTIONAR, url: '/almacen/surtir' },
  { perm: Permission.ALMACEN_CHECADO_GESTIONAR, url: '/almacen/checar' },
  // `[GP.12.3]` «Reintentar» vive en Por capturar, no en el Tablero: el árbol lo mandaba a `/almacen/pedidos`,
  // que no acepta esta clave, y quien sólo la tuviera rebotaba.
  { perm: Permission.ALMACEN_KEPLER_REINTENTAR, url: '/almacen/pedidos-por-capturar' },
  // `[SDB.1]` Quien sólo VE las salidas de bodega (encargado de tienda, supervisor) entra a la lista del día: el árbol
  // lo mandaba a registrar, que exige la otra llave, y rebotaba. Va al final: no cambia el aterrizaje de nadie más.
  { perm: Permission.ALMACEN_SALIDAS_BODEGA_VER, url: '/almacen/salidas-bodega/dia' },
]);

/** Landing de `/almacen`. */
export const almacenHomeGuard: CanActivateFn = landingRedirectGuard(ALMACEN_LANDING, '/almacen/inventory');

/**
 * `[SU.2.1]` Landing de `/reparto`. El índice mandaba fijo a `asignar`, que exige
 * `REPARTO_DESPACHAR`: al sumarse **Surtido** (Fase SU) con su propio permiso, quien sólo tiene
 * ése habría rebotado a `/projects` sin ver nunca su pantalla. Medido: `almacenista` tiene
 * `REPARTO_DESPACHAR` en **false explícito**.
 */
export const REPARTO_LANDING: LandingCandidate[] = withTreeCandidates('reparto', [
  { perm: Permission.REPARTO_DESPACHAR, url: '/reparto/asignar' },
  { perm: Permission.COMMERCIAL_PICKING_VER, url: '/reparto/surtido' },
]);

/** Landing de `/reparto`. El fallback es Surtido: es la única pantalla del proyecto que hoy
 *  alcanza el piso de almacén, y mandar a `asignar` a quien no puede abrirlo es el rebote. */
export const repartoHomeGuard: CanActivateFn = landingRedirectGuard(REPARTO_LANDING, '/reparto/asignar');

/**
 * `[AX.16]` Landing de `/telemarketing`. Antes era `redirectTo: 'dashboard'` fijo, y bastaba
 * porque la puerta del proyecto exigía OPERATE. Desde que Facturación TM vive acá, 10 roles que
 * no operan el canal entran por la puerta (medido en prod 2026-10-29) y el dashboard los rebotaría.
 *
 * ⛔ Sin `withTreeCandidates` a propósito: el módulo `televenta` del árbol apunta a `/telemarketing`
 * (la raíz), y un candidato a la raíz es este mismo índice — un bucle. Por eso tampoco entra a
 * `LANDINGS_BY_PROJECT` (`televenta` sigue en `conGuardPropio` de `landing-guards.spec.ts`).
 */
export const TELEMARKETING_LANDING: LandingCandidate[] = [
  { perm: Permission.COMMERCIAL_TELEVENTA_OPERATE, url: '/telemarketing/dashboard' },
  { perm: Permission.COMMERCIAL_SALES_DOCS_VER, url: '/telemarketing/documentos' },
];

export const telemarketingHomeGuard: CanActivateFn = landingRedirectGuard(TELEMARKETING_LANDING, '/telemarketing/dashboard');

export const COMPRAS_LANDING: LandingCandidate[] = withTreeCandidates('compras', [
  { perm: Permission.COMPRAS_PEDIDO_VER, url: '/compras/pedido' },
  // Acá va DESPUÉS de Pedido a propósito: el trabajo del comprador empieza en el pedido, y
  // moverlo cambiaría dónde aterriza todo el equipo de compras sin que nadie lo pidiera.
  { perm: Permission.EXISTENCIA_VER, url: '/compras/existencia' },
  { perm: Permission.COMPRAS_REQUISICIONES_VER, url: '/compras/requisiciones' },
  { perm: Permission.COMPRAS_ORDENES_VER, url: '/compras/ordenes' },
  // `[SN.4]` `/compras/entradas` (la bandeja de PDFs) exige GESTIONAR desde RE.17: quien sólo
  // LEE entradas aterriza en el control, que es la vista de lectura. Lo destapó el spec.
  { perm: Permission.COMPRAS_ENTRADAS_GESTIONAR, url: '/compras/entradas' },
  { perm: Permission.COMPRAS_ENTRADAS_VER, url: '/compras/entradas/control' },
  { perm: Permission.COMPRAS_RED_VER, url: '/compras/red' },
  { perm: Permission.COMPRAS_HALLAZGOS_VER, url: '/compras/hallazgos' },
  // `/compras/compras-360` y `/compras/costo-por-compra` son redirects (RE.20.1, RE.47); el destino real es revision-facturas.
  { perm: Permission.COMPRAS_360_VER, url: '/compras/revision-facturas' },
  { perm: Permission.COMPRAS_COSTO_NETO_VER, url: '/compras/costo-neto' },
  { perm: Permission.COMPRAS_COSTO_ESTANDAR_VER, url: '/compras/costo-estandar' },
  { perm: Permission.COMPRAS_DESCUENTOS_VER, url: '/compras/descuentos' },
  { perm: Permission.COMPRAS_PROVEEDORES_VER, url: '/compras/proveedores' },
  { perm: Permission.COMPRAS_CATEGORIAS_VER, url: '/compras/categorias' },
  // [CAT.1] El catálogo vino de Ventas. Va al final: quien además tenga cualquier permiso
  // operativo sigue aterrizando donde aterrizaba, y a nadie se le mueve el piso.
  { perm: Permission.COMMERCIAL_PRODUCTS_VER, url: '/compras/catalogo' },
]);

/** Landing de `/compras`: manda a la primera vista accesible del rol (no fijo a Pedido).
 * Un rol con permisos granulares que NO incluya COMPRAS_PEDIDO_VER (p.ej. solo Entradas)
 * antes caía en /compras → /compras/pedido → rebote al home. Ahora aterriza en su submódulo. */
export const comprasHomeGuard: CanActivateFn = landingRedirectGuard(COMPRAS_LANDING, '/compras/pedido');

export const LOGISTICA_LANDING: LandingCandidate[] = withTreeCandidates('logistica', [
  { perm: Permission.LOGISTICS_SHIPMENTS_VER, url: '/logistica/dashboard' },
  { perm: Permission.LOGISTICS_FLEET_VER, url: '/logistica/fleet' },
  { perm: Permission.LOGISTICS_PAYROLL_VER, url: '/logistica/payroll' },
  { perm: Permission.LOGISTICS_EXPENSES_VER, url: '/logistica/costs' },
  { perm: Permission.LOGISTICS_TRANSFERS_VER, url: '/logistica/traspasos' },
  // `[SN.4]` Faltaban: un rol con sólo Guías o sólo Gasto de flota rebotaba en el índice.
  { perm: Permission.LOGISTICS_GUIDES_VER, url: '/logistica/guides' },
  { perm: Permission.LOGISTICS_ROUTE_EXPENSES_VER, url: '/logistica/gasto-ruta' },
  // [EMB.56] El chofer sólo tiene la guía de reparto: sin esto rebotaría al índice.
  { perm: Permission.LOGISTICS_GUIA_REPARTO_VER, url: '/logistica/guia-reparto' },
]);

/** Landing de `/logistica`. */
export const logisticaHomeGuard: CanActivateFn = landingRedirectGuard(LOGISTICA_LANDING, '/logistica/dashboard');

/**
 * `[SN.4]` Landing de `/finanzas`. Antes: `redirectTo: 'egresos'` FIJO, que exige
 * FINANCE_EXPENSES_VER. Medido en prod: 32 cajeros + 19 promotores de ruta tienen SOLO
 * FINANCE_EXPENSES_CAPTURAR (capturan comprobantes de gasto) → la landing les abre Finanzas y el
 * índice los mandaba a `/sin-acceso`. Egresos sigue primero para no moverle el aterrizaje a
 * nadie que ya entraba.
 */
export const FINANZAS_LANDING: LandingCandidate[] = withTreeCandidates('finanzas', [
  { perm: Permission.FINANCE_EXPENSES_VER, url: '/finanzas/egresos' },
  { perm: Permission.FINANCE_BANK_VER, url: '/finanzas/bancos' },
  { perm: Permission.FINANCE_COLLECTIONS_VER, url: '/finanzas/cobranza' },
  { perm: Permission.FINANCE_RECEIVABLES_VER, url: '/finanzas/cartera' },
  { perm: Permission.FINANCE_PAYMENTS_VER, url: '/finanzas/pagos-comprobantes' },
  { perm: Permission.FINANCE_AI_CHAT, url: '/finanzas/hallazgos' },
  // `[GX.83]` Al área de Gastos (sus pestañas), no a la pantalla de capturar un folio.
  { perm: Permission.FINANCE_EXPENSES_CAPTURAR, url: '/finanzas/gastos-inicio' },
  // `[SM.9]` Llegó de ALMACEN_LANDING con el Cuadre. El rol de prevención (sólo
  // `RECONCILIATION_VER`) aterriza acá; sin esta línea rebotaría al fallback
  // `/finanzas/egresos`, que exige un permiso que no tiene, y de ahí a /sin-acceso.
  { perm: Permission.RECONCILIATION_VER, url: '/finanzas/cuadre' },
]);
export const finanzasHomeGuard: CanActivateFn = landingRedirectGuard(FINANZAS_LANDING, '/finanzas/egresos');

/**
 * Puerta del submódulo **Cartera**, que desde 2026-09-18 tiene DOS vistas bajo un solo tab:
 * `/finanzas/cartera` (lo que te deben) y `/finanzas/cobranza` (lo que te pagaron).
 *
 * El tab tiene que apuntar a una sola URL, y las dos vistas exigen permisos DISTINTOS
 * (`FINANCE_RECEIVABLES_VER` y `FINANCE_COLLECTIONS_VER`). Con un `permissionGuard` pelado,
 * quien sólo tuviera cobranza vería el tab —el tab usa `anyOf`— y al abrirlo REBOTARÍA.
 * Ese rebote ya se pagó una vez: en SN.0 mandaba a 32 cajeros a `/sin-acceso` desde un
 * índice que sí les mostraba la entrada.
 *
 * Así que esto no es un `permissionGuard` más: **deja pasar a quien puede ver cartera, y
 * al que sólo puede ver cobranza lo manda a su mitad** en vez de negarle. Al que no tiene
 * ninguna de las dos se le niega igual que antes — no afloja nada.
 *
 * ⚠️ No usa `landingRedirectGuard`: ése SIEMPRE redirige, y acá el primer candidato es la
 * ruta misma (se redirigiría a sí misma en bucle).
 */
export const carteraEntryGuard: CanActivateFn = (_route, state) => {
  const authService = inject(AuthService);
  const perms = inject(PermissionsService);
  const router = inject(Router);

  if (!authService.isAuthenticated) return router.parseUrl('/login');
  if (perms.has(Permission.FINANCE_RECEIVABLES_VER)) return true;
  if (perms.has(Permission.FINANCE_COLLECTIONS_VER)) return router.parseUrl('/finanzas/cobranza');
  return denied(router, state.url, Permission.FINANCE_RECEIVABLES_VER);
};

/**
 * `[GX.83]` **Puerta del área Gastos.** La tarjeta «Gastos» de «Mi trabajo» y la entrada a Finanzas
 * llevaban a `/finanzas/gastos` (capturar un folio) en vez de a las pantallas de gastos. Ahora llevan
 * acá, y esto manda a la PRIMERA pestaña que la persona ve —la misma regla que la barra
 * (`pestanas-de-area.ts`) y que la entrada del menú—: quien firma cae en Aprobación, quien sólo
 * captura en Mis gastos. Sin ninguna pestaña, se niega como cualquier ruta.
 */
export const gastosAreaEntryGuard: CanActivateFn = (_route, state) => {
  const authService = inject(AuthService);
  const perms = inject(PermissionsService);
  const router = inject(Router);
  if (!authService.isAuthenticated) return router.parseUrl('/login');
  const primera = primeraPestanaVisible(GASTOS_TABS, (p) => perms.has(p));
  return primera ? router.parseUrl(primera.route) : denied(router, state.url, Permission.FINANCE_EXPENSES_VER);
};

/** `[SN.4]` Landing de `/contabilidad`. Antes: `redirectTo: 'listas-sat'` fijo (exige FISCAL_LISTAS_VER). */
export const CONTABILIDAD_LANDING: LandingCandidate[] = withTreeCandidates('contabilidad', [
  // `[CPA.10]` PRIMERO la bandeja. Medido 2026-10-12: el rol `contabilidad` hizo 3,604 llamadas
  // en 10 días y CERO a `/api/fiscal/*` — aterrizaban en «Listas SAT», que es un visor fiscal y
  // no su trabajo. `FISCAL_CONTAB_VER` ya lo tienen, así que esto NO agrega puerta a nadie: sólo
  // cambia dónde cae quien YA podía entrar. Quien no lo tenga sigue cayendo donde caía.
  // ⚠️ Es la MISMA clave que antes mandaba a `/contabilidad/contabilidad`, movida — no una
  // entrada nueva: dos candidatos con la misma clave dejan al segundo muerto, y el candado de
  // `[SN.4]` lo prohíbe.
  { perm: Permission.FISCAL_CONTAB_VER, url: '/contabilidad/mi-cierre' },
  { perm: Permission.FISCAL_LISTAS_VER, url: '/contabilidad/listas-sat' },
  { perm: Permission.FISCAL_CFDI_VER, url: '/contabilidad/cfdi' },
  { perm: Permission.FISCAL_PURCHASE_BOOK_VER, url: '/contabilidad/movimientos-no-asociados' },
  { perm: Permission.FISCAL_FACTURAR_VER, url: '/contabilidad/facturar' },
  { perm: Permission.FISCAL_CONCILIACION_VER, url: '/contabilidad/conciliacion' },
  { perm: Permission.FISCAL_DIOT_VER, url: '/contabilidad/diot' },
  { perm: Permission.FISCAL_DESCARGA_VER, url: '/contabilidad/descarga' },
  { perm: Permission.FISCAL_CREDENCIALES_GESTIONAR, url: '/contabilidad/credenciales' },
]);
export const contabilidadHomeGuard: CanActivateFn = landingRedirectGuard(CONTABILIDAD_LANDING, '/contabilidad/listas-sat');

/**
 * `[SN.4]` Landing de `/admin` ("Configuración de la suite"). Antes: `redirectTo: 'users'` fijo,
 * que exige USUARIOS_GESTIONAR. `direccion` y `encargado_tienda` (10 usuarios) tienen ROLES_VER sin
 * GESTIONAR: podían abrir `/admin/roles` y el índice los rebotaba.
 *
 * `[AU.1]` ⚠️ La nota de `[SN.4]` decía que «USUARIOS_VER no abre ninguna pantalla» y **era cierto
 * porque la ruta estaba mal gateada**, no porque fuera el diseño: el árbol de authz declara
 * `/admin/users` como `view: [USUARIOS_VER]` desde siempre. Ahora que la ruta lo honra, entra al
 * mapa — y va DESPUÉS de `USUARIOS_GESTIONAR` porque quien administra aterriza igual ahí.
 * `USUARIOS_PASSWORDS` sigue afuera: no abre pantalla propia.
 */
export const ADMIN_LANDING: LandingCandidate[] = [
  { perm: Permission.USUARIOS_GESTIONAR, url: '/admin/users' },
  { perm: Permission.USUARIOS_VER, url: '/admin/users' },
  { perm: Permission.ROLES_VER, url: '/admin/roles' },
  { perm: Permission.ROLES_CONFIGURAR, url: '/admin/roles' },
  // `[DP.3.1]` Dirección entra a «Configuración de la suite» sólo por las definiciones de negocio.
  { perm: Permission.DEFINICIONES_VER, url: '/admin/definiciones' },
  { perm: Permission.DEFINICIONES_GESTIONAR, url: '/admin/definiciones' },
];
export const adminHomeGuard: CanActivateFn = landingRedirectGuard(ADMIN_LANDING, '/admin/users');

/** Fase DEV — `/desarrolladores`. Hoy un solo módulo; el relleno del árbol cubre VER y GESTIONAR. */
export const DESARROLLADORES_LANDING: LandingCandidate[] = withTreeCandidates('desarrolladores', []);
export const desarrolladoresHomeGuard: CanActivateFn = landingRedirectGuard(DESARROLLADORES_LANDING, '/desarrolladores/proyectos');

/**
 * `[MS.3.1]` Fase MS — `/servicio`. Quien ATIENDE o COORDINA aterriza en la bandeja; quien sólo reporta
 * (`SERVICIO_REPORTAR`, que no es una entrada del mapa de la suite a propósito) entra por el botón del
 * header y por la URL, así que su fallback es «Mis solicitudes».
 */
export const SERVICIO_LANDING: LandingCandidate[] = withTreeCandidates('servicio', [
  { perm: Permission.SERVICIO_ATENDER, url: '/servicio/bandeja' },
  { perm: Permission.SERVICIO_COORDINAR, url: '/servicio/bandeja' },
]);
export const servicioHomeGuard: CanActivateFn = landingRedirectGuard(SERVICIO_LANDING, '/servicio/solicitudes');

/**
 * `[RH.1.7]` Fase RH — `/rh`. El árbol cubre todo: quien ve asistencia aterriza en asistencia, quien sólo
 * captura o califica, en incidencias, y quien sólo administra relojes, en relojes.
 */
export const RH_LANDING: LandingCandidate[] = withTreeCandidates('rh', []);
export const rhHomeGuard: CanActivateFn = landingRedirectGuard(RH_LANDING, '/rh/asistencia');

/**
 * `[MDT.3]` Fase MDT — `/tareas`. «Mis tareas» no tiene ruta en el árbol a propósito (ver authz-tree):
 * se declara a mano. Quien entrega aterriza en lo suyo; la jefatura sin tareas propias, en su equipo.
 */
export const TAREAS_LANDING: LandingCandidate[] = withTreeCandidates('tareas', [
  { perm: Permission.TAREAS_PUESTO_ENTREGAR, url: '/tareas/hoy' },
]);
export const tareasHomeGuard: CanActivateFn = landingRedirectGuard(TAREAS_LANDING, '/tareas/hoy');

/** `[MDT.3.4]` Fase MDT — `/vales`: una sola lista; el alcance (míos, cola, todos) lo decide el servidor. */
export const VALES_LANDING: LandingCandidate[] = withTreeCandidates('vales', []);
export const valesHomeGuard: CanActivateFn = landingRedirectGuard(VALES_LANDING, '/vales/lista');

/** Todos los landings dinámicos, por id de proyecto del árbol — para el spec de cobertura. */
export const LANDINGS_BY_PROJECT: Readonly<Record<string, LandingCandidate[]>> = {
  desarrolladores: DESARROLLADORES_LANDING,
  tareas: TAREAS_LANDING,
  vales: VALES_LANDING,
  servicio: SERVICIO_LANDING,
  rh: RH_LANDING,
  comercial: COMERCIAL_LANDING,
  mkt: MKT_LANDING,
  almacen: ALMACEN_LANDING,
  compras: COMPRAS_LANDING,
  logistica: LOGISTICA_LANDING,
  finanzas: FINANZAS_LANDING,
  contabilidad: CONTABILIDAD_LANDING,
  admin: ADMIN_LANDING,
};

export const colaboradorGuard: CanActivateFn = (_route, state) => {
  const authService = inject(AuthService);
  const perms = inject(PermissionsService);
  const router = inject(Router);

  if (!authService.isAuthenticated) {
    return loginUrlTree(router, state.url, 'required');
  }

  // `[ID.30]` Una sola fuente: `hasAny` ya cubre lo que hacía el fallback al
  // mapa del JWT — el servicio se carga con ese mismo mapa.
  if (!perms.hasAny(Permission.REPORTES_VER_EQUIPO, Permission.REPORTES_VER_GLOBAL)) {
    // Colaborador restringido (sin reportes de equipo/global): su única vista es
    // la captura diaria. El vendedor usa su app dedicada (apps/vendor), no Trade.
    if (state.url.startsWith('/dashboard/captures')) {
      return true;
    }
    router.navigate(['/dashboard/captures']);
    return false;
  }

  return true;
};
