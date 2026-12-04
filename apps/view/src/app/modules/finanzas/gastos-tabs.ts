import { PageTab } from '../../shared/components/page-tabs/page-tabs.component';
import { Permission } from '../../core/constants/permissions';

/**
 * `[GX.80]` — **Las cuatro pantallas de Gastos, en pestañas.**
 *
 * Pedido del usuario (2026-10-09): en el menú lateral eran cuatro renglones; ahora son UNA
 * entrada, «Gastos», y adentro se cambia de pantalla con pestañas horizontales. Es el patrón de
 * Almacén (`almacen-area-shell` + `app-page-tabs`).
 *
 * Esta lista la leen tres lugares y por eso vive una sola vez:
 *  · la barra de pestañas (`GastosAreaShellComponent`);
 *  · la entrada del menú (`layout.component.ts`): lleva a la PRIMERA pestaña que la persona ve
 *    y se marca activa en las cuatro;
 *  · el registro de pestañas de Finanzas (`FINANZAS_TABS`).
 *
 * Cada pestaña conserva el permiso de su ruta: la barra sólo muestra lo que la persona puede
 * abrir, y con una sola pestaña visible la barra no se pinta.
 */
export const GASTOS_TABS: readonly PageTab[] = [
  {
    // `[GX.17]` Dar luz verde: sólo quien puede firmar.
    label: 'Aprobación de gastos',
    route: '/finanzas/aprobacion-gastos',
    icon: 'pi pi-verified',
    permission: Permission.FINANCE_EXPENSES_COMPROBAR,
  },
  {
    // `[GX.33]` Lo que levantó uno mismo, con su estado. Para quien sólo captura.
    label: 'Mis gastos',
    route: '/finanzas/mis-gastos',
    icon: 'pi pi-wallet',
    anyOf: [Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR],
  },
  {
    // `[GZ.5c]` El ciclo completo de TODA la empresa, por bandeja. ⛔ Existía desde `[GX.10]`
    // y **no tenía pestaña**: la única forma de entrar era escribiendo la URL a mano (lo
    // reportó Edgar el 2026-12-03). Una pantalla a la que sólo se llega de memoria es, para
    // casi todos, una pantalla que no existe.
    // Va DESPUÉS de «Mis gastos» a propósito: así no cambia a dónde entra nadie —quien sólo
    // tiene `_VER` sigue aterrizando en lo suyo—, y queda el par natural «lo mío / lo de todos».
    label: 'Todos los gastos',
    route: '/finanzas/gastos-tablero',
    icon: 'pi pi-table',
    permission: Permission.FINANCE_EXPENSES_VER,
  },
  {
    // `[PGP.122.10]` Pedir (o registrar con folio de Kepler) un gasto. Antes no tenía pestaña: sólo se llegaba por un
    // botón de Mis gastos que decía «Capturar gasto» (4 clics para quien aprueba, medido en prod el 2026-11-20).
    // Va DESPUÉS de Mis gastos para no cambiar a dónde entra cada quien. La ruta sigue abierta a todos (GX.17);
    // la PESTAÑA, sólo para quien tiene algún permiso de gastos (si no, «Gastos» le aparecería a todo el mundo).
    label: 'Pedir un gasto',
    route: '/finanzas/gastos',
    icon: 'pi pi-plus-circle',
    anyOf: [Permission.FINANCE_EXPENSES_CAPTURAR, Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_COMPROBAR],
  },
  {
    // `[GX.59]` El trámite de TODAS las personas, agrupado por persona, con el veredicto del
    // protocolo. Es la pantalla que el usuario pidió «en lugar de historial».
    label: 'Expediente',
    route: '/finanzas/expediente',
    icon: 'pi pi-folder-open',
    permission: Permission.FINANCE_EXPENSES_COMPROBAR,
  },
  {
    // `[GX.33]` De todas las fechas y de toda la empresa: es para quien REVISA.
    // ⚠️ `[GX.59]` NO se retiró: 14 personas con `_VER` y sin `_COMPROBAR` se quedarían sin
    // ninguna vista de empresa. `[GX.71]` + HISTORIAL_TODOS (por persona), el mismo trío que la ruta.
    label: 'Historial',
    route: '/finanzas/gastos-historial',
    icon: 'pi pi-history',
    anyOf: [Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_COMPROBAR, Permission.FINANCE_EXPENSES_HISTORIAL_TODOS],
  },
  {
    // `[EMB.29]` El corte de comisiones y viáticos de logística: sólo viajes cerrados y cargas
    // en Kepler. Lo arma Logística y lo aprueba quien firma. ⛔ No para quien sólo captura.
    label: 'Comisiones de logística',
    route: '/finanzas/comisiones-logistica',
    icon: 'pi pi-truck',
    anyOf: [Permission.FINANCE_EXPENSES_COMPROBAR, Permission.LOGISTICS_SHIPMENTS_GESTIONAR],
  },
  {
    // `[PGP.253]` Lo que Kepler ya aplicó como gasto y nadie pagó: el tramo que no tenía pantalla
    // (medido el 2026-12-04: 380 gastos vivos sin pago, 170 con más de 30 días). Va al final del
    // grupo para no cambiar a dónde entra nadie. Su permiso es el de ver los gastos de todos:
    // la cola es de TODA la empresa, no de quien captura.
    label: 'Por pagar',
    route: '/finanzas/gastos-por-pagar',
    icon: 'pi pi-hourglass',
    permission: Permission.FINANCE_EXPENSES_VER_ALL,
  },
  // `[LE.6.19]` La «Hoja de zona» ya no es una pestaña (PM, 2026-11-06: «hay que moverlo a caja»): se paga
  // en un acto en Caja General › Reposición, sin cerrarla ni aprobarla aparte. La ruta vieja lleva ahí.
];
