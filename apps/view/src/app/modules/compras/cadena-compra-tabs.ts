import { PageTab } from '../../shared/components/page-tabs/page-tabs.component';
import { Permission } from '../../core/constants/permissions';

/**
 * `[NAV.7]` **La cadena de compra, un apartado por documento** (Edgar, 2026-12-18: «darle su apartado a cada
 * sub-módulo: pedido, orden de compra, vale de entrada, orden de entrada y aplicación»).
 *
 * Es la cadena de Kepler, en el orden en que avanza el documento:
 *   X-A-30 requisición → X-A-35 orden de compra → X-A-37 vale de entrada → X-A-40 orden de entrada → X-A-20 aplicación.
 *
 * Antes eran dos apartados que mezclaban pasos: «Seguimiento de compra» (requisiciones + órdenes de compra) y
 * «Control de entradas» (la captura de la factura, que es el vale, junto con el control de lo que llegó, que es la
 * orden de entrada). Las decisiones, firmadas el 2026-12-18 sobre la maqueta:
 *  1. Requisiciones es una pestaña de Pedido: la requisición es lo que el pedido genera.
 *  2. Recibir el camión sigue en Almacén; aquí la orden de entrada sólo se consulta.
 *  3. Control de entradas se parte: captura y duplicadas → Vale; cobertura, listado, sin OC, reclamos y
 *     parámetros → Orden de entrada; la revisión de facturas → Aplicación (renglón propio en el menú).
 *  4. Cada pestaña conserva su llave: nadie gana ni pierde una pantalla con este cambio.
 *
 * ⛔ `[AUD-A5]` Ningún apartado se llama como una de sus pestañas: la migaja toma el nombre del apartado.
 * ⛔ La barra la pinta cada página (lección de `[NAV.2]`); quien cambie una pestaña de lugar cambia también la
 *    constante que importa la página, o la página pinta la barra del apartado equivocado.
 * ⚠️ «Captura de facturas» (`/compras/entradas`) es prefijo de todas las rutas de Orden de entrada, y «Cobertura»
 *    (`/compras/entradas/control`) lo es de «Capturas duplicadas». El menú resuelve el choque con la ruta MÁS
 *    LARGA que contiene la URL (`areaDeLaUrl`), y las dos entradas del menú van con `exact: true`.
 */

/** Pedido: qué pedir, y la requisición que eso genera. */
export const PEDIDO_LABEL = 'Pedido';
export const PEDIDO_TABS: PageTab[] = [
  {
    label: 'Armar pedido',
    route: '/compras/pedido',
    icon: 'pi pi-cart-plus',
    permission: Permission.COMPRAS_PEDIDO_VER,
  },
  {
    // `[PQ.28]` D3: la requisición se genera, se aprueba y se sigue desde Pedido («Lo pedido»); la lista completa
    // vive aquí, a un clic, para buscar una en particular.
    label: 'Requisiciones',
    route: '/compras/requisiciones',
    icon: 'pi pi-file-edit',
    permission: Permission.COMPRAS_REQUISICIONES_VER,
  },
];

/** Orden de compra: la X-A-35 de Kepler y el interruptor que escribe en Kepler. */
export const ORDEN_COMPRA_LABEL = 'Orden de compra';
export const ORDEN_COMPRA_TABS: PageTab[] = [
  {
    // `[PQ.16]` D21: la orden de compra ES la de Kepler. Lo que quedó abierto y tapa el pedido.
    label: 'Abiertas en Kepler',
    route: '/compras/oc-abiertas',
    icon: 'pi pi-shopping-cart',
    permission: Permission.COMPRAS_PEDIDO_VER,
  },
  {
    // `[PQ.20]` Verlo = ver requisiciones; cambiarlo pide `COMPRAS_KEPLER_ESCRITURA` (lo gatean página y endpoint).
    label: 'Escritura a Kepler',
    route: '/compras/kepler-escritura',
    icon: 'pi pi-power-off',
    permission: Permission.COMPRAS_REQUISICIONES_VER,
  },
];

