import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANDINGS_BY_PROJECT, type LandingCandidate } from './permission.guard';
import { SUITE_SPACES, entryPermissions, findProject } from '../constants/suite-map';
import { Permission } from '../constants/permissions';

/**
 * `[SN.4]` — La puerta que la landing abre NO rebota en el índice del proyecto.
 *
 * Dos compuertas, porque fallan por motivos distintos:
 *
 *  1. COBERTURA — toda clave con la que `/projects` abre un proyecto tiene un candidato en su
 *     `*HomeGuard`. Sin esto, la expansión de visibilidad de ADR-061 reproduce `[AUTHZ.6]`:
 *     medido en prod, 32 cajeros con sólo FINANCE_EXPENSES_CAPTURAR habrían aterrizado en
 *     `/sin-acceso` porque `/finanzas` mandaba fijo a `egresos`.
 *
 *  2. NO REBOTE — la ruta a la que manda cada candidato acepta ESA clave. Se lee `app.routes.ts`
 *     como texto (importarlo arrastra ~300 módulos a jsdom) y se saca, por proyecto, el guard de
 *     cada ruta hija. Un candidato cuya ruta exige OTRA clave es un rebote con dos saltos, y el
 *     árbol y los guards discrepan en varios módulos. Esas discrepancias se DECLARAN en `DEUDA`
 *     con motivo: una nueva pone esto en rojo, y arreglar una obliga a borrarla de la lista (si
 *     no, el spec la acusa como "deuda que ya no existe").
 */

const ROUTES = readFileSync(join(__dirname, '../../app.routes.ts'), 'utf8');

