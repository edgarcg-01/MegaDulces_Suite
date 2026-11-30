import { PageTab } from '../../shared/components/page-tabs/page-tabs.component';
import { Permission } from '../../core/constants/permissions';

/**
 * `[TP.20.3]` — **Las cuatro pantallas de Pagos, en pestañas** (objetivo O5).
 *
 * En el menú eran cuatro renglones sueltos con nombres que se parecen —*Pagos a proveedor*,
 * *Pronto pago*, *Calendario de pagos*, *Programa de pagos*— y que hacen cosas distintas: dos
 * miran lo ya pagado, una el plazo que vence y una lo que se va a pagar. Juntarlas en una entrada
 * con pestañas dice que son un ciclo, no cuatro reportes.
 *
 * Esta lista la leen dos lugares y por eso vive una sola vez: la barra (`PagosTabsComponent`) y
 * la entrada del menú (`layout.component.ts`), que lleva a la primera pestaña visible y se marca
 * activa en las cuatro.
 *
 * ⛔ **No hay un shell de ruta, a diferencia de «Gastos» (`[GX.80]`), y es una decisión medida:**
 * el área Gastos ya ocupa el único padre con `path: ''` que `/finanzas` puede tener al final —el
 * que «matorra» cualquier URL restante— y meter un segundo padre vacío arriesga que
 * `/finanzas/mis-gastos` deje de resolver. Eso **no se puede comprobar sin levantar la app**, que
 * en este repo está prohibido. La barra se embebe en cada una de las cuatro pantallas: una línea
 * por pantalla contra el riesgo de romper cuatro que están en uso.
 *
 * ⚠️ El orden es el del ciclo del dinero, no alfabético: **se debe → se programa → se paga → se
 * audita**. Pronto pago va primero porque es el único con fecha límite; lo demás espera.
 */
/**
 * `[PGP.7]` **De cuatro pestañas a dos, y el motivo se midió el 2026-10-23.**
 *
 * Pedido de Edgar ese día: *«calendario de pagos, pronto pago, programa de pagos… hacen lo
 * mismo»*. Tenía razón, y el inventario que decía lo contrario (`FASE_TP` §23, del 19-oct)
 * estaba **vencido**: se midió ANTES de que `[TP.20.4]` llevara al Calendario los campos que
 * justificaban tener Pronto pago aparte.
 *
 * | Pestaña | Su dato, medido contra prod el 2026-10-23 |
 * |---|---|
 * | **Programa de pagos** | el Excel importado: **76 días sin cargar** (última: 2026-08-08) |
 * | **Pronto pago**, mitad retrospectiva | 98 hallazgos, **55 días sin producir** (el detector calló el 29-ago) y los 98 sin triar |
 * | **Pronto pago**, mitad prospectiva | ya viaja al Calendario: límite, beneficio, estado y —desde `[PGP.7]`— la tasa |
 *
 * ⭐ O sea: **dos de las cuatro pestañas mostraban dato muerto**, y la tercera ya estaba
 * adentro de la primera.
 *
 * ⛔ **Lo que el §23 sí tenía bien, y por eso no se fusiona a lo bruto:** las dos listas ordenan
 * al revés —el Calendario agrupa por beneficiario porque un pago es UNA transferencia; Pronto
 * pago no puede agrupar porque cada factura tiene su propia fecha límite—. Pero eso justifica
 * **un orden alternativo**, no una pantalla: `[PGP.7]` lo resuelve con el parámetro `orden` en
 * la lista de obligaciones, que es el mismo listado leído por urgencia de descuento.
 *
 * ⚠️ **Las rutas siguen vivas.** Salen del menú, no del router — mismo criterio que `[GX.80]`
 * con «Levantamiento de gasto» y el «Tablero de gastos»: quien las tenga en marcadores las
 * sigue abriendo, y lo que estaba congelado se puede volver a mirar. Lo que cambia es que
 * nadie llega a ellas creyendo que son parte del trabajo diario.
 */
