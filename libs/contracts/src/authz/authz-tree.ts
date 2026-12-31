import { Permission } from './permissions';

/**
 * AUTHZ_TREE — fuente de verdad de la jerarquía de autorización
 * (App → Proyecto → Módulo → {Ver, Gestionar}).
 *
 * Es una capa de PRESENTACIÓN sobre los permisos atómicos: el editor de roles
 * la usa para asignar permisos por app / proyecto / módulo, pero al guardar todo
 * se colapsa al mismo `Record<string, boolean>` que consume el backend. Los
 * guards NO leen este árbol; siguen validando permisos atómicos.
 *
 * Reglas del modelo (Fase AZ):
 *  - Sin permisos compartidos: cada permiso vive en UN solo módulo (o app).
 *  - Ver + Gestionar por módulo; acciones finas cuelgan de Gestionar.
 *  - Apps Vendedor y Portal = acceso general (un solo permiso, entras/no entras).
 *
 * Al agregar un permiso al enum hay que ubicarlo aquí (o marcarlo LEGACY) o el
 * gate de coherencia (`database/tests/test-authz-route-coverage.js`, bloque [2]) fallará.
 * (Acá decía `authz-tree.spec.ts`: ese archivo nunca existió — `[SN.1]`.)
 *
 * Al agregar un PROYECTO hay que darle casa en `suite-map.ts` (el mapa de espacios de la
 * landing) o `suite-map.spec.ts` falla: cada proyecto de `view` tiene exactamente una entrada
 * primaria.
 *
 * Ver docs/IMPLEMENTACION/FASES/FASE_AZ_AUTHZ_JERARQUICO.md y FASE_SN_SUITE_NAVEGACION.md.
 */

export type AuthzAppId = 'view' | 'vendor' | 'portal';

export interface AuthzModule {
  /** id estable (para el árbol de la UI y como key de selección). */
  id: string;
  label: string;
  /** Ruta representativa del módulo (trazabilidad / navegación). */
  route?: string;
  /** Permisos de lectura del módulo. */
  view: Permission[];
  /** Permisos de gestión/acción del módulo (crear, editar, aprobar…). */
  manage: Permission[];
}

export interface AuthzProject {
  id: string;
  label: string;
  /** Icono PrimeNG (reusable por la landing /projects). */
  icon: string;
  /** Prefijo de ruta del proyecto. */
  route: string;
  modules: AuthzModule[];
}

export interface AuthzApp {
  id: AuthzAppId;
  label: string;
  icon: string;
  /** 'workspace' = se desglosa en proyectos/módulos. 'access' = un solo toggle. */
  kind: 'workspace' | 'access';
  /** Solo para kind 'access': el permiso de acceso a la app. */
  accessPermission?: Permission;
  /** Solo para kind 'workspace'. */
  projects: AuthzProject[];
}

/**
 * Permisos que existen en el enum por retrocompatibilidad pero YA NO se asignan
 * desde la UI (su función se movió a permisos dedicados por módulo). El backfill
 * los usa como origen; se eliminan del enum en F4.
 */
export const LEGACY_PERMISSIONS: readonly Permission[] = [
  // Repartido en TRADE_ROUTE_PLAN_* (agenda de rutas) + COMMERCIAL_CARTERA_* (cartera).
  Permission.USUARIOS_ASIGNAR_RUTA,
  // Reemplazado por REPARTO_DESPACHAR + REPARTO_ENTREGAR (proyecto Reparto propio).
  Permission.LOGISTICS_HOME_DISPATCH,
];