/** Deuda árbol-vs-guard conocida: la clave abre el módulo en el árbol, pero su ruta exige otra. */
const DEUDA: ReadonlyArray<{ perm: Permission; url: string; motivo: string }> = [
  // `[LE.6.9]` La clave del cambio Captura → Ventanilla no es de entrada: sola no abre la caja (D34).
  { perm: Permission.FINANCE_CAJA_VENTANILLA, url: '/finanzas/caja-general', motivo: 'llave de cambio, no de entrada: la ruta exige VER, GESTIONAR o AUTORIZAR' },
  // `[PQ.110]` Cancelar una OC en Kepler es una ACCIÓN sobre la lista: sin verla no hay qué cancelar.
  // Medido en prod el 2026-11-13: los 6 roles con la llave también tienen COMPRAS_PEDIDO_VER.
  { perm: Permission.COMPRAS_OC_CANCELAR, url: '/compras/oc-abiertas', motivo: 'llave de acción, no de entrada: la ruta exige COMPRAS_PEDIDO_VER (los 6 roles con la llave la tienen)' },
  // `[PQ.160]` Editar las cantidades de una OC de Kepler es una ACCIÓN del detalle de la OC: sin ver la lista
  // no hay qué editar. Medido en prod el 2026-12-11: los 6 roles con la llave (encargado_tienda,
  // compras_operaciones, auxiliar_compras, superadmin, gerente_compras, compras) tienen COMPRAS_PEDIDO_VER.
  { perm: Permission.COMPRAS_OC_EDITAR, url: '/compras/oc-abiertas', motivo: 'llave de acción, no de entrada: la ruta exige COMPRAS_PEDIDO_VER (los 6 roles con la llave la tienen)' },
  // `[PQ.151]` Emparejar la factura con la OC se abre desde el detalle de la OC (la sucursal no sale de la factura,
  // anexo P §4b): sin ver la lista no hay de dónde abrirlo. Medido en prod el 2026-12-02: 0 de 60 roles tienen la llave
  // (sin repartir, Edgar) y 29 tienen COMPRAS_PEDIDO_VER; a quien se le reparta tiene que tener las dos.
  { perm: Permission.COMPRAS_AVISO_ENTREGA, url: '/compras/oc-abiertas', motivo: 'llave de acción, no de entrada: la ruta exige COMPRAS_PEDIDO_VER (sin repartir: 0 roles el 2026-12-02)' },
  // `[KR.7]` Cancelar una requisición en Kepler es una ACCIÓN de su ficha. Medido en prod el 2026-11-14:
  // los 6 roles que la reciben tienen COMPRAS_REQUISICIONES_VER.
  { perm: Permission.COMPRAS_REQUISICION_CANCELAR, url: '/compras/requisiciones', motivo: 'llave de acción, no de entrada: la ruta exige COMPRAS_REQUISICIONES_VER (los 6 roles con la llave la tienen)' },
  // `[PQ.157]` Decidir el costo de un renglón es una ACCIÓN dentro del panel de Revisión de facturas: sin ver la entrada no
  // hay qué decidir. Medido en prod el 2026-11-26: los 4 roles que la reciben (gerente_compras, compras,
  // compras_operaciones, auxiliar_compras) tienen COMPRAS_ENTRADAS_VER, así que NINGUNO rebota.
  { perm: Permission.COMPRAS_COSTO_DECIDIR, url: '/compras/revision-facturas', motivo: 'llave de acción, no de entrada: la ruta exige COMPRAS_ENTRADAS_VER (los 4 roles con la llave la tienen)' },
  // `[PGP.213]` Confirmar, corregir o terminar el contrato de un cargo del banco es una ACCIÓN de Tesorería sobre lo que ya
  // ve en Pagos. Medido en prod el 2026-11-26: los 3 roles que la reciben (tesoreria, finanzas_operativo, finanzas) tienen
  // FINANCE_PAYMENTS_VER, así que NINGUNO rebota.
  { perm: Permission.FINANCE_CHARGE_CONTRACTS_GESTIONAR, url: '/finanzas/calendario-pagos', motivo: 'llave de acción, no de entrada: la ruta exige FINANCE_PAYMENTS_VER (los 3 roles con la llave la tienen)' },
  // `[PGP.257]` Liberar a mano una factura «por confirmar» es una ACCIÓN sobre la lista que la persona ya ve en el Calendario.
  // Medido en prod el 2026-12-08: los 3 roles que la reciben (tesoreria, finanzas_operativo, finanzas) tienen
  // FINANCE_PAYMENTS_VER, así que NINGUNO rebota.
  { perm: Permission.FINANCE_CORTE_LIBERAR, url: '/finanzas/calendario-pagos', motivo: 'llave de acción, no de entrada: la ruta exige FINANCE_PAYMENTS_VER (los 3 roles con la llave la tienen)' },
  // `[CSU.41]` Convertir los tickets sin factura (encolar la U-D-12 que la Suite escribe en Kepler) es una ACCIÓN sobre los
  // días que la persona ya ve en Cortes: sin verlos no hay qué confirmar, y la API de la pestaña (días, simular, pólizas)
  // exige FINANCE_CORTES_VER. Medido en prod el 2026-12-02: 0 de 45 roles activos tienen la llave (D7, sin repartir) y 13
  // tienen VER; quien la reparta la da junto con VER, así que NINGUNO rebota.
  // `[CB-TR.5]` y `[CB.112]` Confirmar un traspaso o el reparto de una compra con tarjeta es una ACCIÓN sobre lo que la
  // persona ya ve en Bancos: sin verlo no hay qué confirmar. Medido en prod el 2026-12-07: los 4 roles con cada llave
  // (tesoreria, finanzas, finanzas_operativo, superadmin) tienen FINANCE_BANK_VER y no hay excepciones por usuario, así
  // que NINGUNO rebota. La de traspasos estaba sin declarar desde CB-TR.5: esta prueba no corría porque `view` no salía
  // afectada, y la destapó el commit de CB.112 al tocar contracts.
  { perm: Permission.FINANCE_BANK_TRASPASO_CONFIRMAR, url: '/finanzas/bancos', motivo: 'llave de acción, no de entrada: la ruta exige FINANCE_BANK_VER (los 4 roles con la llave la tienen)' },
  { perm: Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR, url: '/finanzas/bancos', motivo: 'llave de acción, no de entrada: la ruta exige FINANCE_BANK_VER (los 4 roles con la llave la tienen)' },
  // `[CAU.1.3]` Registrar en Kepler el cobro de un cliente es una ACCIÓN sobre un depósito que la persona ya ve en Bancos ›
  // Cobros de clientes. Medido en prod el 2026-12-14 por las tres vías: 13 personas tienen la llave (credito_cobranza y
  // superadmin) y las 13 tienen FINANCE_BANK_VER, así que NINGUNA rebota.
  { perm: Permission.FINANCE_BANK_COBRO_CLIENTE_REGISTRAR, url: '/finanzas/bancos', motivo: 'llave de acción, no de entrada: la ruta exige FINANCE_BANK_VER (las 13 personas con la llave la tienen)' },
  // `[CAU.1.6]` Atender los cobros sin timbre: la campana lleva a Bancos › Cobros de clientes. Se reparte a
  // credito_cobranza, tesoreria y superadmin, los tres con FINANCE_BANK_VER: nadie rebota (se mide al aplicar la migración).
  { perm: Permission.FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE, url: '/finanzas/bancos', motivo: 'llave de acción, no de entrada: la ruta exige FINANCE_BANK_VER' },
  // `[PGP.259]` Marcar «REP reclamado» es una ACCIÓN sobre la lista de Conciliación. Medido en prod el 2026-12-14: la llave
  // se reparte sólo al puesto contabilidad, que ya tiene FISCAL_CONCILIACION_VER, así que NADIE rebota.
  { perm: Permission.FISCAL_REP_RECLAMAR, url: '/contabilidad/conciliacion', motivo: 'llave de acción, no de entrada: la ruta exige FISCAL_CONCILIACION_VER (el puesto contabilidad la tiene)' },
  { perm: Permission.FINANCE_CORTES_CONVERTIR, url: '/finanzas/cortes-sucursales', motivo: 'llave de acción, no de entrada: la ruta exige FINANCE_CORTES_VER (hoy ningún rol tiene la llave: D7)' },
  // `[CSU.GL.4]` Timbrar la factura global es una ACCIÓN sobre un día que la persona ya ve en Cortes › Factura global. Se
  // reparte a contabilidad (D4) y a dos cuentas por su nombre. Medido en prod el 2026-12-15: las 6 personas con ese puesto y
  // las dos cuentas ya tienen FINANCE_CORTES_VER, así que NADIE rebota. La migración lo vuelve a contar y se detiene si no hay ninguna.
  { perm: Permission.FINANCE_CORTES_TIMBRAR_GLOBAL, url: '/finanzas/cortes-sucursales', motivo: 'llave de acción, no de entrada: la ruta exige FINANCE_CORTES_VER' },
  // `[ALC]` Escribir la ficha del cliente en Kepler es una ACCIÓN sobre una solicitud ya lista:
  // sin ver el alta no hay nada que escribir. Medido en prod el 2026-11-15: los 42 roles que
  // tienen la llave tienen además una de las tres de entrada, así que NINGUNO rebota.
  { perm: Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER, url: '/comercial/alta-clientes', motivo: 'llave de acción, no de entrada: la ruta exige ALTA_CLIENTES, _CREDITO o _VER (los 42 roles con la llave tienen una)' },
  // `[MCP.40.2.2]` «Cobrar en Kepler» escribe el ticket de un pedido que la persona ya revisó en Revisión de
  // pedidos: sin ver el pedido no hay qué cobrar. Nace SIN REPARTIR (0 roles, 0 personas: la escritura en Kepler
  // la enciende Edgar); quien la reciba la recibe junto con PREVENTA_GUIAS_GESTIONAR, así que NINGUNO rebota.
  { perm: Permission.PREVENTA_COBRAR_EN_KEPLER, url: '/almacen/pedidos/revision', motivo: 'llave de acción, no de entrada: la ruta exige PREVENTA_GUIAS_GESTIONAR (nace sin repartir: se da por persona junto con la de las guías)' },
  // comercial
  { perm: Permission.COMMERCIAL_INTELLIGENCE_VER, url: '/comercial/command-center', motivo: 'el módulo intelligence apunta a command-center, que exige ANALYTICS_VER; no hay ruta gateada por INTELLIGENCE_VER' },
  { perm: Permission.COMMERCIAL_CARGA_VER, url: '/comercial/orders', motivo: 'el módulo carga apunta a orders (ORDERS_VER)' },
  { perm: Permission.COMMERCIAL_CARGA_GESTIONAR, url: '/comercial/orders', motivo: 'ídem carga' },
  { perm: Permission.COMMERCIAL_SELLOUT_TARGETS_GESTIONAR, url: '/comercial/analisis', motivo: 'la ruta exige SELLOUT_ANALYSIS_VER' },
  { perm: Permission.COMMERCIAL_ORDERS_CREAR, url: '/comercial/orders', motivo: 'manage sin view: la ruta exige ORDERS_VER' },
  { perm: Permission.COMMERCIAL_ORDERS_CONFIRMAR, url: '/comercial/orders', motivo: 'ídem' },
  { perm: Permission.COMMERCIAL_ORDERS_CANCELAR, url: '/comercial/orders', motivo: 'ídem' },
  { perm: Permission.COMMERCIAL_ORDERS_FULFILL, url: '/comercial/orders', motivo: 'ídem' },
  { perm: Permission.COMMERCIAL_PAYMENTS_REGISTRAR, url: '/comercial/orders', motivo: 'ídem' },
  { perm: Permission.COMMERCIAL_PAYMENTS_VERIFICAR, url: '/comercial/orders', motivo: 'ídem' },
  { perm: Permission.COMMERCIAL_PAYMENTS_REVERSAR, url: '/comercial/orders', motivo: 'ídem' },
  { perm: Permission.COMMERCIAL_RIDER_LIQUIDATION_GESTIONAR, url: '/comercial/orders', motivo: 'ídem' },
  { perm: Permission.COMMERCIAL_COMMISSIONS_GESTIONAR, url: '/comercial/comisiones', motivo: 'manage sin view: la ruta exige COMMISSIONS_VER' },
  // `[RD.101]` (D6) Aprobar y pagar son llaves de acto, no de entrada: quien las recibe
  // (dirección, finanzas) ya tiene COMMISSIONS_VER en prod.
  { perm: Permission.COMMERCIAL_COMMISSIONS_APROBAR, url: '/comercial/comisiones', motivo: 'manage sin view: llave de acto' },
  { perm: Permission.COMMERCIAL_COMMISSIONS_PAGAR, url: '/comercial/comisiones', motivo: 'manage sin view: llave de acto' },
  // `[RD.C3.17]` Comparar, decidir a dónde va la solicitud y dar visto bueno son actos sobre la catorcena:
  // sin verla no hay sobre qué actuar. Autorizado por Edgar el 2026-12-23.
  { perm: Permission.COMMERCIAL_COMMISSIONS_CONCILIAR, url: '/comercial/comisiones', motivo: 'llave de acto: la ruta exige COMMISSIONS_VER' },
  { perm: Permission.COMMERCIAL_COMMISSIONS_IMPUTAR, url: '/comercial/comisiones', motivo: 'llave de acto: la ruta exige COMMISSIONS_VER' },
  { perm: Permission.COMMERCIAL_COMMISSIONS_REVISAR, url: '/comercial/comisiones', motivo: 'llave de acto: la ruta exige COMMISSIONS_VER' },
  { perm: Permission.COMMERCIAL_CUSTOMERS_GESTIONAR, url: '/comercial/customers', motivo: 'manage sin view' },
  { perm: Permission.COMMERCIAL_CARTERA_GESTIONAR, url: '/comercial/cartera', motivo: 'manage sin view' },
  // `[MCP.3.11]` Llave extra de Cartera (cambiar la sucursal de surtido de una ruta): sola no abre la
  // pantalla, que exige CARTERA_VER. En prod la recibe supervisor_ventas, que ya tiene CARTERA_VER.
  { perm: Permission.COMMERCIAL_ROUTE_WAREHOUSE_GESTIONAR, url: '/comercial/cartera', motivo: 'manage sin view: llave extra de Cartera' },
  { perm: Permission.COMMERCIAL_PRICING_GESTIONAR, url: '/comercial/pricing', motivo: 'manage sin view' },
  { perm: Permission.COMMERCIAL_THOT_GESTIONAR, url: '/comercial/thot-chat', motivo: 'manage sin view (la ruta /thot-curation sí lo acepta)' },
  { perm: Permission.ROUTE_TICKET_CAPTURE, url: '/comercial/route-tickets', motivo: 'manage sin view: la ruta exige ROUTE_CONTROL_VER' },
  // mkt
  { perm: Permission.COMMERCIAL_PROMOTIONS_GESTIONAR, url: '/mkt/promotions', motivo: 'manage sin view (la ruta /comercial/empuje sí lo acepta, pero el árbol apunta a /mkt/promotions)' },
  // almacen
  { perm: Permission.EXISTENCIA_GESTIONAR, url: '/almacen/inventory/existencia', motivo: 'manage sin view' },
  { perm: Permission.COMMERCIAL_INVENTORY_AJUSTAR, url: '/almacen/inventory', motivo: 'manage sin view: la ruta exige INVENTORY_VER' },
  { perm: Permission.COMMERCIAL_WAREHOUSES_GESTIONAR, url: '/almacen/warehouses', motivo: 'manage sin view' },
  { perm: Permission.COMMERCIAL_INVENTORY_RECONCILIAR, url: '/almacen/inventory/sessions', motivo: 'manage sin view' },
  // `[IC.23]` `COMMERCIAL_INVENTORY_ASIGNAR` SALE de la deuda: la ruta ya lo acepta
  // (`anyPermissionGuard(SUPERVISAR, ASIGNAR)`). Dejó de ser «manage sin view» el día que el
  // encargado de sucursal pasó a armar el equipo del conteo diario — su facultad SÍ tiene
  // pantalla propia. Si alguien volviera la ruta a `permissionGuard(SUPERVISAR)`, el bloque
  // NO REBOTE de este mismo archivo se pone en rojo, que es para lo que está.
  // `[AZ.3]` Las cuatro entraron al arbol para poder OTORGARSE (antes eran invisibles en
  // /admin/roles y el candado [AUTHZ.5] las listaba en rojo). Caen en la misma deuda que sus
  // vecinas de arriba: son facultades que se dan ADEMAS del permiso de ver, nunca solas, asi que
  // el caso "su unica llave del proyecto es esta" es teorico. Se declara en vez de ensanchar la
  // puerta: ensancharla daria acceso a la pantalla a quien hoy no lo tiene, y eso no se hace sin
  // medir a quien se lo daria.
  { perm: Permission.COMMERCIAL_INVENTORY_CANCELAR_CONTEO, url: '/almacen/inventory/sessions', motivo: 'manage sin view: cancelar un conteo se hace desde la pantalla que exige SUPERVISAR' },
  { perm: Permission.AUTOABASTO_AUTORIZAR, url: '/almacen/autoabasto', motivo: 'facultad de firma: la ruta exige VER o SOLICITAR' },
  { perm: Permission.AUTOABASTO_EXCEDER_TOPE, url: '/almacen/autoabasto', motivo: 'facultad de firma: idem' },
  { perm: Permission.AUTOABASTO_POLITICA, url: '/almacen/autoabasto', motivo: 'facultad de firma: idem' },
  { perm: Permission.COMMERCIAL_PREVENTION_GESTIONAR, url: '/almacen/prevencion', motivo: 'manage sin view' },
  { perm: Permission.COMMERCIAL_EXPIRY_CAPTURAR, url: '/almacen/inventory/caducidades', motivo: 'la ruta de almacén exige EXPIRY_VER (la de tienda acepta las dos)' },
  // `[SM.9]` El Cuadre se mudó a Finanzas; la deuda viaja con él (sigue siendo la misma:
  // GESTIONAR sin VER no aterriza en ningún lado).
  { perm: Permission.RECONCILIATION_GESTIONAR, url: '/finanzas/cuadre', motivo: 'manage sin view' },
  { perm: Permission.COMMERCIAL_MOVEMENTS_GESTIONAR, url: '/almacen/movimientos', motivo: 'manage sin view' },
  // compras
  { perm: Permission.EXISTENCIA_GESTIONAR, url: '/compras/existencia', motivo: 'manage sin view' },
  { perm: Permission.COMPRAS_PEDIDO_GESTIONAR, url: '/compras/pedido', motivo: 'manage sin view' },
  { perm: Permission.COMPRAS_RED_GESTIONAR, url: '/compras/red', motivo: 'manage sin view' },
  { perm: Permission.COMPRAS_OBLIGACIONES_GESTIONAR, url: '/compras/obligaciones', motivo: 'manage sin view: la ruta y los GET del backend exigen OBLIGACIONES_VER (abrirla con GESTIONAR daría una página sin datos)' },
  // [RE.30] Fijar el plazo pactado es una facultad de firma, no una puerta: la migración 20260929180100
  // se la da sólo a roles que también reciben OBLIGACIONES_VER (gerente_compras, compras, direccion).
  { perm: Permission.COMPRAS_PLAZOS_AUTORIZAR, url: '/compras/obligaciones', motivo: 'facultad de firma: la ruta exige OBLIGACIONES_VER' },
  { perm: Permission.COMPRAS_REQUISICIONES_GESTIONAR, url: '/compras/requisiciones', motivo: 'manage sin view' },
  // [RQ.12] Autorizar una requisición es una facultad de firma, no una puerta: se otorga por PERSONA
  // (identity.user_permissions) a quien ya ve la pantalla. Medido en prod el 2026-10-08: una sola
  // persona la tiene, y su rol trae REQUISICIONES_VER. Ensanchar la ruta no serviría: el GET del
  // backend que lista las requisiciones también exige VER, así que con AUTORIZAR sola abriría vacía.
  { perm: Permission.COMPRAS_REQUISICIONES_AUTORIZAR, url: '/compras/requisiciones', motivo: 'facultad de firma: la ruta y el GET del backend exigen REQUISICIONES_VER' },
  { perm: Permission.COMPRAS_ORDENES_GESTIONAR, url: '/compras/ordenes', motivo: 'manage sin view' },
  { perm: Permission.COMPRAS_ENTRADAS_VALIDAR, url: '/compras/entradas', motivo: 'la bandeja exige GESTIONAR; VALIDAR solo no abre nada' },
  { perm: Permission.COMPRAS_360_VER, url: '/compras/revision-facturas', motivo: 'la ruta exige ENTRADAS_VER; medido 2026-08-29: todo rol con 360 tiene ENTRADAS_VER' },
  { perm: Permission.COMPRAS_DESCUENTOS_GESTIONAR, url: '/compras/descuentos', motivo: 'manage sin view' },
  { perm: Permission.COMPRAS_HALLAZGOS_GESTIONAR, url: '/compras/hallazgos', motivo: 'manage sin view' },
  { perm: Permission.COMPRAS_PROVEEDORES_GESTIONAR, url: '/compras/proveedores', motivo: 'manage sin view' },
  { perm: Permission.COMPRAS_CATEGORIAS_GESTIONAR, url: '/compras/categorias', motivo: 'manage sin view' },
  // [CAT.1] El catálogo vive acá desde que se mudó de Ventas; la deuda viajó con él.
  { perm: Permission.COMMERCIAL_PRODUCTS_GESTIONAR, url: '/compras/catalogo', motivo: 'manage sin view' },
  // logistica
  { perm: Permission.LOGISTICS_CARTAPORTE_VER, url: '/logistica/shipments', motivo: 'el módulo cartaporte apunta a shipments (SHIPMENTS_VER)' },
  { perm: Permission.LOGISTICS_CARTAPORTE_GESTIONAR, url: '/logistica/shipments', motivo: 'ídem' },
  { perm: Permission.LOGISTICS_SHIPMENTS_GESTIONAR, url: '/logistica/shipments', motivo: 'manage sin view' },
  { perm: Permission.LOGISTICS_GUIDES_GESTIONAR, url: '/logistica/guides', motivo: 'manage sin view' },
  { perm: Permission.LOGISTICS_FLEET_GESTIONAR, url: '/logistica/fleet', motivo: 'manage sin view' },
  { perm: Permission.LOGISTICS_ROUTE_EXPENSES_GESTIONAR, url: '/logistica/gasto-ruta', motivo: 'manage sin view' },
  { perm: Permission.LOGISTICS_EXPENSES_GESTIONAR, url: '/logistica/costs', motivo: 'manage sin view' },
  { perm: Permission.LOGISTICS_PAYROLL_GESTIONAR, url: '/logistica/payroll', motivo: 'manage sin view' },
  // [EMB.43] Se reparten juntas (migración 20261024114154): nadie tiene GESTIONAR sin VER.
  { perm: Permission.LOGISTICS_PAGOS_GESTIONAR, url: '/logistica/pagos', motivo: 'manage sin view' },
  // `[FCU.3.11]` Costo por unidad: GESTIONAR se reparte JUNTO con VER (encargado_bodega, coordinador_embarques).
  { perm: Permission.LOGISTICS_COSTO_UNIDAD_GESTIONAR, url: '/logistica/costo-unidad', motivo: 'manage sin view: la ruta exige COSTO_UNIDAD_VER' },
  // finanzas
  { perm: Permission.FINANCE_BANK_GESTIONAR, url: '/finanzas/bancos', motivo: 'manage sin view' },
  // `[CGA-A.57]` Llave de LECTURA extra de CAOS (a qué movimientos de Caja General se vinculó cada uno):
  // sola no abre la pantalla, que exige FINANCE_CAOS_VER. En prod (2026-10-28) la tienen dirección, finanzas y
  // tesorería, los tres con FINANCE_CAOS_VER, y nadie por persona: hoy nadie rebota.
  { perm: Permission.FINANCE_CAOS_VINCULOS_VER, url: '/finanzas/caos', motivo: 'llave extra sin view: la ruta exige FINANCE_CAOS_VER' },
  { perm: Permission.FINANCE_COLLECTIONS_GESTIONAR, url: '/finanzas/cobranza', motivo: 'manage sin view' },
  { perm: Permission.FINANCE_PAYMENTS_GESTIONAR, url: '/finanzas/pagos-comprobantes', motivo: 'manage sin view' },
  // TP.6 — autorizar el lote es un permiso PROPIO, deliberadamente fuera de todo MODULE_GROUP
  // para que no se otorgue de paquete; la pantalla, en cambio, la abre FINANCE_PAYMENTS_VER.
  // Mismo caso que los 20 «manage sin view» de arriba: quien sólo autoriza no tiene la vista.
  { perm: Permission.FINANCE_PAYMENT_CALENDAR_AUTORIZAR, url: '/finanzas/calendario-pagos', motivo: 'autorizar sin view: la ruta exige FINANCE_PAYMENTS_VER' },
  { perm: Permission.FINANCE_RECON_ASIGNAR, url: '/finanzas/tareas', motivo: 'la ruta exige BANK_VER' },
  // `[PGP.20]` «Cuentas de pago» pasó de Compras a Finanzas el 2026-10-27 (es el paso siguiente
  // del Calendario). ⚠️ Se mudó CONSERVANDO sus dos claves de Compras, a propósito: así la
  // mudanza no le da ni le quita acceso a nadie. Por eso aparece acá — mismo caso «manage sin
  // view» que los de arriba, no una clave nueva. Si algún día se le pone una clave de Finanzas,
  // esta línea se borra y hay que medir ANTES quién gana y quién pierde la pantalla.
  { perm: Permission.COMPRAS_OBLIGACIONES_GESTIONAR, url: '/finanzas/cuentas-pago', motivo: 'manage sin view: la ruta exige COMPRAS_OBLIGACIONES_VER' },
  { perm: Permission.FINANCE_RECON_RECIBIR, url: '/finanzas/tareas', motivo: 'la ruta exige BANK_VER (es un marcador para repartir tareas, no un permiso de pantalla)' },
  // `[GX.17]` Las TRES deudas de `/finanzas/gastos` se saldaron solas: esa ruta dejó de
  // exigir permiso (la sección se partió y ésta es la de capturar, abierta a todos), así
  // que ya no rebota a nadie. Las detectó esta misma prueba, que mira las DOS direcciones:
  // una deuda que ya no aplica es ruido que enseña a ignorar la lista.
  // `FINANCE_EXPENSES_COMPROBAR` además ya tiene su propia ruta: `/finanzas/aprobacion-gastos`.
  // contabilidad
  { perm: Permission.FISCAL_LISTAS_GESTIONAR, url: '/contabilidad/listas-sat', motivo: 'manage sin view' },
  { perm: Permission.FISCAL_PURCHASE_BOOK_GESTIONAR, url: '/contabilidad/movimientos-no-asociados', motivo: 'manage sin view' },
  { perm: Permission.FISCAL_FACTURAR_GESTIONAR, url: '/contabilidad/facturar', motivo: 'manage sin view' },
  { perm: Permission.FISCAL_DESCARGA_GESTIONAR, url: '/contabilidad/descarga', motivo: 'manage sin view' },
  { perm: Permission.FISCAL_MATERIALIDAD_VER, url: '/contabilidad/materialidad', motivo: 'la ruta exige LISTAS_VER, no MATERIALIDAD_VER' },
  { perm: Permission.FISCAL_MATERIALIDAD_GESTIONAR, url: '/contabilidad/materialidad', motivo: 'ídem' },
  { perm: Permission.FISCAL_CONTAB_GESTIONAR, url: '/contabilidad/contabilidad', motivo: 'manage sin view' },
  { perm: Permission.FISCAL_IMPUESTOS_VER, url: '/contabilidad/impuestos', motivo: 'la ruta exige DIOT_VER, no IMPUESTOS_VER' },
  // ⚠️ Deuda AJENA a [CPA.0], declarada al encontrarla: entró con [CP.8.32]/[CP.8.33] y dejó este
  // candado ROJO en `main` desde entonces. El par del puente se repartió completo "para el día que
  // haya algo que entregar", pero la ruta sólo acepta `_VER` — mismo patrón que las de arriba.
  // Es benigna hoy porque nadie tiene GESTIONAR sin VER; se borra de acá cuando exista el botón.
  { perm: Permission.FISCAL_CONTPAQI_BRIDGE_GESTIONAR, url: '/contabilidad/contpaqi-puente', motivo: 'manage sin view' },
  // [CP.8.80] `_CATEGORIZAR` entró como `manage` del mismo nodo y dejó este candado rojo en `main`
  // (CI de 7cdcaa1d6 en adelante). Mismo patrón: la ruta sólo acepta `_VER`. La migración 20261022131931
  // lo da sólo a contabilidad, finanzas y superadmin, que ya traen el puente con `_GESTIONAR` (medido en prod
  // el 2026-10-22); la migración NO escribe `_VER`, así que «nadie lo tiene sin poder entrar» se sostiene por
  // el reparto actual, no por un candado. Se borra de acá cuando la ruta acepte el par.
  { perm: Permission.FISCAL_CONTPAQI_BRIDGE_CATEGORIZAR, url: '/contabilidad/contpaqi-puente', motivo: 'manage sin view' },
  // `[ICR.R6c]` Encender el inventario REAL de una sucursal es una ACCIÓN dentro de la lista de folios: el interruptor vive
  // en esa misma pantalla (`comercial-inventory-sessions.component.ts`, `puedeHabilitarReal`), así que sin verla no hay qué
  // encender. Medido en prod el 2026-12-16 por las tres vías (excepción personal, complemento y perfil base): 0 roles y 0
  // personas tienen la llave —no se ha repartido—, así que hoy NINGUNA rebota. ⛔ A quien se le reparta se le da junto con
  // SUPERVISAR, ASIGNAR o FIRMAR_ACTA, o entra por la portada y rebota sin explicación.
  { perm: Permission.COMMERCIAL_INVENTORY_HABILITAR_REAL, url: '/almacen/inventory/sessions', motivo: 'llave de acción, no de entrada: la ruta exige COMMERCIAL_INVENTORY_SUPERVISAR, ASIGNAR o FIRMAR_ACTA (sin repartir: 0 roles y 0 personas el 2026-12-16)' },
  // admin
  { perm: Permission.ROLES_CONFIGURAR, url: '/admin/roles', motivo: 'manage sin view: la ruta exige ROLES_VER' },
];

