import { PageTab } from '../../shared/components/page-tabs/page-tabs.component';
import { Permission } from '../../core/constants/permissions';
import { GASTOS_TABS } from './gastos-tabs';
import { PAGOS_TABS } from './pagos-tabs';
import { CAJA_TABS } from './caja-tabs';

/**
 * Tabs del proyecto Finanzas. Aquí crece lo contable (documentos, hallazgos,
 * cuentas por pagar) — NO en los tabs de reportes de venta. Lo fiscal/cumplimiento
 * SAT vive en el proyecto Contabilidad (`contabilidad-tabs.ts`).
 */
export const FINANZAS_TABS: PageTab[] = [
  {
    label: 'Egresos contables',
    route: '/finanzas/egresos',
    icon: 'pi pi-wallet',
    permission: Permission.FINANCE_EXPENSES_VER,
  },
  {
    label: 'Ingresos contables',
    route: '/finanzas/ingresos',
    icon: 'pi pi-arrow-down-left',
    permission: Permission.FINANCE_INCOME_VER,
  },
  {
    // [CSU.2] Corte de caja POS → cobro → arqueo del turno, por sucursal. Sólo lectura.
    label: 'Cortes / Sucursales',
    route: '/finanzas/cortes-sucursales',
    icon: 'pi pi-shop',
    permission: Permission.FINANCE_CORTES_VER,
  },
  {
    label: 'Bancos',
    route: '/finanzas/bancos',
    icon: 'pi pi-building-columns',
    permission: Permission.FINANCE_BANK_VER,
  },
  {
    label: 'Caja General',
    route: '/finanzas/caja',
    icon: 'pi pi-calculator',
    permission: Permission.FINANCE_BANK_VER,
  },
  // `[CG.121]` Las TRES pantallas del efectivo viven en `caja-tabs.ts`: la MISMA lista que pinta
  // la barra de pestañas de las tres y a la que lleva la entrada «Caja» del menú.
  //
  // ⚠️ Acá había dos entradas a mano —«Caja (captura)» y «Caja Fuerte»— y el **Expediente no
  // estaba**: tenía ruta y permiso, pero ni pestaña ni renglón en el sidebar, así que se llegaba
  // sólo escribiendo la URL. Es la falla de `[GX.17]` y `[LC.6.2]` otra vez, y el candado de
  // `[IG.2]` no la vio porque sólo recorre lo que ESTA lista declara: una pantalla ausente de
  // acá es invisible para él. Al entrar en la lista, queda cubierta.
  ...CAJA_TABS,
  {
    label: 'Cancelados',
    route: '/finanzas/cancelados',
    icon: 'pi pi-ban',
    permission: Permission.FINANCE_BANK_VER,
  },
  {
    /**
     * UNA entrada para las dos mitades del mismo oficio: **Cartera** es lo que te deben
     * (saldo por cliente, aging, y las aplicaciones de cada factura — cobros, notas de
     * crédito, devoluciones) y **Cobranza** es lo que te pagaron (la ficha de depósito
     * adjunta a cada cobro de Kepler). Eran dos tabs sueltos entre los doce de Finanzas.
     * Adentro se cambia de vista con el selector (`app-cartera-segments`).
     *
     * `anyOf` por el mismo motivo que «Gastos» de más abajo: las dos vistas exigen
     * permisos DISTINTOS (`FINANCE_RECEIVABLES_VER` / `FINANCE_COLLECTIONS_VER`) y con
     * un permiso único uno de los dos públicos perdería el tab.
     *
     * ⚠️ Y por eso la ruta la protege `carteraEntryGuard`, no un `permissionGuard`: el
     * tab apunta a UNA url, así que a quien sólo tiene cobranza hay que LLEVARLO a su
     * mitad, no rebotarlo. Un tab visible que al abrirse manda a /sin-acceso es peor
     * que no tener tab.
     */
    label: 'Crédito',
    route: '/finanzas/cartera',
    icon: 'pi pi-address-book',
    anyOf: [Permission.FINANCE_RECEIVABLES_VER, Permission.FINANCE_COLLECTIONS_VER],
    alsoActiveOn: ['/finanzas/cobranza'],
  },
  {
    label: 'Pagos a proveedor',
    route: '/finanzas/pagos-comprobantes',
    icon: 'pi pi-send',
    permission: Permission.FINANCE_PAYMENTS_VER,
  },
  // `[TP.20.3]` ⬆️ Esa entrada queda por compatibilidad del registro, pero las CUATRO pantallas
  // del ciclo de pago viven en `pagos-tabs.ts`: la MISMA lista que pinta la barra de cada una y a
  // la que lleva la entrada «Pagos» del menú. Antes acá había dos sueltas (Pagos a proveedor y
  // Calendario) y las otras dos —Pronto pago y Programa— no estaban en ningún registro.
  ...PAGOS_TABS.filter((t) => t.route !== '/finanzas/pagos-comprobantes'),
  // Presupuesto se movió a su MÓDULO propio (`/presupuesto`, Fase PU) — ya no es tab de Finanzas.
  {
    label: 'Hallazgos',
    route: '/finanzas/hallazgos',
    icon: 'pi pi-flag',
    permission: Permission.FINANCE_AI_CHAT,
  },
  {
    label: 'Tareas de conciliación',
    route: '/finanzas/tareas',
    icon: 'pi pi-check-square',
    permission: Permission.FINANCE_BANK_VER,
  },
  /**
   * `[GX.42]` **Acá vivía «Levantamiento de gasto» (`/finanzas/gastos`), y se retiró por
   * pedido del usuario:** el gasto ya no se busca, **llega**. Kepler lo asigna escribiendo un
   * username nuestro en la caja «Solicita» y aparece solo en «Mis gastos», con su botón para
   * subirle la evidencia.
   *
   * ⛔ **La ruta NO se borró**, y eso es a propósito: es a donde lleva ese botón, con el folio
   * y la sucursal en la URL. Lo que se quita es la puerta de entrada por folio tecleado.
   *
   * ⚠️ **Lo que se pierde, dicho:** un gasto que Kepler NO le asignó a nadie deja de poder
   * capturarse desde la pantalla. Medido el 2026-09-28 en prod: de **9,968** solicitudes con
   * «Solicita» lleno, **0** traen un usuario nuestro — la práctica es nueva. Hasta que en
   * Kepler empiecen a escribirlo, en producción esta puerta cerrada deja a la gente sin por
   * dónde entrar. En local el sembrador lo resuelve.
   */
  // `[GX.80]` Las cuatro pantallas de Gastos viven en `gastos-tabs.ts`: es la MISMA lista que
  // pinta la barra de pestañas del área y a la que lleva la entrada «Gastos» del menú.
  ...GASTOS_TABS,
  // `[GX.18]` → `[GZ.5c]` El tablero volvió, pero COMO PESTAÑA DEL ÁREA GASTOS, no como
  // renglón suelto del menú: lo que el usuario quitó en GX.18 fueron los renglones sueltos,
  // y GX.80 los reemplazó por una sola entrada «Gastos» con su barra. Edgar, 2026-12-03:
  // «agrégalo a la barra de gastos, la única forma de acceder es agregando manual la liga».
  {
    label: 'Pregúntale a Maat',
    route: '/finanzas/maat',
    icon: 'pi pi-sparkles',
    permission: Permission.FINANCE_AI_CHAT,
  },
];