export const AUTHZ_TREE: readonly AuthzApp[] = [
  // ═══════════════════════════════════════════════════════════════════════
  // APP: Plataforma Web (apps/view)
  // ═══════════════════════════════════════════════════════════════════════
  {
    id: 'view',
    label: 'Plataforma Web',
    icon: 'pi pi-desktop',
    kind: 'workspace',
    projects: [
      {
        id: 'admin',
        // `[SN.1]` §22 de la especificación de Dirección: "Administración" se renombra
        // "Configuración de la suite" cuando se refiere a usuarios y permisos, para separarlo
        // de la gestión financiera. Sólo cambia la etiqueta; ruta y claves siguen iguales.
        label: 'Configuración de la suite',
        icon: 'pi pi-cog',
        route: '/admin',
        modules: [
          // `Personas` y no `Usuarios`: la migaja decía una palabra, la pestaña y el
          // título decían otra, para la misma pantalla. Un sustantivo por concepto.
          { id: 'users', label: 'Personas', route: '/admin/users', view: [Permission.USUARIOS_VER], manage: [Permission.USUARIOS_GESTIONAR, Permission.USUARIOS_PASSWORDS] },
          // `[AU.45]` Sin ruta A PROPÓSITO (precedente `rh-preregistro`): es la pestaña «Expediente» de la ficha en Personas.
          { id: 'users-expediente', label: 'Expediente de las personas (documentos)', route: '', view: [Permission.HR_EXPEDIENTE_VER], manage: [Permission.HR_EXPEDIENTE_GESTIONAR] },
          // `[AU.3]`/`[AU.4]` La organización deja de administrarse por migración. Comparten el par
          // de permisos del padrón a propósito: quien administra a la persona administra la
          // estructura en la que encaja, y `[LC.6.2]` dejó la lección de que un permiso nuevo no
          // abre nada hasta que alguien lo REPARTE en prod.
          { id: 'positions', label: 'Puestos', route: '/admin/puestos', view: [Permission.USUARIOS_VER], manage: [Permission.USUARIOS_GESTIONAR] },
          { id: 'responsibilities', label: 'Responsabilidades', route: '/admin/responsabilidades', view: [Permission.USUARIOS_VER], manage: [Permission.USUARIOS_GESTIONAR] },
          { id: 'roles', label: 'Roles y permisos', route: '/admin/roles', view: [Permission.ROLES_VER], manage: [Permission.ROLES_CONFIGURAR] },
          // `[DP.3.1]` Las reglas de negocio que el sistema pregunta. `DEFINICIONES_CONTESTAR` NO va aquí
          // a propósito: la tienen ~38 roles y, en el árbol, abriría «Configuración de la suite» a todos.
          // El dueño llega por «Mi trabajo › A tu nombre»; la ruta sí la acepta.
          { id: 'definitions', label: 'Definiciones de negocio', route: '/admin/definiciones', view: [Permission.DEFINICIONES_VER], manage: [Permission.DEFINICIONES_GESTIONAR] },
        ],
      },
      {
        id: 'trade',
        label: 'Venta al detalle',
        icon: 'pi pi-chart-bar',
        route: '/dashboard',
        modules: [
          { id: 'captures', label: 'Captura y visitas', route: '/dashboard/captures', view: [Permission.VISITAS_VER], manage: [Permission.VISITAS_REGISTRAR, Permission.VISITAS_AUDITAR, Permission.CAPTURE_TICKET_USE] },
          { id: 'reports', label: 'Reportes operativos', route: '/dashboard/reports', view: [Permission.REPORTES_VER_PROPIO, Permission.REPORTES_VER_EQUIPO, Permission.REPORTES_VER_GLOBAL], manage: [Permission.REPORTES_EXPORTAR, Permission.REPORTES_GESTIONAR] },
          { id: 'seguimiento', label: 'Seguimiento en ruta', route: '/dashboard/seguimiento', view: [Permission.VER_SEGUIMIENTO], manage: [] },
          { id: 'routes', label: 'Análisis de rutas', route: '/dashboard/routes', view: [Permission.RUTAS_VER], manage: [] },
          { id: 'commercial-map', label: 'Mapa comercial y prospección', route: '/dashboard/commercial-map', view: [Permission.COMMERCIAL_MAP_VER, Permission.COMMERCIAL_MAP_PROSPECTS_VER], manage: [Permission.COMMERCIAL_MAP_PROSPECTS_GESTIONAR] },
          { id: 'supervisor-ai', label: 'Supervisor AI (Horus)', route: '/dashboard/supervisor-ai', view: [Permission.SUPERVISOR_AI_VER], manage: [Permission.SUPERVISOR_AI_APROBAR] },
          { id: 'stores', label: 'Tiendas', route: '/dashboard/stores', view: [Permission.TIENDAS_VER], manage: [Permission.TIENDAS_CREAR] },
          { id: 'catalogs', label: 'Catálogos de captura', route: '/dashboard/admin/catalogs', view: [], manage: [Permission.CATALOGO_GESTIONAR] },
          { id: 'scoring', label: 'Scoring', route: '/dashboard/admin/scoring', view: [Permission.SCORING_CONFIG_VER], manage: [Permission.SCORING_CONFIG_GESTIONAR] },
          { id: 'planograma', label: 'Planogramas', route: '/dashboard/admin/planograma', view: [], manage: [Permission.PLANOGRAMAS_GESTIONAR] },
          { id: 'route-plan', label: 'Agenda de rutas', route: '/dashboard/daily-assignments', view: [Permission.TRADE_ROUTE_PLAN_VER], manage: [Permission.TRADE_ROUTE_PLAN_GESTIONAR] },
          // `[AZ.2]` Las tres existian en rutas y en el menu pero NO en el arbol: sin fila aca no
          // hay casilla en /admin/roles, o sea que no habia forma de concederlas por separado
          // aunque tuvieran permiso propio. Declararlas es la mitad del trabajo de partirlas.
          // `[TOR.3]` Un solo permiso para las dos torres (Sistemas y Desarrollo); el id se conserva.
          { id: 'db-health', label: 'Torres de control (Sistemas y Desarrollo)', route: '/admin/torre/sistemas', view: [Permission.PLATFORM_HEALTH_VER], manage: [] },
          // `[PAS.3.1]` Pregúntale a la Suite (ADR-137). La casilla se reparte por persona: el agente lee nómina y banco.
          { id: 'agente-suite', label: 'Pregúntale a la Suite', route: '/admin/agente-suite', view: [Permission.PLATFORM_AGENTE_PREGUNTAR], manage: [] },
          { id: 'expense-areas', label: 'Áreas de gasto', route: '/admin/areas-gasto', view: [], manage: [Permission.FINANCE_EXPENSE_AREAS_GESTIONAR] },
          { id: 'promoters', label: 'Promotores de marca', route: '/admin/promotores', view: [], manage: [Permission.COMMERCIAL_PROMOTERS_GESTIONAR] },
        ],
      },
      {
        id: 'comercial',
        label: 'Comercial / Ventas',
        icon: 'pi pi-shopping-cart',
        route: '/comercial',
        modules: [
          { id: 'orders', label: 'Pedidos', route: '/comercial/orders', view: [Permission.COMMERCIAL_ORDERS_VER], manage: [Permission.COMMERCIAL_ORDERS_CREAR, Permission.COMMERCIAL_ORDERS_CONFIRMAR, Permission.COMMERCIAL_ORDERS_CANCELAR, Permission.COMMERCIAL_ORDERS_FULFILL, Permission.COMMERCIAL_PAYMENTS_REGISTRAR, Permission.COMMERCIAL_PAYMENTS_VERIFICAR, Permission.COMMERCIAL_PAYMENTS_REVERSAR, Permission.COMMERCIAL_RIDER_LIQUIDATION_GESTIONAR] },
          { id: 'analytics', label: 'Analítica comercial', route: '/comercial/command-center', view: [Permission.COMMERCIAL_ANALYTICS_VER], manage: [] },
          { id: 'profitability', label: 'Rentabilidad', route: '/comercial/rentabilidad', view: [Permission.COMMERCIAL_PROFITABILITY_VER], manage: [] },
          { id: 'sellout', label: 'Sell-Out por empresa', route: '/comercial/sell-out', view: [Permission.COMMERCIAL_SELLOUT_VER], manage: [] },
          { id: 'sellout-analysis', label: 'Análisis (Sell-Out BI)', route: '/comercial/analisis', view: [Permission.COMMERCIAL_SELLOUT_ANALYSIS_VER], manage: [Permission.COMMERCIAL_SELLOUT_TARGETS_GESTIONAR] },
          { id: 'salidas', label: 'Salidas por producto', route: '/comercial/salidas', view: [Permission.COMMERCIAL_SALIDAS_VER], manage: [] },
          { id: 'route-sales', label: 'Ventas por ruta', route: '/comercial/ventas-por-ruta', view: [Permission.COMMERCIAL_ROUTE_SALES_VER], manage: [] },
          { id: 'route-commissions', label: 'Comisiones de ruta', route: '/comercial/comisiones', view: [Permission.COMMERCIAL_COMMISSIONS_VER], manage: [Permission.COMMERCIAL_COMMISSIONS_GESTIONAR, Permission.COMMERCIAL_COMMISSIONS_APROBAR, Permission.COMMERCIAL_COMMISSIONS_PAGAR, Permission.COMMERCIAL_COMMISSIONS_CONCILIAR, Permission.COMMERCIAL_COMMISSIONS_IMPUTAR, Permission.COMMERCIAL_COMMISSIONS_REVISAR] },
          { id: 'route-profit', label: 'Rentabilidad de Ruta Directa', route: '/comercial/ruta-directa/rentabilidad', view: [Permission.COMMERCIAL_ROUTE_PROFIT_VER], manage: [] },
          // `[AX.16]` 'sales-docs' (Facturación de Telemarketing) se mudó al proyecto Telemarketing.
          { id: 'tickets', label: 'Tickets de venta', route: '/comercial/tickets', view: [Permission.COMMERCIAL_TICKETS_VER], manage: [] },
          { id: 'customers360', label: 'Clientes 360', route: '/comercial/customers-360', view: [Permission.COMMERCIAL_CUSTOMERS360_VER], manage: [] },
          { id: 'historical', label: 'Histórico de venta', route: '/comercial/historical', view: [Permission.COMMERCIAL_HISTORICAL_VER], manage: [] },
          { id: 'customers', label: 'Clientes', route: '/comercial/customers', view: [Permission.COMMERCIAL_CUSTOMERS_VER], manage: [Permission.COMMERCIAL_CUSTOMERS_GESTIONAR] },
          // `[ALC]` Módulo propio: la caja y los vendedores dan de alta sin ver la cartera; el
          // crédito, aparte, porque es dinero y lo decide otro puesto. `_VER` `[ALC.0.6]`: sólo consulta.
          { id: 'alta-clientes', label: 'Alta de clientes', route: '/comercial/alta-clientes', view: [Permission.COMMERCIAL_ALTA_CLIENTES_VER, Permission.COMMERCIAL_ALTA_CLIENTES], manage: [Permission.COMMERCIAL_ALTA_CLIENTES_CREDITO, Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER] },
          { id: 'avance-clientes', label: 'Avance de clientes', route: '/comercial/avance-clientes', view: [Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER], manage: [] },
          { id: 'fichas-que-no-coinciden', label: 'Fichas que no coinciden', route: '/comercial/fichas-que-no-coinciden', view: [Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER], manage: [Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER] },
          { id: 'cartera', label: 'Cartera / asignación', route: '/comercial/cartera', view: [Permission.COMMERCIAL_CARTERA_VER], manage: [Permission.COMMERCIAL_CARTERA_GESTIONAR] },
          { id: 'monitoreo-vecinal', label: 'Monitoreo vecinal', route: '/comercial/monitoreo-vecinal', view: [Permission.COMMERCIAL_MONITOREO_VECINAL_VER], manage: [] },
          // `[MCP.3.11]` Módulo propio a propósito: dentro de «Cartera» el G daría las dos llaves juntas.
          { id: 'route-warehouse', label: 'Sucursal de surtido por ruta', route: '/comercial/cartera', view: [], manage: [Permission.COMMERCIAL_ROUTE_WAREHOUSE_GESTIONAR] },
          { id: 'pricing', label: 'Precios', route: '/comercial/pricing', view: [Permission.COMMERCIAL_PRICING_VER], manage: [Permission.COMMERCIAL_PRICING_GESTIONAR] },
          { id: 'price-experiments', label: 'Experimentos de precio', route: '/comercial/precios/experimentos', view: [Permission.COMMERCIAL_PRICE_EXPERIMENT_VER], manage: [Permission.COMMERCIAL_PRICE_EXPERIMENT_GESTIONAR] },
          { id: 'margin-engine', label: 'Motor de margen', route: '/comercial/precios/motor', view: [Permission.COMMERCIAL_MARGIN_ENGINE_VER], manage: [] },
          // Promociones y Promos del ERP se mudaron a su PROYECTO propio `mkt` (/mkt) — ver el nodo abajo.
          { id: 'vendor-sales', label: 'Ventas de vendedor', route: '/comercial/vendor-sales', view: [Permission.COMMERCIAL_VENDOR_SALES_VER], manage: [] },
          { id: 'thot', label: 'Thot / IA comercial', route: '/comercial/thot-chat', view: [Permission.COMMERCIAL_THOT_VER], manage: [Permission.COMMERCIAL_THOT_GESTIONAR] },
          { id: 'intelligence', label: 'Inteligencia (hallazgos / acciones / autonomía)', route: '/comercial/command-center', view: [Permission.COMMERCIAL_INTELLIGENCE_VER], manage: [] },
          { id: 'route-control', label: 'Control de ruta / tickets', route: '/comercial/route-tickets', view: [Permission.ROUTE_CONTROL_VER], manage: [Permission.ROUTE_TICKET_CAPTURE] },
          { id: 'carga', label: 'Carga al camión', route: '/comercial/orders', view: [Permission.COMMERCIAL_CARGA_VER], manage: [Permission.COMMERCIAL_CARGA_GESTIONAR] },
        ],
      },
      {
        // `[MKT.0]` MKT como PROYECTO propio (pedido del usuario 2026-09-28): nace con lo de
        // mercadotecnia que ya existía en Comercial / Ventas. Mismos permisos, sólo cambia la casa
        // (y la URL; las viejas `/comercial/promotions|erp-promos` quedan como redirect).
        id: 'mkt',
        label: 'MKT',
        icon: 'pi pi-megaphone',
        route: '/mkt',
        modules: [
          // `[PAM.1.5]` R1.1 El calendario del mes, casa de Mercadotecnia: lee Acuerdos y Temporadas, no escribe.
          // Sin la clave de evidencia: la plaza trabaja su expediente, no el mes de Mercadotecnia.
          { id: 'calendario', label: 'Calendario de Mercadotecnia', route: '/mkt/calendario', view: [Permission.MKT_AGREEMENTS_VER], manage: [Permission.MKT_AGREEMENTS_GESTIONAR] },
          // `[PAM.1.7]` R1.3 Los planes de proveedor del año: VER recibe conteos y porcentajes, GESTIONAR captura el
          // borrador y ve el dinero (lo recorta el servidor).
          { id: 'planes', label: 'Planes de proveedor', route: '/mkt/planes', view: [Permission.MKT_AGREEMENTS_VER], manage: [Permission.MKT_AGREEMENTS_GESTIONAR] },
          // La facultad de la jefatura (D48: comprometer, ajustar, cerrar y cancelar el plan, y corregir la liga de un
          // acuerdo). Va SIN `route`, como Nivelación: así se puede otorgar desde /admin/roles sin volverse un
          // candidato de aterrizaje (se da además de ver, nunca sola), y guardar el rol desde ahí no la borra.
          { id: 'planes-autorizar', label: 'Autorizar planes de proveedor', view: [], manage: [Permission.MKT_SUPPLIER_PLANS_AUTORIZAR] },
          // [MKT.11] Ranking de promociones, sus objetivos e incentivos (reemplazan el Excel semanal).
          { id: 'ranking', label: 'Ranking de promociones', route: '/mkt/ranking', view: [Permission.MKT_AGREEMENTS_VER], manage: [Permission.MKT_AGREEMENTS_GESTIONAR] },
          { id: 'ranking-objetivos', label: 'Objetivos del ranking', route: '/mkt/ranking/promociones', view: [Permission.MKT_AGREEMENTS_VER], manage: [Permission.MKT_AGREEMENTS_GESTIONAR] },
          { id: 'incentivos', label: 'Incentivos de venta', route: '/mkt/incentivos', view: [Permission.MKT_AGREEMENTS_VER], manage: [Permission.MKT_AGREEMENTS_GESTIONAR] },
          { id: 'promotions', label: 'Promociones del portal y pedidos', route: '/mkt/promotions', view: [Permission.COMMERCIAL_PROMOTIONS_VER], manage: [Permission.COMMERCIAL_PROMOTIONS_GESTIONAR] },
          { id: 'erp-promos', label: 'Descuentos de caja (Kepler)', route: '/mkt/erp-promos', view: [Permission.COMMERCIAL_ERP_PROMOS_VER], manage: [] },
          // `[MKT.1]` Los acuerdos con proveedor (formato MKTN001) y su expediente por plaza.
          // `view` incluye la clave de evidencia a propósito: quien sube la foto de su sucursal
          // tiene que poder ENTRAR a la pantalla; si sólo se listara `MKT_AGREEMENTS_VER`, el
          // encargado de plaza vería la entrada del menú apagada y no podría trabajar su propio
          // expediente. El recorte de QUÉ plazas ve no lo hace el permiso: lo hace el alcance.
          { id: 'agreements', label: 'Acuerdos con proveedor', route: '/mkt/acuerdos', view: [Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENT_EVIDENCE_SUBIR], manage: [Permission.MKT_AGREEMENTS_GESTIONAR] },
        ],
      },
      {
        id: 'almacen',
        label: 'Almacén',
        icon: 'pi pi-box',
        route: '/almacen',
        modules: [
          // ⚠️ PERMISO COMPARTIDO A PROPÓSITO — no lo "arregles". EXISTENCIA_* aparece también en
          // el proyecto Compras (id 'compras-existencia') porque es LA MISMA pantalla en dos
          // proyectos, con los mismos números para las dos audiencias. Contradice la regla de
          // arriba ("cada permiso vive en UN solo módulo") y lo hace calcando el precedente ya
          // vivo de Caducidades: 'caducidades' (/almacen) + 'store-caducidades' (/tienda)
          // comparten COMMERCIAL_EXPIRY_*. No hay test que impida repetir; este comentario es el
          // único freno contra un "cleanup" bienintencionado.
          { id: 'existencia', label: 'Existencia', route: '/almacen/inventory/existencia', view: [Permission.EXISTENCIA_VER], manage: [Permission.EXISTENCIA_GESTIONAR] },
          // Se llamaba 'Existencias' y NO lo es: lee commercial.stock, el libro transaccional
          // (acierta 91% contra el POS). Es la consola de AJUSTE y de apartado. El censo físico
          // vive arriba, en Existencia, que lee el ODS.
          { id: 'inventory', label: 'Existencia y apartados', route: '/almacen/inventory', view: [Permission.COMMERCIAL_INVENTORY_VER], manage: [Permission.COMMERCIAL_INVENTORY_AJUSTAR] },
          { id: 'warehouses', label: 'Almacenes', route: '/almacen/warehouses', view: [Permission.COMMERCIAL_WAREHOUSES_VER], manage: [Permission.COMMERCIAL_WAREHOUSES_GESTIONAR] },
          // `[AZ.3]` `_CANCELAR_CONTEO` estaba en el enum y en el guard pero NO acá: nadie podía
          // otorgarlo. Cancelar un conteo es una acción del inventario físico, así que va a su
          // `manage` — junto a contar, reconciliar y asignar.
          { id: 'physical-inventory', label: 'Inventario físico', route: '/almacen/inventory/sessions', view: [Permission.COMMERCIAL_INVENTORY_SUPERVISAR], manage: [Permission.COMMERCIAL_INVENTORY_CONTAR, Permission.COMMERCIAL_INVENTORY_RECONCILIAR, Permission.COMMERCIAL_INVENTORY_ASIGNAR, Permission.COMMERCIAL_INVENTORY_CANCELAR_CONTEO, Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA, Permission.COMMERCIAL_INVENTORY_HABILITAR_REAL] },
          { id: 'receiving-auditor', label: 'Recepción (caducidad)', route: '/almacen/inventory/recepcion', view: [Permission.COMMERCIAL_INVENTORY_RECIBIR], manage: [Permission.COMMERCIAL_INVENTORY_RECIBIR, Permission.COMMERCIAL_INVENTORY_SUPERVISAR] },
          { id: 'prevention', label: 'Prevención de inventarios', route: '/almacen/prevencion', view: [Permission.COMMERCIAL_PREVENTION_VER], manage: [Permission.COMMERCIAL_PREVENTION_GESTIONAR] },
          { id: 'caducidades', label: 'Control de Caducidades', route: '/almacen/inventory/caducidades', view: [Permission.COMMERCIAL_EXPIRY_VER], manage: [Permission.COMMERCIAL_EXPIRY_CAPTURAR] },
          { id: 'dead-stock', label: 'Stock muerto', route: '/almacen/dead-stock', view: [Permission.COMMERCIAL_DEADSTOCK_VER], manage: [] },
          { id: 'inventory-health', label: 'Salud de inventario', route: '/almacen/inventory-health', view: [Permission.COMMERCIAL_INVHEALTH_VER], manage: [] },
          // `[SM.9]` Cuadre se fue a Finanzas (`/finanzas/cuadre`). No era de almacén:
          // su permiso es `RECONCILIATION_*`, dominio propio (ADR-029), y lo que resuelve
          // es dinero —arqueo ciego, descuadre de caja— con una pata en inventario.
          { id: 'movimientos', label: 'Diario de movimientos', route: '/almacen/movimientos', view: [Permission.COMMERCIAL_MOVEMENTS_VER], manage: [Permission.COMMERCIAL_MOVEMENTS_GESTIONAR] },
          // [GP.1] Tablero de pedidos Kepler U-D-40 (telemarketing y sucursal), sólo lectura.
          // Permiso PROPIO: lo ven telemarketing y facturación, y reusar COMMERCIAL_PICKING_VER les
          // abría también Reparto › Surtido. Se reparte por migración (20261006200000), no queda
          // sólo declarado ([LC.6.2]).
          // [MCP.39] El mismo Tablero recortado a la preventa: otra clave de VER de la misma pantalla.
          { id: 'pedidos', label: 'Pedidos', route: '/almacen/pedidos', view: [Permission.ALMACEN_PEDIDOS_VER, Permission.ALMACEN_PEDIDOS_PREVENTA_VER], manage: [Permission.ALMACEN_KEPLER_REINTENTAR] },
          // [MCP.5] Guías de carga de preventa: la cajera imprime la guía por ruta que firma el
          // repartidor. Permiso propio (la cajera no tiene claves de pedidos), repartido por migración.
          { id: 'preventa-guias', label: 'Guías de carga (preventa)', route: '/almacen/pedidos/guias', view: [Permission.PREVENTA_GUIAS_GESTIONAR], manage: [Permission.PREVENTA_GUIAS_GESTIONAR] },
          // [MCP.10] Revisión en caja de la preventa surtida, antes de cobrar. Mismo permiso de la caja
          // que las guías: ya repartido a cajero y encargado_tienda (sin permiso nuevo que repartir).
          { id: 'preventa-revision', label: 'Revisión de pedidos (caja)', route: '/almacen/pedidos/revision', view: [Permission.PREVENTA_GUIAS_GESTIONAR], manage: [Permission.PREVENTA_GUIAS_GESTIONAR, Permission.PREVENTA_COBRAR_EN_KEPLER] },
          // [MCP.94] Reimprimir los tickets de esos pedidos. La misma clave de la caja: sólo lee tickets de preventa de su sucursal.
          { id: 'preventa-tickets', label: 'Reimprimir ticket (preventa)', route: '/almacen/pedidos/tickets', view: [Permission.PREVENTA_GUIAS_GESTIONAR], manage: [] },
          // [MCP.72] Devoluciones de preventa ya cobrada: registrar (caja) y autorizar (encargada o auxiliar). Las dos entran.
          { id: 'preventa-devoluciones', label: 'Devoluciones de clientes', route: '/almacen/pedidos/devoluciones', view: [Permission.PREVENTA_DEVOLUCION_REGISTRAR, Permission.PREVENTA_DEVOLUCION_AUTORIZAR], manage: [Permission.PREVENTA_DEVOLUCION_REGISTRAR, Permission.PREVENTA_DEVOLUCION_AUTORIZAR] },
          // `[UB.0]` Ubicaciones de mercancía (Fase UB, ADR-090). Permisos PROPIOS (ver el
          // comentario en permissions.ts) y repartidos por migración en la misma entrega.
          // La ruta llegó con la pantalla en `[UB.1]` (el Mapa, /almacen/ubicaciones).
          // `[WMS-REC.22]` Llegadas al andén: superficie de LECTURA. La clave nace sin repartir
          // (sólo el modo god la ve) y se otorga desde Roles cuando haga falta.
          { id: 'llegadas', label: 'Llegadas al andén', route: '/almacen/inventory/llegadas', view: [Permission.ALMACEN_LLEGADAS_VER], manage: [] },
          // `[ICR.SB.1]` Salidas de bodega: el almacenista registra (y cancela), el gerente sólo ve. Repartidas por migración.
          { id: 'salidas-bodega', label: 'Salidas de bodega', route: '/almacen/salidas-bodega', view: [Permission.ALMACEN_SALIDAS_BODEGA_VER, Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR], manage: [Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR] },
          { id: 'ubicaciones', label: 'Ubicaciones', route: '/almacen/ubicaciones', view: [Permission.ALMACEN_UBICACIONES_VER], manage: [Permission.ALMACEN_UBICACIONES_ACOMODAR, Permission.ALMACEN_UBICACIONES_GESTIONAR] },
          // [GP.3c] Consola de surtido: una sola clave, que ve Y maneja (la pantalla existe para decidir).
          // [GP.4] Checado: pantalla de foco del checador. Una clave, que hace (no hay sólo-ver).
          { id: 'checar', label: 'Checar pedidos', route: '/almacen/checar', view: [Permission.ALMACEN_CHECADO_GESTIONAR], manage: [Permission.ALMACEN_CHECADO_GESTIONAR] },
          // `[GP.15.4]` Embarque: cargar la unidad por escaneo. Una clave, que hace (no hay sólo-ver).
          { id: 'embarque', label: 'Cargar unidades', route: '/almacen/embarque', view: [Permission.ALMACEN_EMBARQUE_GESTIONAR], manage: [Permission.ALMACEN_EMBARQUE_GESTIONAR] },
          // `[RE.ETQ.2.4]` Etiquetas de caja de la orden de entrada (Fase RE). Una clave, que hace: existe
          // para imprimir. Repartida por migración en la misma entrega.
          //
          // ⛔ SIN `route` DESDE `[PQ.112.12]` (2026-12-15): las etiquetas dejaron de tener pantalla propia
          // —`/almacen/etiquetas` ahora redirige al Andén— y un nodo que declara la dirección de un redirect
          // afirma una pantalla que no existe. `withTreeCandidates` deriva de `route` los candidatos de
          // aterrizaje, así que con la vieja puesta la landing mandaba a quien sólo tiene esta llave contra
          // un guard que pide otra: el rebote que `[SN.4]` existe para impedir. El nodo se queda —la llave
          // sigue viva en los endpoints del Andén y hay que poder administrarla—, la dirección se va.
          { id: 'etiquetas-caja', label: 'Etiquetas de caja', view: [Permission.ALMACEN_ETIQUETAS_CAJA], manage: [Permission.ALMACEN_ETIQUETAS_CAJA] },
          { id: 'surtido-consola', label: 'Consola de surtido', route: '/almacen/surtido-consola', view: [Permission.ALMACEN_SURTIDO_COORDINAR], manage: [Permission.ALMACEN_SURTIDO_COORDINAR] },
          // Análisis BI: superficie de LECTURA, sin manage (todavía no escribe nada). Con la
          // ruta puesta, withTreeCandidates('almacen') la suma sola como candidata de landing
          // → un rol que sólo tenga esta clave aterriza acá en vez de rebotar a /sin-acceso.
          { id: 'analisis-bi', label: 'Análisis BI', route: '/almacen/analisis-bi', view: [Permission.ALMACEN_BI_VER], manage: [] },
          // Fase AB — Autoabasto. `manage` = la llave que ESCRIBE (solicitar); AUTORIZAR y
          // EXCEDER_TOPE no van acá porque no son "ver ni gestionar la pantalla", son facultades
          // de firma y se piden en el endpoint que firma.
          //
          // 🔸 **Corregido `[AZ.3]` (2026-09-28).** Las dos decisiones de arriba eran razonables y
          // las dos producían el MISMO defecto medido: `AUTOABASTO_AUTORIZAR`, `_EXCEDER_TOPE`,
          // `_POLITICA`, `NIVELACION_VER` y `_GESTIONAR` quedaban **invisibles en /admin/roles**,
          // o sea imposibles de otorgar — el candado `[AUTHZ.5]` bloque [2] las venía listando en
          // rojo. Una facultad de firma que nadie puede conceder es una facultad que nadie tiene
          // (es el defecto que `[LC.6.2]` pagó con un módulo entregado y sin dueño un día entero).
          //
          //   · Las tres de Autoabasto entran a `manage`, que es donde el modelo dice que van:
          //     «acciones finas cuelgan de Gestionar» (cabecera de este archivo). Que se pidan en
          //     el endpoint que firma no las saca del árbol: el árbol es **cómo se otorgan**, no
          //     dónde se exigen.
          //   · Nivelación entra **SIN `route`** — que es la forma que este mismo archivo ya usa
          //     para el checador (`[CH.1.2]`) y para Fase CV. Así se puede conceder sin volverse
          //     un candidato de aterrizaje hacia una ruta que todavía no existe, que era la
          //     preocupación correcta. Cuando llegue su pantalla, se le pone la ruta.
          { id: 'autoabasto', label: 'Autoabasto', route: '/almacen/autoabasto', view: [Permission.AUTOABASTO_VER], manage: [Permission.AUTOABASTO_SOLICITAR, Permission.AUTOABASTO_AUTORIZAR, Permission.AUTOABASTO_EXCEDER_TOPE, Permission.AUTOABASTO_POLITICA] },
          { id: 'nivelacion', label: 'Nivelación de inventarios', view: [Permission.NIVELACION_VER], manage: [Permission.NIVELACION_GESTIONAR] },
          // Fase CV — absorbido de 0SistemasMD/catalogo-kp. SIN `route`, igual que el checador
          // de `[CH.1.2]`: la pantalla en apps/view no existe (hoy el frontend sigue siendo el
          // HTML estático del repo standalone, deuda abierta desde el PR #62). Tenía puesta
          // `/almacen/catalogo-interno` — la que TENDRÍA si algún día se construye — y eso la
          // volvía candidata de aterrizaje hacia una ruta inexistente: el defecto que el
          // comentario de Nivelación, tres líneas arriba, ya describe. Acá sigue para que se
          // vea y se pueda revocar desde /admin/roles; cuando llegue la pantalla, llega la ruta.
          { id: 'catalogo-interno', label: 'Catálogo interno (mostrador)', view: [Permission.CATALOGO_INTERNO_VER], manage: [Permission.CATALOGO_INTERNO_COSTOS_VER] },
        ],
      },
      {
        id: 'logistica',
        label: 'Logística',
        icon: 'pi pi-truck',
        route: '/logistica',
        modules: [
          { id: 'shipments', label: 'Embarques', route: '/logistica/shipments', view: [Permission.LOGISTICS_SHIPMENTS_VER], manage: [Permission.LOGISTICS_SHIPMENTS_GESTIONAR] },
          { id: 'guia-reparto', label: 'Guía de reparto', route: '/logistica/guia-reparto', view: [Permission.LOGISTICS_GUIA_REPARTO_VER], manage: [] },
          { id: 'guides', label: 'Guías', route: '/logistica/guides', view: [Permission.LOGISTICS_GUIDES_VER], manage: [Permission.LOGISTICS_GUIDES_GESTIONAR] },
          { id: 'fleet', label: 'Flotilla y personal', route: '/logistica/fleet', view: [Permission.LOGISTICS_FLEET_VER], manage: [Permission.LOGISTICS_FLEET_GESTIONAR] },
          { id: 'route-expenses', label: 'Gasto de flota (RD)', route: '/logistica/gasto-ruta', view: [Permission.LOGISTICS_ROUTE_EXPENSES_VER], manage: [Permission.LOGISTICS_ROUTE_EXPENSES_GESTIONAR] },
          { id: 'expenses', label: 'Costos', route: '/logistica/costs', view: [Permission.LOGISTICS_EXPENSES_VER], manage: [Permission.LOGISTICS_EXPENSES_GESTIONAR] },
          { id: 'payroll', label: 'Liquidaciones / nómina', route: '/logistica/payroll', view: [Permission.LOGISTICS_PAYROLL_VER], manage: [Permission.LOGISTICS_PAYROLL_GESTIONAR] },
          { id: 'pagos-viaje', label: 'Pagos de viaje', route: '/logistica/pagos', view: [Permission.LOGISTICS_PAGOS_VER], manage: [Permission.LOGISTICS_PAGOS_GESTIONAR] },
          { id: 'costo-unidad', label: 'Costo por unidad', route: '/logistica/costo-unidad', view: [Permission.LOGISTICS_COSTO_UNIDAD_VER], manage: [Permission.LOGISTICS_COSTO_UNIDAD_GESTIONAR] },
          { id: 'cartaporte', label: 'Carta Porte', route: '/logistica/shipments', view: [Permission.LOGISTICS_CARTAPORTE_VER], manage: [Permission.LOGISTICS_CARTAPORTE_GESTIONAR] },
          { id: 'transfers', label: 'Traspasos', route: '/logistica/traspasos', view: [Permission.LOGISTICS_TRANSFERS_VER], manage: [] },
          { id: 'config', label: 'Configuración', route: '/logistica/config', view: [], manage: [Permission.LOGISTICS_CONFIG_GESTIONAR, Permission.LOGISTICS_TARIFAS_AUTORIZAR] },
        ],
      },
      {
        id: 'pdv',
        label: 'Punto de Venta',
        icon: 'pi pi-shop',
        route: '/tienda',
        modules: [
          { id: 'store-live', label: 'Tienda en Vivo', route: '/tienda/live', view: [Permission.STORE_LIVE_VER], manage: [] },
          // `[MCP.71]` D-71.9: en Cajas abiertas la encargada abre la caja de la ruta. Su llave sola deja entrar y ver el panel, no el monitor.
          { id: 'store-cajas', label: 'Cajas abiertas', route: '/tienda/cajas', view: [Permission.STORE_LIVE_VER, Permission.PREVENTA_ABRIR_CAJA_KEPLER], manage: [Permission.PREVENTA_ABRIR_CAJA_KEPLER] },
          { id: 'store-labels', label: 'Etiquetas de anaquel', route: '/tienda/etiquetas', view: [Permission.STORE_LABELS_VER], manage: [Permission.STORE_LABELS_COMPARTIR] },
          // [MKT.18] Pestaña del arqueo: la cajera escribe quién vendió cada ticket con promoción.
          { id: 'store-arqueo-promos', label: 'Promociones vendidas (quién vendió)', route: '/tienda/arqueo/promociones', view: [Permission.STORE_ARQUEO_CAPTURAR], manage: [Permission.STORE_ARQUEO_CAPTURAR] },
          { id: 'store-arqueo', label: 'Arqueo ciego de caja', route: '/tienda/arqueo', view: [Permission.STORE_ARQUEO_VER], manage: [Permission.STORE_ARQUEO_CAPTURAR, Permission.STORE_ARQUEO_RUTA_CAPTURAR, Permission.STORE_ARQUEO_SIN_CAJA_CAPTURAR] },
          // `[CB.132.3]` Con qué número deposita la tienda el efectivo de un día de venta. Sólo lee.
          { id: 'store-deposito', label: 'Referencia de depósito', route: '/tienda/deposito', view: [Permission.STORE_DEPOSITO_REFERENCIA_VER], manage: [] },
          { id: 'store-caducidades', label: 'Control de Caducidades', route: '/tienda/caducidades', view: [Permission.COMMERCIAL_EXPIRY_VER], manage: [Permission.COMMERCIAL_EXPIRY_CAPTURAR] },
          { id: 'store-analytics', label: 'Análisis de ventas', route: '/tienda/analisis-semanal', view: [Permission.STORE_ANALYTICS_VER], manage: [] },
          { id: 'store-price-check', label: 'Verificador de precios', route: '/tienda/verificador', view: [Permission.STORE_PRICE_CHECK_VER], manage: [] },
          // `[PDV.31]` Caja de mostrador en MODO PRÁCTICA (no guarda ni manda a Kepler): mientras no existan las claves
          // `STORE_POS_*` (PDV.26) la abre quien supervisa la tienda en vivo, no las cajeras.
          // `[PDV.R0b]` Las dos claves del libro de la caja van en `manage`: así se ven y se quitan desde /admin/roles.
          { id: 'store-pos', label: 'Caja', route: '/tienda/caja', view: [Permission.STORE_LIVE_VER, Permission.STORE_ARQUEO_CAPTURAR], manage: [Permission.STORE_POS_LIBRO_SUBIR, Permission.STORE_POS_CAJA_REGISTRAR] },
          // `[FLT.1]` La ruta la abre CUALQUIERA de las dos claves (`anyPermissionGuard`): quien
          // sólo reporta tiene que poder entrar a la pantalla donde trabaja. Es la misma lección
          // que obligó a corregir Caducidades, donde el gate en VER le negaba la pantalla al
          // colaborador que únicamente captura.
          { id: 'store-stockouts', label: 'Lista de faltantes', route: '/tienda/faltantes', view: [Permission.STORE_STOCKOUT_VER], manage: [Permission.STORE_STOCKOUT_CAPTURAR] },
          // `[BP.2]` Misma lección que faltantes y caducidades: la ruta la abre CUALQUIERA de las
          // dos claves. Quien sólo registra su autorización tiene que poder entrar a la pantalla
          // donde la registra, aunque no le toque mirar la bitácora completa de la plaza.
          // `[PDV.AUT]` AUT.3 R2 — el límite de efectivo de las cajas lo fija quien supervisa (DL2), en su pantalla.
          // `[PDV.VAL]` R2 — los pedidos de factura del QR del ticket, en la sucursal que los atiende (D2 a).
          // `[PDV.QR]` — quien supervisa autoriza en la caja con el QR de su teléfono; el PIN es el respaldo.
          { id: 'store-pos-autorizar', label: 'Autorizar en caja', route: '/tienda/autorizar', view: [], manage: [Permission.STORE_POS_AUTORIZAR] },
          // `[PDV.DIS]` — la misma llave: contestar una solicitud es autorizar, sin estar en la tienda.
          { id: 'store-pos-solicitudes', label: 'Solicitudes de caja', route: '/tienda/solicitudes-caja', view: [], manage: [Permission.STORE_POS_AUTORIZAR] },
          // `[PDV.PV]` DM — lo que pasa en las cajas de la Suite. Enseña lo que debe haber en la gaveta: no es de la cajera.
          { id: 'store-pos-panel', label: 'Punto de venta', route: '/tienda/punto-de-venta', view: [Permission.STORE_POS_PANEL_VER], manage: [] },
          { id: 'store-pos-facturas', label: 'Facturas pedidas', route: '/tienda/facturas-pedidas', view: [], manage: [Permission.STORE_POS_FACTURA_ATENDER] },
          { id: 'store-pos-limits', label: 'Límites de la gaveta', route: '/tienda/limites-gaveta', view: [], manage: [Permission.STORE_POS_LIMITE_FIJAR] },
          { id: 'store-pos-voids', label: 'Retiros en caja', route: '/tienda/retiros', view: [Permission.STORE_POS_VOID_VER], manage: [Permission.STORE_POS_VOID_CAPTURAR] },
          // `[CH.1.2]` SIN `route` a propósito: la pantalla del checador es `[CH.0.10]` y
          // todavía no existe. Estar acá lo hace visible y quitable desde /admin/roles (un
          // permiso fuera del árbol no tiene casilla: nadie lo ve ni lo puede revocar);
          // sin `route`, los 404/403 no lo ofrecen como salida navegable
          // (`AccessibleRoutesService` filtra por `!!m.route`).
          { id: 'hr-attendance-kiosk', label: 'Checador de asistencia (kiosco)', view: [], manage: [Permission.HR_ATTENDANCE_CHECAR] },
        ],
      },
      {
        id: 'televenta',
        label: 'Telemarketing',
        icon: 'pi pi-headphones',
        route: '/telemarketing',
        modules: [
          { id: 'televenta', label: 'Telemarketing', route: '/telemarketing', view: [Permission.COMMERCIAL_TELEVENTA_VER], manage: [Permission.COMMERCIAL_TELEVENTA_OPERATE] },
          // [E.12] Cotizaciones de mayoreo. Módulo aparte con `route` propia: sin `route` el
          // permiso no se ofrece como salida navegable en los 404/403 (`AccessibleRoutesService`
          // filtra por `!!m.route`) y la casilla de /admin/roles no llevaría a ningún lado.
          { id: 'televenta-cotizaciones', label: 'Cotizaciones', route: '/telemarketing/cotizaciones', view: [Permission.COMMERCIAL_QUOTES_VER, Permission.COMMERCIAL_QUOTES_VER_ALL], manage: [Permission.COMMERCIAL_QUOTES_GESTIONAR, Permission.COMMERCIAL_QUOTES_PRECIO_LISTA] },
          // `[AX.16]` Venía de Comercial (`/comercial/documentos`): es lo que sale del canal. Mismo id
          // y misma clave — mudar el módulo no toca `role_permissions` ni pide re-login (ADR-054).
          { id: 'sales-docs', label: 'Facturación de Telemarketing', route: '/telemarketing/documentos', view: [Permission.COMMERCIAL_SALES_DOCS_VER], manage: [] },
        ],
      },
      {
        id: 'compras',
        label: 'Compras / Reabastecimiento',
        icon: 'pi pi-shopping-bag',
        route: '/compras',
        modules: [
          // ⚠️ La otra mitad del permiso compartido — ver el comentario largo en el módulo
          // 'existencia' del proyecto Almacén. Mismo componente, mismos números, un solo permiso.
          { id: 'compras-existencia', label: 'Existencia', route: '/compras/existencia', view: [Permission.EXISTENCIA_VER], manage: [Permission.EXISTENCIA_GESTIONAR] },
          // `[PQ.94]` Temporadas: se mira antes de pedir (como Existencia). Una sola puerta de escritura de la temporada.
          { id: 'compras-temporadas', label: 'Temporadas', route: '/compras/temporadas', view: [Permission.COMPRAS_TEMPORADAS_VER], manage: [Permission.COMPRAS_TEMPORADAS_GESTIONAR] },
          // `[PQ.3.5]` Calendario de compras: se mira antes de pedir. Marcar el día (GESTIONAR) y definir el ciclo
          // (CICLO) son dos claves: el ciclo lo define la gerencia de compras (DC8).
          { id: 'compras-calendario', label: 'Calendario de compras', route: '/compras/calendario', view: [Permission.COMPRAS_CALENDARIO_VER], manage: [Permission.COMPRAS_CALENDARIO_GESTIONAR, Permission.COMPRAS_CALENDARIO_CICLO] },
          // `[PQ.3.8]` Proveedores › Citas: la agenda con el proveedor (DC41: agendan Compras, Mercadotecnia y Tesorería).
          { id: 'compras-citas', label: 'Citas con proveedores', route: '/compras/citas', view: [Permission.COMPRAS_CITAS_VER], manage: [Permission.COMPRAS_CITAS_AGENDAR] },
          { id: 'compras-pedido', label: 'Pedido', route: '/compras/pedido', view: [Permission.COMPRAS_PEDIDO_VER], manage: [Permission.COMPRAS_PEDIDO_GESTIONAR] },
          { id: 'compras-red', label: 'Red de abasto', route: '/compras/red', view: [Permission.COMPRAS_RED_VER], manage: [Permission.COMPRAS_RED_GESTIONAR] },
          { id: 'compras-requisiciones', label: 'Requisiciones', route: '/compras/requisiciones', view: [Permission.COMPRAS_REQUISICIONES_VER], manage: [Permission.COMPRAS_REQUISICIONES_GESTIONAR, Permission.COMPRAS_REQUISICIONES_AUTORIZAR, Permission.COMPRAS_REQUISICION_CANCELAR] },
          { id: 'compras-ordenes', label: 'Órdenes de compra', route: '/compras/ordenes', view: [Permission.COMPRAS_ORDENES_VER], manage: [Permission.COMPRAS_ORDENES_GESTIONAR] },
          // `[PQ.149]` El aviso de entrega compromete renglones de estas OC (lo «en camino» de `[PQ.152]` se verá aquí):
          // por eso su clave cuelga de este nodo mientras su pantalla (`[PQ.151]`) no exista.
          { id: 'compras-oc-abiertas', label: 'Abiertas en Kepler', route: '/compras/oc-abiertas', view: [Permission.COMPRAS_PEDIDO_VER], manage: [Permission.COMPRAS_OC_CANCELAR, Permission.COMPRAS_OC_EDITAR, Permission.COMPRAS_AVISO_ENTREGA] },
          { id: 'compras-entradas', label: 'Vale de entrada', route: '/compras/entradas', view: [Permission.COMPRAS_ENTRADAS_VER], manage: [Permission.COMPRAS_ENTRADAS_GESTIONAR, Permission.COMPRAS_ENTRADAS_VALIDAR] },
          // RE.20.1 — fusionada con `Control de entradas · Listado`: es la misma pantalla con
          // otro lente, así que la gatea el mismo permiso.
          //
          // `[AUTHZ.5]` — Acá decía que `COMPRAS_360_VER` "queda huérfano a propósito… un permiso
          // de más no le abre nada a nadie". Es cierto para el árbol y **falso para el guard**:
          // `purchase-adjustments.controller` exige esa clave en 2 rutas (`compras-360` y sus
          // filtros), que son las que llenan esta tabla. Estando fuera del árbol no se podía
          // otorgar a un rol nuevo desde `/admin/roles`. Va como `view` junto al otro.
          // `[RE.47]` Antes «Costo por compra» en `/compras/costo-por-compra` (hoy redirect): abre en la
          // cola «Por revisar». El `id` se conserva: lo usan los permisos ya otorgados.
          { id: 'compras-360', label: 'Aplicación', route: '/compras/revision-facturas', view: [Permission.COMPRAS_ENTRADAS_VER, Permission.COMPRAS_360_VER], manage: [Permission.COMPRAS_COSTO_DECIDIR] },
          { id: 'compras-costo-neto', label: 'Costo por proveedor', route: '/compras/costo-neto', view: [Permission.COMPRAS_COSTO_NETO_VER], manage: [] },
          { id: 'compras-costo-estandar', label: 'Costo estándar', route: '/compras/costo-estandar', view: [Permission.COMPRAS_COSTO_ESTANDAR_VER], manage: [] },
          { id: 'compras-descuentos', label: 'Descuentos y apoyos', route: '/compras/descuentos', view: [Permission.COMPRAS_DESCUENTOS_VER], manage: [Permission.COMPRAS_DESCUENTOS_GESTIONAR] },
          { id: 'compras-hallazgos', label: 'Hallazgos', route: '/compras/hallazgos', view: [Permission.COMPRAS_HALLAZGOS_VER], manage: [Permission.COMPRAS_HALLAZGOS_GESTIONAR] },
          // WMS-REC.8 — se ve con el permiso de Hallazgos (la bandeja es del comprador). [PQ.112.19] Decidir pide la llave que
          // sólo tiene Compras: la de gestionar hallazgos también la tienen tiendas, Finanzas, Mercadotecnia y Tesorería.
          { id: 'compras-reclamos', label: 'Reclamos de recepción', route: '/compras/reclamos', view: [Permission.COMPRAS_HALLAZGOS_VER], manage: [Permission.COMPRAS_COSTO_DECIDIR] },
          // `[FLT.15]` Tercera bandeja del mismo comprador, mismo par de permisos. Lo que llega
          // acá lo captura el mostrador: es la única señal de demanda que ningún feed puede ver,
          // porque una venta que no ocurrió no deja rastro en el ERP.
          { id: 'compras-faltantes', label: 'Faltantes de piso', route: '/compras/faltantes', view: [Permission.COMPRAS_HALLAZGOS_VER], manage: [Permission.COMPRAS_HALLAZGOS_GESTIONAR] },
          { id: 'compras-proveedores', label: 'Proveedores', route: '/compras/proveedores', view: [Permission.COMPRAS_PROVEEDORES_VER], manage: [Permission.COMPRAS_PROVEEDORES_GESTIONAR] },
          { id: 'compras-categorias', label: 'Categorías', route: '/compras/categorias', view: [Permission.COMPRAS_CATEGORIAS_VER], manage: [Permission.COMPRAS_CATEGORIAS_GESTIONAR] },
          // [CAT.1] El catálogo se mudó de Ventas a Compras «porque quien lo mantiene es el
          // comprador»: la ruta, el menú lateral y el aterrizaje de /compras ya vivían acá — el
          // nodo del árbol se había quedado listado bajo Ventas, apuntando afuera de su proyecto.
          { id: 'products', label: 'Catálogo', route: '/compras/catalogo', view: [Permission.COMMERCIAL_PRODUCTS_VER], manage: [Permission.COMMERCIAL_PRODUCTS_GESTIONAR] },
          // `[NP.7]` Levantamiento del Catálogo digital: TODA persona escanea y fotografía productos desde el celular
          // (Francisco, 2026-11-02: «todos participan en la construcción del catálogo digital»). ⚠️ SIN ruta A PROPÓSITO,
          // mismo precedente que `servicio-reportar`: la clave se reparte a todo rol con personas, y si abriera un destino
          // en el mapa les quitaría a cajeras y almacenistas su entrada directa desde «Mi trabajo». Se llega con el botón
          // «Levantar productos» del header (`/levantamiento`).
          { id: 'compras-levantamiento', label: 'Levantamiento de fichas', route: '', view: [Permission.CATALOGO_LEVANTAR], manage: [] },
          // `[NP.7.L.3b]` Catálogo digital › Por revisar: quien decide lo levantado (otra clave que quien levanta).
          { id: 'compras-catalogo-digital', label: 'Catálogo digital', route: '/compras/catalogo/digital', view: [], manage: [Permission.CATALOGO_FICHAS_REVISAR] },
          // `[CPK.1.3]` Cambios de costo y precio a Kepler: Compras propone y uno de los cuatro aprueba (D4). Las dos claves son
          // actos. `[CPK.1.4]` La pantalla es la pestaña «Cambios» del Catálogo (`/compras/catalogo/cambios`, CATALOGO_TABS), y
          // por eso el nodo va SIN ruta propia: se llega por el Catálogo (quien aprueba sin ver el Catálogo no la alcanza).
          { id: 'compras-cambios-precio', label: 'Cambios de costo y precio', route: '', view: [], manage: [Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR] },
          // Fase TP (ADR-064) — la "cuenta por pagar" a proveedor de mercancía que
          // alimenta el Calendario de Pagos de Finanzas. Permiso propio.
          { id: 'compras-obligaciones', label: 'Obligaciones a proveedor', route: '/compras/obligaciones', view: [Permission.COMPRAS_OBLIGACIONES_VER], manage: [Permission.COMPRAS_OBLIGACIONES_GESTIONAR, Permission.COMPRAS_PLAZOS_AUTORIZAR] },
        ],
      },
      {
        id: 'finanzas',
        label: 'Finanzas',
        icon: 'pi pi-wallet',
        route: '/finanzas',
        modules: [
          { id: 'bancos', label: 'Bancos (conciliación)', route: '/finanzas/bancos', view: [Permission.FINANCE_BANK_VER], manage: [Permission.FINANCE_BANK_GESTIONAR, Permission.FINANCE_BANK_TRASPASO_CONFIRMAR, Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR, Permission.FINANCE_BANK_COBRO_CLIENTE_REGISTRAR, Permission.FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE] },
          // [CSU.51] Tres módulos con la misma ruta, para repartir cada lista por separado: son de entrada, no acciones de Bancos
          // (telemarketing identifica sus depósitos y no ve Bancos).
          { id: 'depositos-sucursales', label: 'Depósitos por identificar: sucursales', route: '/finanzas/depositos-por-identificar', view: [Permission.FINANCE_BANK_IDENTIFICAR_TIENDAS], manage: [] },
          { id: 'depositos-clientes', label: 'Depósitos por identificar: clientes', route: '/finanzas/depositos-por-identificar', view: [Permission.FINANCE_BANK_IDENTIFICAR_CLIENTES], manage: [] },
          { id: 'depositos-resto', label: 'Depósitos por identificar: todos', route: '/finanzas/depositos-por-identificar', view: [Permission.FINANCE_BANK_IDENTIFICAR_RESTO], manage: [] },
          { id: 'cobranza', label: 'Cobranza (comprobantes)', route: '/finanzas/cobranza', view: [Permission.FINANCE_COLLECTIONS_VER], manage: [Permission.FINANCE_COLLECTIONS_GESTIONAR] },
          { id: 'cartera', label: 'Crédito de clientes', route: '/finanzas/cartera', view: [Permission.FINANCE_RECEIVABLES_VER], manage: [Permission.FINANCE_CARTERA_TELEFONOS, Permission.FINANCE_PEDIDOS_AUTORIZAR] },
          // [CAU.8.3] Crédito › Depósitos: qué cobro de crédito todavía no está en el banco. Sólo lee (D23).
          { id: 'credito-depositos', label: 'Depósitos de crédito', route: '/finanzas/credito/depositos', view: [Permission.FINANCE_CREDITO_DEPOSITOS_VER], manage: [] },
          { id: 'pagos-comprobantes', label: 'Pagos a proveedor (comprobantes)', route: '/finanzas/pagos-comprobantes', view: [Permission.FINANCE_PAYMENTS_VER], manage: [Permission.FINANCE_PAYMENTS_GESTIONAR] },
          // [PP.1] Pronto pago. Sólo lectura (pagar se hace en Tesorería, no acá): reusa
          // FINANCE_PAYMENTS_VER, sin permiso nuevo → sin migración ni re-login.
          { id: 'pronto-pago', label: 'Pronto pago (descuento por pagar a tiempo)', route: '/finanzas/pronto-pago', view: [Permission.FINANCE_PAYMENTS_VER], manage: [] },
          // [ECA.2] Estado de cuenta de acreedores. Sólo lectura (los pagos se aplican en Kepler):
          // reusa FINANCE_PAYMENTS_VER, sin permiso nuevo → sin migración ni re-login. Va ANTES de
          // `calendario-pagos` a propósito: la "casa" de una clave es el ÚLTIMO módulo que la usa
          // (`indiceDeClaves`), y la de FINANCE_PAYMENTS_VER debe seguir siendo el Calendario.
          { id: 'estado-cuenta-acreedores', label: 'Estado de cuenta de acreedores', route: '/finanzas/estado-cuenta-acreedores', view: [Permission.FINANCE_PAYMENTS_VER], manage: [] },
          // `[PGP.229]` Las facturas recibidas fuera de norma fiscal (S01, régimen ≠ 612) que esperan decisión. Se VE con
          // FINANCE_PAYMENTS_VER (el 409 del Calendario manda aquí) y se DECIDE con su clave propia. Va ANTES de
          // `calendario-pagos` por la misma razón que el estado de cuenta: la casa de FINANCE_PAYMENTS_VER es el Calendario.
          { id: 'facturas-fuera-de-norma', label: 'Facturas fuera de norma', route: '/finanzas/facturas-fuera-de-norma', view: [Permission.FINANCE_PAYMENTS_VER], manage: [Permission.FINANCE_CFDI_NORMA_DECIDIR] },
          // Fase TP (ADR-064) — el calendario prospectivo (asigna obligaciones ya
          // autorizadas a un día, dentro de la capacidad de Presupuestos). Reusa
          // FINANCE_PAYMENTS_* (misma familia que Programa de Pagos/Pagos a proveedor).
          // TP.6 — dos permisos de manage a propósito: GESTIONAR prepara (asigna/reprograma/
          // prepara), AUTORIZAR libera el lote (separación de funciones, precedente
          // COMPRAS_ENTRADAS_GESTIONAR/VALIDAR). Ver el comentario largo en permissions.ts.
          { id: 'caja-general', label: 'Caja General', route: '/finanzas/caja-general', view: [Permission.FINANCE_CAJA_VER], manage: [Permission.FINANCE_CAJA_GESTIONAR, Permission.FINANCE_CAJA_AUTORIZAR, Permission.FINANCE_CAJA_VENTANILLA] },
          // `[CG.105]` El corte diario y el expediente del día, derivados del Access `Control`
          // (30,199 arqueos desde 2013-09-13). Es lo que se revisa cada mañana para ver si el
          // corte coincide con lo que hay físicamente. ⛔ `manage` VACÍO a propósito: se captura
          // en Control y corregirlo se corrige allá — una pantalla que edita el espejo fabrica
          // una segunda verdad (mismo criterio que ADR-040 con ContPAQi).
          { id: 'caja-expediente', label: 'Corte diario de Caja General', route: '/finanzas/caja-general/expediente', view: [Permission.FINANCE_CAJA_VER], manage: [] },
          // [CS.2] Caja Fuerte (CAOS): reporte de movimientos de efectivo del dispositivo AST700.
          { id: 'caja-fuerte', label: 'Caja Fuerte (CAOS)', route: '/finanzas/caos', view: [Permission.FINANCE_CAOS_VER], manage: [Permission.FINANCE_CAOS_VINCULOS_VER] },
          // `[SM.9]` Llegó de `/almacen/cuadre`: el Supervisor de Movimientos (ADR-029)
          // cuadra el arqueo ciego contra el corte de caja. Su permiso `RECONCILIATION_*`
          // es de dominio propio y NO cambió con la mudanza — el árbol sólo dice dónde
          // se muestra la casilla, no qué concede.
          { id: 'cuadre', label: 'Cuadre / Supervisor de movimientos', route: '/finanzas/cuadre', view: [Permission.RECONCILIATION_VER], manage: [Permission.RECONCILIATION_GESTIONAR] },
          { id: 'calendario-pagos', label: 'Calendario de pagos', route: '/finanzas/calendario-pagos', view: [Permission.FINANCE_PAYMENTS_VER], manage: [Permission.FINANCE_PAYMENTS_GESTIONAR, Permission.FINANCE_PAYMENT_CALENDAR_AUTORIZAR, Permission.FINANCE_CHARGE_CONTRACTS_GESTIONAR, Permission.FINANCE_CORTE_LIBERAR] },
          // `[PGP.20]` TP.7 — vino del nodo de Compras el 2026-10-27, junto con la ruta: es el paso
          // siguiente del Calendario. CONSERVA los permisos de Compras a proposito, para que la
          // mudanza no le de ni le quite acceso a nadie. Aprobar la solicitud exige ademas
          // FINANCE_PAYMENT_CALENDAR_AUTORIZAR — lo exige el endpoint, no este nodo.
          { id: 'finanzas-cuentas-pago', label: 'Cuentas de pago a proveedor', route: '/finanzas/cuentas-pago', view: [Permission.COMPRAS_OBLIGACIONES_VER], manage: [Permission.COMPRAS_OBLIGACIONES_GESTIONAR] },
          // Presupuestos se movió a su PROPIO proyecto top-level (`presupuestos`, /presupuesto):
          // es responsable distinto de Tesorería/Finanzas (decisión usuario 2026-09-17). Ver el nodo abajo.
          // `[AUTHZ.5]` `FINANCE_RECON_RECIBIR` estaba en el enum y **fuera del árbol**: no se podía
          // otorgar desde acá. No es un permiso de pantalla sino un MARCADOR — `maat-recon-tasks`
          // consulta `role_permissions` directo para saber a qué roles repartirle tareas. Sin
          // casilla, el equipo de conciliación sólo se podía cambiar por SQL.
          { id: 'tareas', label: 'Tareas de conciliación', route: '/finanzas/tareas', view: [Permission.FINANCE_BANK_VER], manage: [Permission.FINANCE_RECON_ASIGNAR, Permission.FINANCE_RECON_RECIBIR] },
          { id: 'egresos', label: 'Egresos contables', route: '/finanzas/egresos', view: [Permission.FINANCE_EXPENSES_VER], manage: [] },
          // [IG.1.4] El otro lado del libro. Permiso propio: hay roles que ven la venta y no el gasto.
          { id: 'ingresos', label: 'Ingresos contables', route: '/finanzas/ingresos', view: [Permission.FINANCE_INCOME_VER], manage: [] },
          // [CSU.1] Corte de caja POS → cobro → arqueo del turno. Sólo lectura (el cobro se captura en Kepler).
          // Las dos escrituras: convertir los tickets sin factura de un día (UD1201, ADR-129) y timbrar su global (CSU.GL.4).
          { id: 'cortes-sucursales', label: 'Cortes / Sucursales', route: '/finanzas/cortes-sucursales', view: [Permission.FINANCE_CORTES_VER], manage: [Permission.FINANCE_CORTES_CONVERTIR, Permission.FINANCE_CORTES_TIMBRAR_GLOBAL] },
          // GX.10 — una sola pantalla para el ciclo del gasto: el tablero para quien puede
          // ver, la captura mínima para quien sólo captura. Antes eran dos nodos porque
          // eran dos rutas.
          // [GX.71] HISTORIAL_TODOS va en `manage` y no en `view`: es una llave extra dentro del
          // módulo, y en `view` haría aparecer la tarjeta de Gastos a quien sólo la tuviera.
          // `[GX.83]` La entrada lleva al ÁREA de Gastos (sus pestañas, `[GX.80]`), no a la captura:
          // `/finanzas/gastos` es la pantalla de capturar un folio, a la que se llega con «Subir
          // evidencia». Desde «Mi trabajo» la gente caía ahí en vez de en sus vales. `gastos-inicio`
          // manda a la primera pestaña que la persona ve (`gastosAreaEntryGuard`).
          { id: 'gastos', label: 'Gastos (solicitudes, captura y evidencia)', route: '/finanzas/gastos-inicio', view: [Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_VER_ALL, Permission.FINANCE_EXPENSES_CAPTURAR], manage: [Permission.FINANCE_EXPENSES_COMPROBAR, Permission.FINANCE_FINDINGS_GESTIONAR, Permission.FINANCE_EXPENSES_HISTORIAL_TODOS, Permission.FINANCE_EXPENSES_IMPUESTOS] },
          { id: 'hallazgos', label: 'Hallazgos', route: '/finanzas/hallazgos', view: [Permission.FINANCE_AI_CHAT], manage: [Permission.FINANCE_FINDINGS_GESTIONAR] },
          { id: 'maat', label: 'Pregúntale a Maat', route: '/finanzas/maat', view: [Permission.FINANCE_AI_CHAT], manage: [Permission.FINANCE_FINDINGS_GESTIONAR] },
        ],
      },
      {
        // Fase PU (ADR-066) — Presupuestos como PROYECTO propio, fuera de Finanzas (decisión usuario
        // 2026-09-17): responsable distinto de Tesorería/Finanzas. Una sola pantalla con sub-vistas
        // internas (ejercicios/flujo/campañas/capacidad/gastos) por Segmented, no rutas separadas.
        // ⚠️ `[TES.15]` Eso dejó de ser cierto: el diagnóstico de Tesorería es una RUTA aparte.
        id: 'presupuestos',
        label: 'Presupuestos',
        icon: 'pi pi-chart-pie',
        route: '/presupuesto',
        modules: [
          // `[PVI.10]` `PRESUPUESTOS_APROBAR` va en `manage` y no en `view`: quien sólo aprueba
          // igual necesita ENTRAR a la pantalla —no se firma lo que no se ve—, y `manage` es lo
          // que `entryPermissions` suma para decidir si la entrada se le abre. No se agrega al
          // `MODULE_GROUP` `presupuestos` (molde TP.6): ahí se otorgaría "de paquete" junto con
          // GESTIONAR, que es exactamente lo que esta clave viene a separar.
          { id: 'presupuesto', label: 'Presupuesto', route: '/presupuesto', view: [Permission.PRESUPUESTOS_VER], manage: [Permission.PRESUPUESTOS_GESTIONAR, Permission.PRESUPUESTOS_APROBAR] },
          // `[TES.15]` ⛔ Sin este renglón la pantalla EXISTE y nadie puede llegar: la ruta estaba
          // registrada y el enlace no. Es la mitad del defecto que `[LC.6.2]` documentó —allá el
          // permiso estaba declarado y sin repartir; acá el permiso está bien y falta la puerta—.
          // **Una pantalla sin entrada en el mapa no está entregada, está escrita.**
          // Mismo permiso que su hermana: los dos endpoints ya exigen `PRESUPUESTOS_VER`, así que
          // esto NO agrega nada al JWT y nadie tiene que re-loguearse.
          // ⛔ `manage: []` NO es decorativo: es OBLIGATORIO en `AuthzModule` (línea 40 de este
          // archivo) y sin él `clavesDeModulo` hace `[...m.manage]` y `entryPermissions` hace
          // `m.manage.forEach` sobre `undefined`. Medido: **26 pruebas de `contracts` y 60 de
          // `view` en rojo**, todas con el mismo TypeError, y ninguna menciona a Tesorería — se
          // lee como si el árbol entero estuviera roto. Va vacío porque la pantalla es un
          // diagnóstico de LECTURA: no hay nada que gestionar en ella.
          { id: 'tesoreria-diagnostico', label: 'Tesorería · diagnóstico', route: '/presupuesto/tesoreria', view: [Permission.PRESUPUESTOS_VER], manage: [] },
          // `[PU.13]` El estimado de ingresos por día (bancos y caja general) con lo real al lado.
          // `[PU.22]` Finanzas sube el estimado nuevo (INGRESOS_SUBIR) y Dirección lo pone vigente (APROBAR).
          { id: 'ingresos-estimado', label: 'Ingresos · estimado', route: '/presupuesto/ingresos', view: [Permission.PRESUPUESTOS_VER], manage: [Permission.PRESUPUESTOS_INGRESOS_SUBIR, Permission.PRESUPUESTOS_APROBAR] },
        ],
      },
      {
        id: 'contabilidad',
        label: 'Contabilidad',
        icon: 'pi pi-calculator',
        route: '/contabilidad',
        modules: [
          { id: 'listas-sat', label: 'Listas SAT (EFOS 69-B / Art. 69)', route: '/contabilidad/listas-sat', view: [Permission.FISCAL_LISTAS_VER], manage: [Permission.FISCAL_LISTAS_GESTIONAR] },
          { id: 'cfdi', label: 'CFDI', route: '/contabilidad/cfdi', view: [Permission.FISCAL_CFDI_VER], manage: [] },
          // Un solo módulo con dos pantallas (no asociados + libro completo del mes); el
          // par de permisos vive acá y en ningún otro nodo. La ruta apunta a la principal.
          { id: 'libro-compras', label: 'Libro de Compras (no asociados → TXT a ContPAQi)', route: '/contabilidad/movimientos-no-asociados', view: [Permission.FISCAL_PURCHASE_BOOK_VER], manage: [Permission.FISCAL_PURCHASE_BOOK_GESTIONAR] },
          // `[CP.8.32]` El puente a ContPAQi. Vecino del Libro de Compras y con permiso propio:
          // los dos emiten TXT al mismo sistema, pero el libro es el trámite MENSUAL de compras y
          // esto es el flujo CONTINUO de egresos de banco. Quien revisa uno no revisa el otro.
          // ⛔ La ruta es `-puente`, NO `/contabilidad/contpaqi`: esa página ya existía desde
          // CP.1–CP.4 (los libros fiscales) y la gatea `FISCAL_CONTAB_VER`. Apuntar este nodo
          // ahí mandaba a quien sólo tiene el permiso del puente a una ruta que lo rebota —
          // el mismo defecto de gates mal partidos de `[IC.13]`.
          { id: 'contpaqi-puente', label: 'Puente ContPAQi (egresos → póliza)', route: '/contabilidad/contpaqi-puente', view: [Permission.FISCAL_CONTPAQI_BRIDGE_VER], manage: [Permission.FISCAL_CONTPAQI_BRIDGE_GESTIONAR, Permission.FISCAL_CONTPAQI_BRIDGE_CATEGORIZAR] },
          { id: 'facturar', label: 'Facturación (emisión CFDI)', route: '/contabilidad/facturar', view: [Permission.FISCAL_FACTURAR_VER], manage: [Permission.FISCAL_FACTURAR_GESTIONAR] },
          { id: 'conciliacion', label: 'Conciliación fiscal', route: '/contabilidad/conciliacion', view: [Permission.FISCAL_CONCILIACION_VER], manage: [Permission.FISCAL_REP_RECLAMAR] },
          { id: 'diot', label: 'DIOT / IVA', route: '/contabilidad/diot', view: [Permission.FISCAL_DIOT_VER], manage: [] },
          { id: 'descarga', label: 'Descarga masiva CFDI', route: '/contabilidad/descarga', view: [Permission.FISCAL_DESCARGA_VER], manage: [Permission.FISCAL_DESCARGA_GESTIONAR] },
          { id: 'materialidad', label: 'Expediente de materialidad', route: '/contabilidad/materialidad', view: [Permission.FISCAL_MATERIALIDAD_VER], manage: [Permission.FISCAL_MATERIALIDAD_GESTIONAR] },
          { id: 'contabilidad', label: 'Contabilidad electrónica', route: '/contabilidad/contabilidad', view: [Permission.FISCAL_CONTAB_VER], manage: [Permission.FISCAL_CONTAB_GESTIONAR] },
          // `[CPA.0]` El semáforo de cierre: qué mes ya está asentado en ContPAQi y cuál no.
          // ⭐ Reusa `FISCAL_CONTAB_VER` a propósito y NO estrena permiso: lo mira exactamente
          // quien ya revisa los libros fiscales, y así nace repartido en prod — la condición que
          // `[LC.6.2]` midió que faltaba (un módulo no está entregado hasta que su permiso está
          // REPARTIDO, no sólo declarado en el enum). Sin `manage`: esta pantalla no asienta nada.
          { id: 'cierre-contable', label: 'Cierre contable (qué mes falta)', route: '/contabilidad/cierre', view: [Permission.FISCAL_CONTAB_VER], manage: [] },
          // `[CPA.10]` La bandeja «Mi cierre»: la portada del proyecto. Mismo permiso que el
          // semáforo —ya repartido— por la misma razón: la mira quien lleva los libros, y así no
          // estrena puerta que alguien deba repartir. `manage` sí existe acá: cerrar el lazo
          // (declarar qué pasó al cargar el archivo) es una escritura, aunque NO vaya a ContPAQi.
          { id: 'mi-cierre', label: 'Mi cierre (qué le toca a contabilidad)', route: '/contabilidad/mi-cierre', view: [Permission.FISCAL_CONTAB_VER], manage: [Permission.FISCAL_CONTAB_GESTIONAR] },
          { id: 'impuestos', label: 'Impuestos provisionales', route: '/contabilidad/impuestos', view: [Permission.FISCAL_IMPUESTOS_VER], manage: [] },
          { id: 'credenciales', label: 'Credenciales SAT (e.firma)', route: '/contabilidad/credenciales', view: [], manage: [Permission.FISCAL_CREDENCIALES_GESTIONAR] },
        ],
      },
      {
        id: 'reparto',
        label: 'Reparto / Última Milla',
        icon: 'pi pi-send',
        route: '/reparto',
        modules: [
          { id: 'reparto-despacho', label: 'Despacho (tienda)', route: '/reparto', view: [Permission.REPARTO_DESPACHAR], manage: [] },
          { id: 'reparto-entrega', label: 'Entrega (repartidor)', route: '/reparto', view: [Permission.REPARTO_ENTREGAR], manage: [] },
          // Fase SU (ADR-067). Vive acá y no en Almacén por decisión de Edgar (2026-09-17): el
          // surtido prepara lo que se reparte. Tiene ruta PROPIA (`/reparto/surtido`), a
          // diferencia de los dos de arriba que apuntan los dos a `/reparto` — eso era lo que
          // hacía rebotar a `REPARTO_ENTREGAR`.
          { id: 'reparto-surtido', label: 'Surtido', route: '/reparto/surtido', view: [Permission.COMMERCIAL_PICKING_VER], manage: [Permission.COMMERCIAL_PICKING_GESTIONAR] },
        ],
      },
      {
        // `[AUTHZ.5]` — El bot de WhatsApp **no tiene pantalla todavía** (`libs/whatsapp` es sólo
        // backend), pero sus dos permisos ya los exige `whatsapp-broadcast.controller` en 4 rutas.
        // Estando fuera del árbol no había forma de otorgarlos desde `/admin/roles`: los 9 usuarios
        // que hoy los tienen los recibieron por seed, y un rol nuevo no podía. `route` vacío porque
        // aún no hay a dónde ir — el nodo existe para poder repartir el permiso, que es el punto.
        id: 'whatsapp',
        label: 'WhatsApp (bot)',
        icon: 'pi pi-whatsapp',
        route: '',
        modules: [
          { id: 'whatsapp-bot', label: 'Bot conversacional', route: '', view: [Permission.WHATSAPP_BOT_VER], manage: [Permission.WHATSAPP_BOT_GESTIONAR] },
        ],
      },
      {
        // Fase DEV (2026-10-01) — la bitácora del equipo de desarrollo. Nace porque las ideas de
        // proyecto «no se escribían»: cada una se da de alta como una orden con folio, objetivo
        // (escrito o dictado), evidencia adjunta y un responsable. Vive en el espacio 9 del mapa
        // (Sistemas, Servicios y Mantenimiento), que ya declaraba «proyectos» sin módulo (P-10).
        id: 'desarrolladores',
        label: 'Desarrolladores',
        icon: 'pi pi-code',
        route: '/desarrolladores',
        modules: [
          { id: 'dev-proyectos', label: 'Proyectos', route: '/desarrolladores/proyectos', view: [Permission.DEV_PROJECTS_VER], manage: [Permission.DEV_PROJECTS_GESTIONAR] },
        ],
      },
      {
        // Fase RH (ADR-084) — `[RH.1.7]` Personal: la asistencia que hoy vive en Mega Talento (horarios
        // deducidos, bolsa semanal de tolerancia, incidencias con cierre semanal) y los relojes checadores.
        // ⚠️ La etiqueta NO es «Recursos Humanos» a propósito: así se llama el ESPACIO, y la migaja deduplica
        // etiquetas iguales — se perdería el enlace al inicio del proyecto (`/rh`).
        // `hr-attendance-kiosk` (la cuenta del kiosco) se queda en `pdv`: es otra puerta, sin pantalla de RH.
        // `rh-relojes` no tiene VER: el semáforo y la administración de los relojes son la misma pantalla.
        id: 'rh',
        label: 'Personal',
        icon: 'pi pi-id-card',
        route: '/rh',
        modules: [
          { id: 'rh-asistencia', label: 'Asistencia', route: '/rh/asistencia', view: [Permission.HR_ATTENDANCE_VER], manage: [Permission.HR_ATTENDANCE_GESTIONAR] },
          { id: 'rh-incidencias', label: 'Incidencias y cierre semanal', route: '/rh/incidencias', view: [Permission.HR_INCIDENTS_CAPTURAR, Permission.HR_INCIDENTS_AUDITAR], manage: [Permission.HR_INCIDENTS_CALIFICAR, Permission.HR_PERIOD_CLOSE] },
          { id: 'rh-relojes', label: 'Relojes checadores', route: '/rh/relojes', view: [], manage: [Permission.HR_DEVICES_GESTIONAR] },
          // `[RH.2.3]` Reclutamiento: candidatos, vacantes y revisiones (antes el portal de Mega Talento).
          { id: 'rh-reclutamiento', label: 'Reclutamiento', route: '/rh/reclutamiento', view: [Permission.HR_RECRUITMENT_VER], manage: [Permission.HR_RECRUITMENT_GESTIONAR] },
        ],
      },
      {
        // `[MDT.3]` Tareas por puesto (Fase MDT, migración de MDTask): el manual de cada puesto como dato.
        // ⚠️ `tareas-mias` NO tiene ruta A PROPÓSITO (precedente `servicio-reportar`): ENTREGAR se reparte a
        // todo rol con personas, y un destino en el mapa les quitaría a cajeras y almacenistas su entrada
        // directa a `/projects`. Se llega desde Mi trabajo (fuente `platform.checklist_runs`), que enlaza a
        // `/tareas/hoy`. Equipo y Manual SÍ tienen ruta: el espacio sólo aparece para jefaturas y RH.
        id: 'tareas',
        label: 'Tareas por puesto',
        icon: 'pi pi-check-square',
        route: '/tareas',
        modules: [
          { id: 'tareas-mias', label: 'Mis tareas del día', route: '', view: [Permission.TAREAS_PUESTO_ENTREGAR], manage: [] },
          { id: 'tareas-equipo', label: 'Tareas de mi equipo', route: '/tareas/equipo', view: [Permission.TAREAS_PUESTO_EQUIPO_VER], manage: [] },
          { id: 'tareas-manual', label: 'Manual por puesto', route: '/tareas/manual', view: [Permission.TAREAS_PUESTO_EQUIPO_VER], manage: [Permission.TAREAS_PUESTO_NORMA_GESTIONAR] },
        ],
      },
      {
        // `[MDT.3.4]` Vale de servicio (Fase MDT, D8/D8b): la constancia de un servicio que una persona
        // atiende y firma. NO es la Mesa de Servicio (Edgar, D8). Una sola pantalla de lista: lo mío para
        // quien levanta, la cola para quien atiende, todo para quien coordina — lo decide el servidor.
        id: 'vales',
        label: 'Vales de servicio',
        icon: 'pi pi-file-edit',
        route: '/vales',
        modules: [
          { id: 'vales-lista', label: 'Vales de servicio', route: '/vales/lista', view: [Permission.VALE_SERVICIO_LEVANTAR, Permission.VALE_SERVICIO_ATENDER, Permission.VALE_SERVICIO_GESTIONAR], manage: [Permission.VALE_SERVICIO_GESTIONAR] },
        ],
      },
      {
        // Fase MS (2026-10-02, ADR-081) — Mesa de Servicio: cualquier persona reporta un problema o
        // necesidad y el ticket es la tarea de quien lo atiende. Cola de TI primero, modelo multi-cola.
        // ⚠️ `servicio-reportar` NO tiene ruta A PROPÓSITO (mismo precedente que WhatsApp): la clave se
        // reparte a todo rol con personas, y si abriera un destino en el mapa de la suite les quitaría
        // la entrada directa a `/projects` a las cajeras y almacenistas, que hoy tienen un solo destino.
        // Se alcanza con el botón «Reportar un problema» del header (que lleva a `/servicio/solicitudes`).
        // Atención y Coordinación SÍ tienen ruta: el espacio 9 sólo aparece para quien atiende o coordina.
        // (`[MS.3.1]` — las rutas llegan JUNTO con las pantallas; antes el proyecto no tenía destinos.)
        id: 'servicio',
        label: 'Mesa de Servicio',
        icon: 'pi pi-ticket',
        route: '/servicio',
        modules: [
          { id: 'servicio-reportar', label: 'Reportar un problema', route: '', view: [Permission.SERVICIO_REPORTAR], manage: [] },
          { id: 'servicio-atencion', label: 'Atención de solicitudes', route: '/servicio/bandeja', view: [Permission.SERVICIO_ATENDER], manage: [] },
          { id: 'servicio-coordinacion', label: 'Coordinación y configuración', route: '/servicio/configuracion', view: [Permission.SERVICIO_COORDINAR], manage: [] },
          { id: 'servicio-reportes', label: 'Reportes de la mesa', route: '/servicio/reportes', view: [Permission.SERVICIO_COORDINAR], manage: [] },
        ],
      },
      {
        // `[AB.46]` Pendientes de sucursal — módulo propio (Edgar, 2026-11-03: «como módulo, no como
        // submódulo»). Junta las colas de TODOS los proyectos con trabajo de una sucursal; por eso no
        // cuelga de Almacén. Su llave abre la pantalla; las colas siguen con la llave de su dueño.
        id: 'sucursal',
        label: 'Pendientes de sucursal',
        icon: 'pi pi-inbox',
        route: '/sucursal',
        modules: [
          { id: 'sucursal-pendientes', label: 'Pendientes de la sucursal', route: '/sucursal/pendientes', view: [Permission.SUCURSAL_PENDIENTES_VER], manage: [] },
          // `[AU.46]` Antes `rh-preregistro` sin ruta bajo «Personal» de RH (el aviso de Mi trabajo que la abría nunca se
          // hizo): ahora vive en el proyecto de la sucursal, que sí es de encargados y auxiliares.
          { id: 'sucursal-personal', label: 'Personal de la sucursal', route: '/sucursal/personal', view: [], manage: [Permission.HR_PREREGISTRO_CAPTURAR] },
        ],
      },
    ],
  },

  // ═══════════════════════════════════════════════════════════════════════
  // APP: Vendedor (apps/vendor) — acceso general
  // ═══════════════════════════════════════════════════════════════════════
  {
    id: 'vendor',
    label: 'App Vendedor',
    icon: 'pi pi-briefcase',
    kind: 'access',
    accessPermission: Permission.VENDOR_APP_ACCESS,
    projects: [],
  },

  // ═══════════════════════════════════════════════════════════════════════
  // APP: Portal B2B (apps/portal) — acceso general
  // ═══════════════════════════════════════════════════════════════════════
  {
    id: 'portal',
    label: 'Portal B2B',
    icon: 'pi pi-shop',
    kind: 'access',
    accessPermission: Permission.PORTAL_B2B_ACCESS,
    projects: [],
  },
];