/**
 * Guard(s) de cada ruta hija de un proyecto, leídos del texto de `app.routes.ts`.
 * `null` = la ruta existe y no tiene permissionGuard/anyPermissionGuard.
 */
function guardsDelProyecto(prefix: string): Map<string, Permission[] | null> {
  const out = new Map<string, Permission[] | null>();
  // Bloque del proyecto: desde `path: '<prefix>',` (4 espacios) hasta el siguiente top-level path.
  const inicio = ROUTES.search(new RegExp(`^    path: '${prefix}',$`, 'm'));
  if (inicio < 0) return out;
  const resto = ROUTES.slice(inicio + 1);
  const finRel = resto.search(/^    path: '[^']*',$/m);
  const bloque = finRel < 0 ? resto : resto.slice(0, finRel);
  // Rutas hijas (8 espacios de indentación) con lo que sigue hasta la próxima hija.
  const re = /^        path: '([^']*)',([\s\S]*?)(?=^        path: '|^      \}|\n    \]|$(?![\s\S]))/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(bloque))) {
    const child = m[1];
    const cuerpo = m[2];
    const one = cuerpo.match(/permissionGuard\(Permission\.([A-Z0-9_]+)\)/);
    const any = cuerpo.match(/anyPermissionGuard\(([^)]*)\)/);
    let perms: Permission[] | null = null;
    if (any) perms = [...any[1].matchAll(/Permission\.([A-Z0-9_]+)/g)].map((x) => x[1] as Permission);
    else if (one) perms = [one[1] as Permission];
    out.set(`/${prefix}${child ? '/' + child : ''}`, perms);
  }
  return out;
}

