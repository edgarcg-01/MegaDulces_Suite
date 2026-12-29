import { PageTab } from '../../shared/components/page-tabs/page-tabs.component';
import { Permission } from '../../core/constants/permissions';

/**
 * `[NAV.7]` **Cortes y arqueos**: el efectivo de las cajas de sucursal, del corte al conteo.
 *
 * - **Cortes / Sucursales** (`[CSU]`): el corte de caja POS (`U-D-23`) → el cobro que lo salda → el
 *   arqueo del turno.
 * - **Facturas de contado** (`[CSU.32]`): cada factura de contado → su ticket → el corte de su turno → el banco.
 * - **Tickets sin factura** (`[CSU.42]`): lo que ninguna factura cubrió, por día, y su conversión a factura no fiscal.
 * - **Factura global** (`[CSU.GL.1]`): por sucursal y día, qué contado debe entrar en la global y qué tomó Kepler.
 * - **Devoluciones en la global** (`[NCC.R1]`): lo que la global volvió a facturar por piezas devueltas, para la nota de crédito.
 * - **Cuadre de movimientos** (`[SM.9]`): el arqueo ciego contra el corte de caja (ADR-029).
 *
 * Eran dos renglones del sidebar de Finanzas (uno en «Ingresos» y otro en «Egresos y bancos»); los dos
 * miran la misma caja de sucursal. Se pliegan en uno para que el sidebar quepa sin scroll.
 * ⛔ La barra la pintan TODAS sus páginas (lección de `[NAV.2]`). Cada pestaña conserva su permiso.
 */
/** ⛔ `[AUD-A5]` El conjunto no se llama como ninguna de sus pestañas: la migaja toma este nombre. */
export const CORTES_ARQUEOS_LABEL = 'Cortes y arqueos';

export const CORTES_ARQUEOS_TABS: PageTab[] = [
  {
    label: 'Cortes / Sucursales',
    route: '/finanzas/cortes-sucursales',
    icon: 'pi pi-shop',
    permission: Permission.FINANCE_CORTES_VER,
  },
  {
    // [CSU.32] Anexo FB: cada factura de contado → su ticket → su corte → el banco. Mismo permiso que Cortes.
    label: 'Facturas de contado',
    route: '/finanzas/cortes-sucursales/facturas',
    icon: 'pi pi-file',
    permission: Permission.FINANCE_CORTES_VER,
  },
  {
    // [CSU.42] Anexo TF: lo que ninguna factura cubrió, y su conversión a factura no fiscal. Mismo permiso que Cortes.
    label: 'Tickets sin factura',
    route: '/finanzas/cortes-sucursales/tickets-sin-factura',
    icon: 'pi pi-ticket',
    permission: Permission.FINANCE_CORTES_VER,
    // [CSU.35b] Tope de 500 ms (Edgar): sin adelantarlo, la primera entrada a 31 días daba 554 a 649 ms; adelantado, 432 a 457.
    preload: () => import('./pages/finanzas-tickets-sin-factura.component'),
  },
  {
    // [CSU.GL.1] Anexo TF §8i: la global diaria de contado, en sólo lectura. Mismo permiso que Cortes.
    label: 'Factura global',
    route: '/finanzas/cortes-sucursales/factura-global',
    icon: 'pi pi-receipt',
    permission: Permission.FINANCE_CORTES_VER,
  },
  {
    // [NCC.R1] Lo que la global volvió a facturar por piezas devueltas y si ya lo cita una nota de crédito. Mismo permiso que Cortes.
    label: 'Devoluciones en la global',
    route: '/finanzas/cortes-sucursales/devoluciones-en-global',
    icon: 'pi pi-replay',
    permission: Permission.FINANCE_CORTES_VER,
  },
  {
    label: 'Cuadre de movimientos',
    route: '/finanzas/cuadre',
    icon: 'pi pi-sliders-h',
    permission: Permission.RECONCILIATION_VER,
  },
];