/** Todos los permisos referenciados por el árbol (hojas + accesos de app). */
export function allTreePermissions(): Set<Permission> {
  const set = new Set<Permission>();
  for (const app of AUTHZ_TREE) {
    if (app.accessPermission) set.add(app.accessPermission);
    for (const project of app.projects) {
      for (const mod of project.modules) {
        mod.view.forEach((p) => set.add(p));
        mod.manage.forEach((p) => set.add(p));
      }
    }
  }
  return set;
}

/**
 * `[AU.33]` — La lógica de SELECCIÓN sobre este árbol (tri-estado, cascada, diferencia contra el
 * perfil, de claves a pantallas) vive en `./authz-selection` y se re-exporta desde acá.
 *
 * Por qué por acá y no con alias propio: `tsconfig.base.json` declara una subruta por archivo y la
 * config de Nx no se toca sin autorización. Colgarlo de este módulo —que ya tiene alias y que es
 * justo el dato sobre el que la lógica opera— cuesta cero y no cambia a ningún consumidor.
 *
 * ⚠️ `authz-selection.ts` importa de acá **sólo tipos** (`import type`), para que esta pareja no
 * sea un ciclo en runtime. Si alguna vez necesita un valor de este archivo, NO lo importe: que se
 * lo pasen por parámetro, que es como ya recibe el árbol.
 */
export * from './authz-selection';