const clave = (c: { perm: Permission; url: string }) => `${c.perm}→${c.url}`;
const DEUDA_SET = new Set(DEUDA.map(clave));

describe('SN.4 · la puerta que la landing abre no rebota en el índice del proyecto', () => {
  const proyectos = Object.keys(LANDINGS_BY_PROJECT);

  it('hay landing dinámico para cada proyecto con entrada primaria en el mapa (salvo los que tienen guard propio)', () => {
    /**
     * Proyectos que NO necesitan landing dinámico, por dos motivos distintos:
     *
     *  · **guard propio** — `pdv` (storeEntryRedirect), `trade` (colaboradorGuard),
     *    `televenta` (televentaGuard) y `reparto` (repartoGuard) deciden su entrada ellos.
     *  · **una sola página, en la raíz del proyecto** — `presupuestos` vive entero en
     *    `/presupuesto`; no hay dónde elegir, así que un landing dinámico no tendría qué
     *    resolver. ⚠️ Y no podría: el candado de abajo exige que todo candidato empiece con
     *    `<ruta del proyecto>/`, y acá la única página ES la ruta del proyecto.
     */
    // `sucursal` ([AB.46]): un solo módulo y una sola llave; su índice redirige a `/sucursal/pendientes`,
    // que exige esa MISMA llave — no hay a dónde rebotar, igual que `presupuestos`.
    const conGuardPropio = new Set(['pdv', 'trade', 'televenta', 'reparto', 'presupuestos', 'sucursal']);
    const primarios = SUITE_SPACES.flatMap((s) => s.entries)
      .filter((e) => e.kind === 'project' && !e.crossLink)
      .map((e) => e.project);
    for (const p of primarios) {
      if (conGuardPropio.has(p)) continue;
      expect(proyectos).toContain(p);
    }
  });

  for (const projectId of proyectos) {
    describe(projectId, () => {
      const candidatos: LandingCandidate[] = LANDINGS_BY_PROJECT[projectId];
      const project = findProject(projectId)!;
      const entrada = SUITE_SPACES.flatMap((s) => s.entries).find((e) => e.kind === 'project' && !e.crossLink && e.project === projectId)!;

      it('COBERTURA: toda clave que abre el proyecto desde la landing tiene un candidato', () => {
        const cubiertas = new Set(candidatos.map((c) => c.perm));
        const faltan = entryPermissions(entrada).filter((p) => !cubiertas.has(p));
        expect(faltan).toEqual([]);
      });

      it('los candidatos apuntan dentro del proyecto y sin duplicar clave', () => {
        const vistas = new Set<string>();
        for (const c of candidatos) {
          expect(c.url.startsWith(project.route + '/')).toBe(true);
          expect(vistas.has(c.perm)).toBe(false);
          vistas.add(c.perm);
        }
      });

      it('NO REBOTE: la ruta de cada candidato acepta su clave (o la discrepancia está declarada en DEUDA)', () => {
        const guards = guardsDelProyecto(project.route.slice(1));
        expect(guards.size).toBeGreaterThan(0); // el parser leyó el bloque: un mapa vacío no es coincidencia
        const rebotan: string[] = [];
        const deudaUsada = new Set<string>();
        for (const c of candidatos) {
          if (!guards.has(c.url)) {
            rebotan.push(`${clave(c)} — la ruta no existe en app.routes.ts`);
            continue;
          }
          const g = guards.get(c.url);
          const acepta = g === null || g.includes(c.perm);
          if (acepta) {
            if (DEUDA_SET.has(clave(c))) rebotan.push(`${clave(c)} — está en DEUDA pero YA NO rebota: borrarla de la lista`);
            continue;
          }
          if (DEUDA_SET.has(clave(c))) { deudaUsada.add(clave(c)); continue; }
          rebotan.push(`${clave(c)} — la ruta exige ${g?.join('|')}`);
        }
        expect(rebotan).toEqual([]);
      });
    });
  }

  it('la DEUDA declarada corresponde a candidatos reales (no quedó nada colgado)', () => {
    const todos = new Set(Object.values(LANDINGS_BY_PROJECT).flat().map(clave));
    const colgadas = DEUDA.map(clave).filter((k) => !todos.has(k));
    expect(colgadas).toEqual([]);
  });

  it('PRUEBA NEGATIVA: el parser detecta un candidato que exige otra clave', () => {
    const guards = guardsDelProyecto('finanzas');
    expect(guards.get('/finanzas/egresos')).toEqual([Permission.FINANCE_EXPENSES_VER]);
    // Un candidato inventado que mande a egresos con CAPTURAR rebotaría — y el mapa lo dice.
    expect(guards.get('/finanzas/egresos')!.includes(Permission.FINANCE_EXPENSES_CAPTURAR)).toBe(false);
    // Y anyPermissionGuard se lee como lista.
    expect(guardsDelProyecto('almacen').get('/almacen/movimientos')).toEqual([Permission.COMMERCIAL_MOVEMENTS_VER, Permission.RECONCILIATION_VER]);
  });
});

