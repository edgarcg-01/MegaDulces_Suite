import { Permission } from '../../../core/constants/permissions';
import { PageTab } from '../../../shared/components/page-tabs/page-tabs.component';

export const PV_RUTA = '/tienda/punto-de-venta';
/**
 * `[PDV.PV]` DM — Las secciones de «Punto de venta»: el mismo periodo y la misma sucursal en todas. «Por cajera» es la
 * sección que vivía al final de «Arqueo de caja › Por cajera», con la llave que ya pedía ahí.
 */
export const PV_TABS: PageTab[] = [
  { label: 'Resumen', route: PV_RUTA, permission: Permission.STORE_POS_PANEL_VER },
  { label: 'Tickets', route: PV_RUTA + '/tickets', permission: Permission.STORE_POS_PANEL_VER },
  { label: 'Turnos y efectivo', route: PV_RUTA + '/turnos', permission: Permission.STORE_POS_PANEL_VER },
  { label: 'Ventas', route: PV_RUTA + '/ventas', permission: Permission.STORE_POS_PANEL_VER },
  { label: 'Por cajera', route: PV_RUTA + '/cajeras', permission: Permission.RECONCILIATION_VER },
];
