import { PageTab } from '../../shared/components/page-tabs/page-tabs.component';
import { Permission } from '../../core/constants/permissions';

/**
 * Sub-módulo Promociones: las promos de la app + las vigentes en el ERP Kepler.
 *
 * ⛔ El permiso de cada pestaña es EL MISMO que el guard de su ruta (`app.routes.ts`, bloque
 * `mkt`). `[MKT.7]` (2026-11-11): «Acuerdos» y «Resultado» sólo pedían
 * `MKT_AGREEMENT_EVIDENCE_SUBIR`, y los roles `marketing` y `jefe_marketing` (4 personas en prod)
 * tienen `MKT_AGREEMENTS_VER` sin esa clave: el guard los dejaba entrar y la pestaña se les
 * escondía — Mercadotecnia no veía las dos pestañas de Mercadotecnia. Lo fija `promos-tabs.spec`.
 */
export const PROMOS_TABS: PageTab[] = [
  // [MKT.11] Lo que Mercadotecnia hace cada semana (antes el Excel «RANKING SEMANA NN»): va primero.
  { label: 'Ranking', route: '/mkt/ranking', icon: 'pi pi-trophy', anyOf: [Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR] },
  // `[MKT.67]` (2026-12-03, pendiente del PM, anexo FASE_G_ANEXO_REPORTES_UNIDADES_CLIENTES): Mercadotecnia
  // pidió que de esta lista quede SÓLO el Ranking; «Acuerdos» pasa al menú lateral (`layout.component.ts`).
  // Con una sola pestaña, `app-page-tabs` ya no pinta la lista. Las pantallas NO se borran: siguen vivas
  // por su URL (y Objetivos por su vínculo dentro del Ranking). Medido en prod el 2026-12-03 (ui_usage,
  // 30 días): jefe_marketing abrió Objetivos 6 días, Incentivos 5, Descuentos de caja 2 y Resultado 2. Para volver a
  // mostrar una: descomentar su renglón.
  // { label: 'Objetivos', route: '/mkt/ranking/promociones', icon: 'pi pi-sliders-h', anyOf: [Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR] },
  // { label: 'Incentivos', route: '/mkt/incentivos', icon: 'pi pi-wallet', anyOf: [Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR] },
  // `[MKT.57]` «Promociones» (el motor de la Suite para portal y pedidos, /mkt/promotions) sale de la barra
  // mientras no tenga promociones: 0 filas en toda su historia (prod, 2026-12-01).
  // { label: 'Promociones del portal', route: '/mkt/promotions', icon: 'pi pi-gift', permission: Permission.COMMERCIAL_PROMOTIONS_VER },
  // { label: 'Descuentos de caja', route: '/mkt/erp-promos', icon: 'pi pi-percentage', permission: Permission.COMMERCIAL_ERP_PROMOS_VER },
  // { label: 'Resultado', route: '/mkt/resultado', icon: 'pi pi-chart-line', anyOf: [Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENT_EVIDENCE_SUBIR] },
];