describe('GP.4 · el surtidor y el checador entran a su pantalla, no al Mapa de Ubicaciones', () => {
  const almacen = LANDINGS_BY_PROJECT['almacen'] ?? [];
  const entrada = (claves: Permission[]): string | undefined =>
    almacen.find((c: LandingCandidate) => claves.includes(c.perm))?.url;

  it('⭐ perfil surtidor (sus claves reales) → /almacen/surtir', () => {
    expect(entrada([Permission.COMMERCIAL_PICKING_VER, Permission.COMMERCIAL_PICKING_GESTIONAR, Permission.ALMACEN_UBICACIONES_VER, Permission.SERVICIO_REPORTAR])).toBe('/almacen/surtir');
  });

  it('⭐ perfil checador (sus claves reales) → /almacen/checar', () => {
    expect(entrada([Permission.ALMACEN_CHECADO_GESTIONAR, Permission.ALMACEN_UBICACIONES_VER, Permission.SERVICIO_REPORTAR])).toBe('/almacen/checar');
  });

  it('prueba negativa: almacenista sigue entrando por su trabajo del día, no por Surtir', () => {
    expect(entrada([Permission.COMMERCIAL_INVENTORY_VER, Permission.COMMERCIAL_PICKING_GESTIONAR, Permission.ALMACEN_CHECADO_GESTIONAR])).not.toBe('/almacen/surtir');
  });
});