/** Vale de entrada: la factura del proveedor, capturada y sin duplicar. */
export const VALE_ENTRADA_LABEL = 'Vale de entrada';
export const VALE_ENTRADA_TABS: PageTab[] = [
  {
    // `[PQ.112.5]` N2 (DN3): las facturas del SAT que esperan su vale, de toda la red; se emparejan con su OC al abrirlas.
    // `[PQ.112.5]` N2.3 (Edgar, 2026-12-19): PRIMERA del apartado, así el menú abre aquí para quien tiene la llave del
    // aviso (DN2), desde la piloto del lunes 21. Quien no la tiene sigue cayendo en Captura: el menú abre en la primera
    // pestaña que la persona ve (`primeraPestanaVisible`).
    label: 'Por registrar',
    route: '/compras/vale-entrada',
    icon: 'pi pi-inbox',
    permission: Permission.COMPRAS_AVISO_ENTREGA,
  },
  {
    // Los avisos ya confirmados (30 días) y si Kepler ya aplicó su factura.
    label: 'Confirmadas',
    route: '/compras/vale-entrada/confirmadas',
    icon: 'pi pi-check-circle',
    permission: Permission.COMPRAS_AVISO_ENTREGA,
  },
  {
    // `[RE.48]` Todo lo que se hace ahí exige GESTIONAR (subir, leer, enlazar, enviar); quien sólo observa no la ve
    // y aterriza en Capturas duplicadas. `exact` (default de `PageTabs`): es prefijo de las rutas de Orden de entrada.
    label: 'Captura de facturas',
    route: '/compras/entradas',
    icon: 'pi pi-file-pdf',
    permission: Permission.COMPRAS_ENTRADAS_GESTIONAR,
  },
  {
    // ¿Qué dinero se cuenta doble por falta de dictamen? Es la misma factura capturada dos veces.
    label: 'Capturas duplicadas',
    route: '/compras/entradas/control/gemelas',
    icon: 'pi pi-clone',
    permission: Permission.COMPRAS_ENTRADAS_VER,
  },
];

/** Orden de entrada: lo que llegó, se consulta y se reclama (se recibe en Almacén). */
export const ORDEN_ENTRADA_LABEL = 'Orden de entrada';
export const ORDEN_ENTRADA_TABS: PageTab[] = [
  {
    // `[RE.20.0]` ¿Quién no está subiendo, y hay alguien que pueda?
    label: 'Cobertura por sucursal',
    route: '/compras/entradas/control',
    icon: 'pi pi-sitemap',
    permission: Permission.COMPRAS_ENTRADAS_VER,
  },
  {
    // Todas las entradas, para buscar una en particular.
    label: 'Listado',
    route: '/compras/entradas/control/ordenes',
    icon: 'pi pi-inbox',
    permission: Permission.COMPRAS_ENTRADAS_VER,
  },
  {
    // `[RE.35.3]` Dónde y quién captura entradas sin orden de compra: el correctivo en el origen.
    label: 'Sin orden de compra',
    route: '/compras/entradas/control/sin-oc',
    icon: 'pi pi-exclamation-circle',
    permission: Permission.COMPRAS_ENTRADAS_VER,
  },
  {
    // `[NAV.6]` WMS-REC.8: el faltante que el andén detecta al recibir. Conserva la llave de Hallazgos.
    label: 'Reclamos',
    route: '/compras/reclamos',
    icon: 'pi pi-inbox',
    permission: Permission.COMPRAS_HALLAZGOS_VER,
  },
  {
    // `[RE.20.0]` Mover la fecha de arranque cambia la cobertura de toda la red: mismo permiso que dictaminar.
    label: 'Parámetros',
    route: '/compras/entradas/control/ajustes',
    icon: 'pi pi-sliders-h',
    permission: Permission.COMPRAS_ENTRADAS_VALIDAR,
  },
];

/**
 * Aplicación: un renglón propio del menú, sin pestañas (`[RE.47]`: cuando sólo se llegaba por Control, la
 * validación se detuvo). La ruta vive aquí para que el menú y las pruebas no la escriban dos veces.
 */
export const APLICACION_LABEL = 'Aplicación';
export const APLICACION_ROUTE = '/compras/revision-facturas';
