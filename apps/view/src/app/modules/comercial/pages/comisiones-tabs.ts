import { PageTab } from '../../../shared/components/page-tabs/page-tabs.component';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[RD.C3.1]` Las pantallas de Comisiones RD, una por acto (D2, firmada por Edgar el 2026-12-19).
 *
 * Hasta ese día eran cinco vistas de un solo componente, elegidas con un control segmentado. La
 * quincena se opera 24 veces al año y la firma Dirección; quién cobra, bonos y tabulador se
 * configuran rara vez y los configura Comercial: son trabajos distintos, y cada uno es su pantalla.
 *
 * ⚠️ Todas con `COMMERCIAL_COMMISSIONS_VER`, como antes: editar sigue pidiendo `GESTIONAR` dentro de
 * cada pantalla. Cambiar quién ve las reglas sería otra decisión, no parte del corte.
 */
export const COMISIONES_TABS: PageTab[] = [
  { label: 'Catorcena', route: '/comercial/comisiones', icon: 'pi pi-calendar', permission: Permission.COMMERCIAL_COMMISSIONS_VER },
  // [RD.C3.11] El ensayo de las solicitudes de gasto: sólo lee, con la misma llave de ver.
  { label: 'Solicitudes', route: '/comercial/comisiones/solicitudes', icon: 'pi pi-file', permission: Permission.COMMERCIAL_COMMISSIONS_VER },
  { label: 'Bono por objetivo', route: '/comercial/comisiones/objetivo', icon: 'pi pi-flag', permission: Permission.COMMERCIAL_COMMISSIONS_VER },
  { label: 'Quién cobra', route: '/comercial/comisiones/quien-cobra', icon: 'pi pi-users', permission: Permission.COMMERCIAL_COMMISSIONS_VER },
  { label: 'Bonos', route: '/comercial/comisiones/bonos', icon: 'pi pi-gift', permission: Permission.COMMERCIAL_COMMISSIONS_VER },
  { label: 'Tabulador', route: '/comercial/comisiones/tabulador', icon: 'pi pi-sliders-h', permission: Permission.COMMERCIAL_COMMISSIONS_VER },
];