export const PAGOS_TABS: readonly PageTab[] = [
  {
    // Fase TP — el único lugar donde se hace un pago: qué se paga cada día, quién lo preparó y
    // quién lo autorizó. Desde `[PGP.7]` también dice qué factura pierde descuento y cuándo.
    label: 'Calendario de pagos',
    route: '/finanzas/calendario-pagos',
    icon: 'pi pi-calendar',
    permission: Permission.FINANCE_PAYMENTS_VER,
  },
  {
    // `[PGP.20]` TP.7 — vino de Compras el 2026-10-27. Va pegada al Calendario porque es su paso
    // SIGUIENTE, no porque sea de la misma categoría: sin la cuenta del proveedor no se prepara
    // la transferencia, y sin preparar no se libera el día.
    // ⛔ Medido ese día: 0 cuentas cargadas, 0 solicitudes, y los 50 pagos del calendario con
    // `payment_method` NULL — o sea que el paso de preparar nunca se completó ni una vez.
    // ⚠️ Conserva su permiso de Compras a propósito: mudarla no le cambia el acceso a nadie.
    label: 'Cuentas de pago',
    route: '/finanzas/cuentas-pago',
    icon: 'pi pi-credit-card',
    permission: Permission.COMPRAS_OBLIGACIONES_VER,
  },
  {
    // `[PGP.214]` Lo que el banco cobra solo (domiciliaciones, créditos, seguros, comisiones), sustentado por un contrato
    // (anexo CR). Entra por ser un paso del ciclo, no por tema: sin el contrato confirmado, el cargo no entra al Calendario
    // y el programa se puede llevar el dinero que el banco va a cobrar (DCR9). Va pegada a «Cuentas de pago» porque las
    // dos se resuelven ANTES de armar el programa.
    label: 'Contratos de cargo',
    route: '/finanzas/contratos-cargo',
    icon: 'pi pi-file-check',
    permission: Permission.FINANCE_PAYMENTS_VER,
  },
  {
    // `[PGP.229]` Las facturas fuera de norma fiscal (S01, régimen ≠ 612) que esperan la decisión de Administración o
    // Contabilidad. Es un paso del ciclo, no un reporte: sin esa decisión el Calendario no autoriza el pago. Va después
    // de «Cuentas de pago» porque las dos se resuelven antes de autorizar.
    label: 'Fuera de norma',
    route: '/finanzas/facturas-fuera-de-norma',
    icon: 'pi pi-exclamation-triangle',
    permission: Permission.FINANCE_PAYMENTS_VER,
  },
  {
    // `[PGP.97]` — Lo que SALIÓ del banco, contra Kepler y contra el programa (2026-11-07). Entra
    // por ser el paso que cierra el ciclo —pagar es que salga del banco Y quede asentado en
    // Kepler—, no por tema: es la guía de quien elabora el pago en Kepler, y donde O3 lo va a
    // escribir solo. Va antes del expediente porque comprobar viene después de asentar.
    label: 'Salidas del banco',
    route: '/finanzas/salidas-banco',
    icon: 'pi pi-building-columns',
    permission: Permission.FINANCE_PAYMENTS_VER,
  },
  {
    // Fase CC (ext.) — el expediente de evidencia de lo que ya salió. NO se absorbe: es la otra
    // mitad del ciclo (comprobar), y su fusión con el libro sigue bloqueada por falta de llave
    // (el libro no guarda el folio del pago de Kepler — `FASE_TP` §23).
    label: 'Pagos a proveedor',
    route: '/finanzas/pagos-comprobantes',
    icon: 'pi pi-send',
    permission: Permission.FINANCE_PAYMENTS_VER,
  },
  {
    // `[PGP.144]` El embudo de los anticipos que pide Compras (D17, Francisco 2026-11-17): de la solicitud
    // al anticipo aplicado en Kepler. Entra por ser la trazabilidad de un paso del ciclo (el anticipo vive
    // en el Calendario, D14), no por tema: no es deuda (el saldo de Kepler sigue en Deuda › Anticipos). Va
    // al final porque recorre el ciclo entero, y «Cuentas de pago» sigue pegada al Calendario (`[PGP.20]`).
    label: 'Anticipos solicitados',
    route: '/finanzas/anticipos-solicitados',
    icon: 'pi pi-filter',
    permission: Permission.FINANCE_PAYMENTS_VER,
  },
];
