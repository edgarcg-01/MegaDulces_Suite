// @megadulces/contracts — barrel público.
// Tipos de eventos cross-domain + DTOs compartidos + Port interfaces.
// SIN deps de runtime de NestJS: solo tipos y constantes string.
// Producer y consumer importan el mismo tipo → un cambio de payload
// es error de compilación en ambos lados (garantía "no romper en silencio").

export * from './ports/order-fulfillment.port';
export * from './ports/customer-provisioning.port';
// `[PQ.3.9]` La ficha de Revisión (commercial) pregunta el saldo del proveedor a Finanzas sin cruzar la frontera.
export * from './ports/supplier-balance.port';
export * from './ports/finance-notifier.port';
export * from './ports/recon-notifier.port';
export * from './ports/contpaqi-poliza-sink.port';
export * from './ports/finance-findings-sink.port';
export * from './ports/kepler-requisition-sink.port';
export * from './ports/kepler-inventory-adjustment-sink.port';
export * from './ports/invoice-issuer.port';
export * from './ports/commerce-conversation.port';
export * from './ports/bank-capture.port';
export * from './ports/recruitment-bot.port';
export * from './ports/health-notifier.port';
export * from './ports/mailer.port';
export * from './ports/service-desk-channels.port';

// ── http wire contracts (ADR-052): request/response del boundary REST ──
export * from './http/command-center.contract';
// [VP.2.1] Procedencia (ADR-056): con qué se calculó el número que se publica.
export * from './http/provenance.contract';
export * from './http/caja-cobertura.contract';
// `[ICR.Z0.4]` El acta de corte del inventario físico total (etapa 3 de ICR).
export * from './http/acta-de-corte.contract';
// `[ICR.Z.A3]` Los indicadores del inventario (etapa 8 de ICR): una sola fuente para script y pantalla.
export * from './http/inventory-indicators.contract';
// `[ICR.Z.K]` El informe final del inventario total (secciones 0–9 y anexos, versión y firmas).
export * from './http/inventory-informe.contract';
// [VU.0] La unidad viaja CON la cantidad al escribir. Censo 2026-09-12: 22 tablas con una
// columna de cantidad y ninguna de unidad al lado. Leer el contrato antes de agregar otra.
export * from './http/quantity-unit.contract';
export * from './http/unit-ladder.contract';
// `[ETQ-PRES.0]` La misma regla de VU.0, aplicada al PRECIO: una presentación lleva su unidad,
// su factor, su contenido derivado y su propio peldaño de mayoreo.
export * from './http/price-presentation.contract';
export * from './http/caducidad-unidad.contract';
// `[ETQ-AVISOS.1]` Cambios de precio: la regla por producto y los avisos. Una sola cuenta para la
// pantalla y para el generador, o el aviso y la lista discrepan.
export * from './http/price-change-notice.contract';
export * from './http/price-history.contract';
export * from './http/price-change-compras.contract';
export * from './http/codigo-simbolico.contract';
export * from './http/producto-descontinuado.contract';
// [SM.39] Denominaciones MXN. La clave de una denominacion NO es su valor: el
// billete y la moneda de $20 valen lo mismo y son cosas distintas.
export * from './money/denominations';
export * from './money/quote-totals';
export * from './money/centavos';
export * from './money/veredicto-cuadre';
export * from './money/liquidacion-cuadre';
export * from './money/hoja-de-liquidacion';
export * from './work/excepciones-movimientos.contract';
// [MX.1.8] Existencia en negativo: causa que el dato prueba, «dónde», motivos y reapertura.
export * from './work/existencia-negativa.contract';
// [MX.1.9] El kardex de un producto en negativo: saldo corrido, día de cruce y pistas.
export * from './work/kardex-negativo.contract';
// [CG.38] El cambio en Caja General: todo acto tiene una pila que ENTRA y otra que SALE, y el
// neto es la resta. Un canje cuyas dos mitades no coinciden es un descuadre, no un canje.
export * from './work/caja-cambio.contract';
// [CH.1.10] Identidad: el tipo de cuenta y la duración de sesión de un dispositivo.
export * from './http/identity.contract';
// [SN.2] Identidad: el contexto de la persona en sesión (persona/puesto/departamento) para "Mi trabajo".
export * from './http/identity-me.contract';
// [SN.40] Lo que esta persona abre de verdad, con la cascada vos → puesto → departamento y el
// `origen` declarado. El registro de clics llevaba un mes escribiendo sin que nadie lo leyera.
export * from './http/suite-usage.contract';
// [CDRP.2] Registro de umbrales: la forma y el clasificador de 5 estados del tablero directivo.
export * from './http/kpi-threshold.contract';
export * from './http/torres.contract';
// [AU.0] Identidad: la ORGANIZACIÓN (puesto, cadena de mando, responsabilidad, historia).
// Producer `OrgController` y consumer `/admin/*` importan de acá: un cambio de forma es error de
// compilación en los dos lados. La pantalla que esto reemplaza declaraba sus 12 tipos adentro.
export * from './http/identity-org.contract';
// [RE.30] Plazo de pago por proveedor (días exactos + desde factura/recepción) — /compras/obligaciones.
export * from './http/supplier-credit-terms.contract';
export * from './http/supplier-credits.contract';
// [RE.32] Entrega de compras recibidas a Finanzas (folio ENT-YYYY-NNNNN, quién entrega y quién recibe).
export * from './http/purchase-delivery.contract';
// [TP.16] Calendario de Pagos: semana completa, «Ordenar y pagar» y cuentas de origen.
export * from './http/payment-calendar.contract';
// `[PGP.218]` ¿Le alcanza a la cuenta de origen para lo programado y para los cargos que el banco cobra solo? (la regla, para servidor y pantalla).
export * from './finance/suficiencia-de-cuentas.contract';
// `[PGP.210]` El contrato que sustenta un cargo del banco: vocabulario (= los CHECK) y reglas puras.
export * from './finance/contratos-de-cargo.contract';
export * from './finance/plantilla-kepler-de-cargo.contract';
export * from './finance/provision-de-nomina.contract';
// `[PGP.213]` La API de esos contratos: los cuerpos que manda la pantalla y lo que devuelve cada ruta.
export * from './http/charge-contracts.contract';
export * from './finance/traspasos-entre-cuentas.contract';
export * from './http/traspasos-kepler.contract';
// `[CB.103.1]` La lectura de los cobros de terminal que la Suite escribe en Kepler (la pasada del worker).
export * from './http/cobros-terminal-kepler.contract';
export * from './http/cobros-clientes.contract';
export * from './http/efectivo-tienda.contract';
export * from './http/depositos-por-identificar.contract';
export * from './http/credito-depositos.contract';
// `[CB.113]` Las compras con la tarjeta empresarial: lo que se propone, lo escrito y lo que espera a una persona.
export * from './http/compras-tarjeta.contract';
// `[CB.118]` Las tarjetas de la empresa: qué es cada una, de qué sucursal y quién la trae.
export * from './http/tarjetas-empresa.contract';
export * from './personas/nomina-vigente';
// `[PGP.219]` El interés del crédito, calculado: saldo × tasa implícita del último cargo × días (DCR8/DCR10).
export * from './finance/interes-del-credito.contract';
// `[CSU.49]` El plazo para capturar en Kepler (5 días hábiles): uno solo para Bancos, Cortes y Facturas de contado.
export * from './finance/plazo-de-captura';
export * from './finance/inhabiles-bancarios';
// [PGP.97] la guía «pagado en el banco, falta en Kepler».
export * from './http/fuera-de-programa.contract';
// [OR.4] Trabajo: el vocabulario común de una tarea asignada. El reparto se construyó CUATRO veces
// (recon_tasks, supervisor_tasks, inventory_count_assignments, daily_assignments) y ninguna subió a
// libs/. Esto NO crea una quinta tabla: declara el mapeo de las cuatro a un solo vocabulario, y
// enumera lo que cada una NO puede contestar. Sólo tipos y constantes: no pega al bundle.
export * from './work/task.contract';
export * from './work/caja-window.contract';
export * from './work/caja-corte.contract';
export * from './work/portada-nominal.contract';
export * from './work/business-clock';
// [DP.1.1] Definiciones de negocio: la regla que falta se PREGUNTA en el sistema y se contesta configurándola.
export * from './work/business-definition.contract';
export * from './work/checklist.contract';
export * from './work/vale-servicio.contract';
// [TDA.1] Tienda: los eventos que el gateway /store empuja a las pantallas.
export * from './http/store.contract';
// [WMS-REC.15] Menu del Anden: la forma que el backend devuelve y el front consume.
export * from './http/anden-menu.contract';
export * from './http/anden-carga.contract';
// Orden canónico de presentación de tiendas (PH · MA · MM · 8ESQ · LPA · YUR · CAN · Zamora · CEDIS).
// Dato chico: no pega al bundle inicial.
export * from './http/warehouse-order.contract';
// `[NP.7]` Levantamiento del Catálogo digital (celular): lista blanca, sin costo ni precio.
export * from './http/levantamiento.contract';
// `[PQ.94]` Compras › Temporadas: calendario, candidatos que propone la venta y decisiones de las áreas.
export * from './http/temporadas.contract';
export * from './http/purchase-calendar.contract';
// `[PQ.3.8]` Compras › Proveedores › Citas: tipos, estados y participantes de una reunión con el proveedor.
export * from './http/supplier-meetings.contract';
// [PQ.3.12] La invitación de Citas por correo (.ics) y su registro.
export * from './http/supplier-meeting-invitations.contract';
// `[PQ.3.10]` Compras › Proveedores › Acuerdos: áreas y estados (el canónico del contrato de tareas, ADR-128).
export * from './http/supplier-agreements.contract';
// `[PQ.3.9]` Compras › Proveedores › Revisión: la periodicidad de la revisión de negocio (periodos de calendario, DC47).
export * from './http/supplier-reviews.contract';
// `[PQ.3.13]` Compras › Proveedores › Citas › Visitas por WhatsApp: horario de visitas, ejecutivo y ofertas de horarios.
export * from './http/supplier-visits.contract';
export * from './http/supplier-contacts.contract';
// [GX.9] Egresos: etiqueta/serie por familia contable (150 activo · 511 compras · 6xx gastos · 702-764 financieros e impuestos).
// Dato chico (4 entradas): no pega al bundle inicial.
export * from './http/expense-family.contract';
// [GZ.3b] El selector de sucursales del reporte de egresos, acotado por el alcance de quien pregunta.
export * from './http/expense-sucursales.contract';
// [IG.1] El hermano del lado ingreso: canales de venta (el canal vive en c6, no en la cuenta).
export * from './http/route-kind.contract';
export * from './http/sales-channel.contract';
export * from './http/income.contract';
// [CSU.1] Cortes/Sucursales: corte de caja POS → cobro aplicado → arqueo del turno.
export * from './http/cortes-sucursales.contract';
// [CSU.41] Tickets de contado sin factura y su conversión a UD1201 escrita por la Suite en Kepler (ADR-129).
export * from './http/tickets-sin-factura.contract';
// [CSU.GL.1] La factura global de contado: por sucursal y día, qué debe entrar y qué tomó Kepler (sólo lee).
export * from './http/factura-global.contract';
// [NCC.R1] Lo que la global de contado facturó de más por piezas devueltas, y si ya tiene nota (sólo lee).
export * from './http/global-de-mas.contract';
// [ECA.1] Estado de cuenta de acreedores: documento de Kepler con sus pagos casados (kdxe + kdxf).
export * from './http/creditor-statements.contract';
// [ECA.10] Notas de crédito del SAT que Kepler no descontó (anexo NS de ECA).
export * from './http/sat-credit-notes.contract';
// [PGP.1] A quién le falta cuenta de pago — la llave que destraba el Calendario de Pagos.
export * from './http/cuentas-pago-faltantes.contract';
export * from './http/fiscal-rep-por-reclamar.contract';
// [PGP.154] El buscador de proveedores de Pago a proveedor: sólo los que existen en Kepler, con su clave.
export * from './http/proveedor-selector.contract';
// [PGP.6] La deuda viva que todavía no está programada, y cómo se programa un documento.
export * from './http/deuda-programable.contract';
export * from './http/warehouse-orders.contract';
export * from './http/autoabasto-pedido.contract';
export * from './http/autoabasto-ordenes';
// [AB.27] La mesa de Autoabasto sobre la cuenta única del renglón.
export * from './http/autoabasto-mesa.contract';
// [AB.40] El motor único de cantidad (tope de 45 días) para Autoabasto y Compras.
export * from './http/cantidad-pedido.contract';
// [AB.PM.2] El pedido a mano: el alcance del renglón y cómo se parte al mandarlo.
export * from './http/autoabasto-captura.contract';
// [PQ.197] La unidad en que se levantó un renglón de traspaso: qué se guarda y cuándo vale.
export * from './http/unidad-levantada.contract';
// [PQ.162] Una compra se muestra con impuestos desde el pedido: la fórmula de Kepler.
export * from './http/impuestos-compra.contract';
export * from './http/warehouse-locations.contract';
export * from './http/warehouse-fixtures.contract';
// [UB.PL.26] El plano libre en cuadros: mover, girar, partir y unir.
export * from './http/warehouse-plano.contract';
export * from './http/warehouse-retiro.contract';
// [GP.2] Pool de surtido con pedidos de Kepler (U-D-40) y armado de olas por tamaño.
export * from './http/warehouse-picking-kepler.contract';
// `[RE.ETQ]` Etiquetas de caja de la orden de entrada (TSC TE200): cola, bitácora y reglas de la etiqueta.
export * from './http/box-labels.contract';
// `[PQ.112.12]` La caja tiene número: la etiqueta horizontal de la recepción por escaneo y el color del rollo por mes.
export * from './http/receiving-boxes.contract';
export * from './http/recepcion-por-oc.contract';
export * from './http/control-de-ordenes.contract';
export * from './http/reclamos-recepcion.contract';
// `[SDB.1]` Salidas de bodega: lo que el almacenista saca de la bodega para surtir el piso (sólo control).
export * from './http/salidas-de-bodega.contract';
// [MCP.1] Mesa de Control de Preventa: pedido PD- de la Suite ligado a su documento de Kepler.
export * from './http/warehouse-presale.contract';
// [MCP.40.2.2] Cobrar la preventa en Kepler (la Suite escribe el ticket y su factura no fiscal).
export * from './http/presale-kepler-ticket.contract';
export * from './http/presale-picking.contract';
export * from './http/presale-review.contract';
export * from './http/pedido-etiqueta';
export * from './http/cotizacion-a-venta.contract';
// [MCP.18] Justificantes: el motivo de cada cambio a un pedido de preventa, visible para los otros roles.
export * from './http/order-justification.contract';
export * from './http/vecinal-monitor.contract';
// [MCP.3.8] Cliente nuevo: alta en la Suite y liga con su clave de Kepler.
export * from './http/new-customers-kepler.contract';
// `[ALC]` Alta de clientes: constancia del SAT, ficha de Kepler y solicitud de alta.
export * from './http/alta-clientes.contract';
export * from './http/customer-identity.contract';
// `[CAH.1.2]` La semana de caja de ahorro: lo que se asentaría, lo que la detiene y su estado.
export * from './http/caja-de-ahorro.contract';
export * from './http/customer-status.contract';
export * from './http/customer-field.contract';
export * from './http/customer-summary.contract';
export * from './http/presale-route.contract';
export * from './http/supervisor-board.contract';
export * from './http/contabilidad-contpaqi.contract';
// [MCP.3.7] Protocolo de visitas: el monitoreo de visitas del día para el supervisor de ventas.
export * from './http/visit-monitor.contract';
// [MCP.19] Recuento del día del vendedor: lo levantado, el surtido, las visitas y lo pendiente.
export * from './http/seller-day-recap.contract';
// [MCP.92] «Mi venta»: el reporte personal del vendedor.
export * from './http/seller-sales.contract';
export * from './http/order-modify.contract';
// [MCP.5] Guías de carga de preventa: el repartidor pesca sus pedidos y la cajera imprime la guía.
export * from './http/presale-load-guide.contract';
// [PU.R] El estado de resultados del presupuesto: plan contra real, con el costo de ventas que a
// la versión anterior le faltaba (y que es el 88 % del egreso).
export * from './http/budget-expense-plan.contract';
export * from './http/budget-direccion.contract';
export * from './http/budget-result.contract';
// [PU.13] El estimado de ingresos por día (bancos y caja general), con lo real al lado.
export * from './http/budget-income-forecast.contract';
export * from './http/budget-income-versions.contract';
// [PU.14] La propuesta de capacidad de pago (por default desde el estimado de ingresos).
export * from './http/budget-capacity-proposal.contract';
// [CAT-COSTO.6–7] Los tres costos de Kepler (estándar · último · promedio) y la vista «Contra último costo».
export * from './http/kepler-costos.contract';
// [CAT-PRECIO.1] Precios › Diferencias entre sucursales: la ficha de venta campo por campo.
export * from './http/precios-sucursales.contract';
export * from './http/product-price-change.contract';
// [CAT-PRECIO.2–5] Precios (catálogo por sucursal + historia) y Mantenimiento › Sin clasificar.
export * from './http/precios-catalogo.contract';
export * from './http/oc-seguimiento.contract';
export * from './http/oc-cancelacion.contract';
// `[PQ.174]` La salida del freno contra el duplicado: ligar la requisición a la OC que ya está en Kepler.
export * from './http/requisicion-ya-en-kepler.contract';
// `[PQ.198]` Por qué un traspaso aprobado no salió a Kepler: los motivos fijos del motor y cómo se leen.
export * from './http/traspaso-sin-salir.contract';
// [PQ.112.4] V0: cuánto de la OC llegó, renglón por renglón, según Kepler.
export * from './http/recepcion-de-la-oc.contract';
// `[PQ.160]` Editar las cantidades de una OC de Kepler, con motivo.
export * from './http/oc-edicion.contract';
// `[PQ.196]` La repartición de una compra por sucursal, sin precios.
export * from './http/reparticion-compra.contract';
export * from './http/oc-cadena.contract';
export * from './http/flujo-compras.contract';
export * from './http/replenishment-monthly.contract';
export * from './http/replenishment-signals.contract';
// [RA-NEG.1] Costo y negociación de un producto en el desglose de /compras/pedido.
export * from './http/pedido-negociacion.contract';
export * from './http/vendor-route-day-pick.contract';
export * from './http/service-desk.contract';
export * from './http/hr-attendance.contract';
export * from './http/hr-talent.contract';
export * from './http/hr-talent-hoy.contract';
export * from './http/hr-liderazgo.contract';
export * from './http/hr-aptitudes.contract';
export * from './http/hr-nomina.contract';
export * from './http/hr-nomina-costo.contract';
export * from './http/hr-prenomina.contract';
export * from './http/hr-sueldos.contract';
// [EMB.12] «Nuevo embarque» desde Kepler: la hoja del viaje, la lista y la toma. Sólo tipos.
export * from './http/nuevo-embarque.contract';
export * from './http/viaticos-guia.contract';
export * from './http/revision-gps.contract';
// [EMB.24]–[EMB.29] Pago por viaje cerrado: cierre de paradas, cargadores y lo que se libera.
export * from './http/cierre-viaje.contract';
// [FCU] Costo por unidad: lo que hacía la hoja «TRANSPORTES 2026», con pantalla.
export * from './http/costo-unidad.contract';
// [FCT] El viaje TM: venta de Kepler + costo del cierre de Logística (la hoja «RENTABILIDAD TLMKT»).
export * from './http/tlmk-viajes.contract';
// [EMB.56] La guía de reparto: la hoja de ruta del chofer, sin importes.
export * from './http/guia-reparto.contract';
// [EMB.32] Alta rápida de ayudantes y cargadores desde la guía y el cierre.
export * from './http/alta-persona.contract';
// [RE.35] El expediente de la factura de una orden de entrada (el papel identifica, el CFDI informa).
export * from './http/receipt-expediente.contract';
export * from './http/lectura-escala';
// [RE.73] Una sola tolerancia del cuadre (papel del proveedor ↔ entrada de Kepler) para servidor y pantalla.
export * from './http/tolerancia-cuadre';
// [RE.82] La hoja de Kepler sola no es evidencia: la regla que comparten la pantalla y el servidor.
export * from './http/hoja-kepler';
// [RE.83] La devuelta le llega a quien puede subir en la sucursal.
export * from './http/devueltas.contract';
// [RE.75] La categoría y el tipo de un ajuste de compra, en llano (el cajón mostraba la llave cruda).
export * from './http/ajuste-compra-labels';
// [GX.14] Egresos: lo que quien gasta aporta antes de mandar la solicitud a revision.
//   · forma-pago          = catálogo cerrado, atado a los códigos que Kepler ya usa (kdm1.c90).
//   · aporte-solicitante  = la compuerta (qué falta para mandar), leída por el botón Y por el 400.
// Dato chico (6 entradas + 4 funciones puras): no pega al bundle inicial, mismo criterio que GX.9.
export * from './finance/forma-pago.contract';
export * from './finance/aporte-solicitante.contract';
export * from './finance/reapertura.contract';
// `[GX.39]` etapa de EJERCICIO: lo que pasa despues de que firmamos, del lado de Kepler.
export * from './finance/ejercicio.contract';
// `[GX.41]` el vale que Kepler asigna por la caja «Solicita» = un username nuestro.
export * from './finance/vale-asignado.contract';
export * from './finance/dia-corto.contract';
export * from './finance/jornadas-pendientes.contract';
export * from './finance/caja-sucursal.contract';
export * from './finance/dia-negocio.contract';
export * from './finance/corte-caja.contract';
export * from './finance/libro-efectivo.contract';
export * from './finance/protocolo-gasto.contract';
// `[GX.75]` La transferencia XD2601 que pagó el gasto: tercer número del expediente.
export * from './finance/transferencia-gasto.contract';
// `[GX.65.4a]` Nadie decide sobre su propio vale: la regla la leen servidor y pantalla.
export * from './finance/dueno-del-vale.contract';
export * from './finance/ver-expediente.contract';
// [PC.5]/[PC.6] las cuatro coincidencias comprobante↔pago (banco, fecha, monto, proveedor)
export * from './finance/coincidencia-pago.contract';
// [PGP.94] El cierre de un pago del Calendario contra lo que Kepler hizo.
export * from './finance/cierre-kepler.contract';
// [GP.A.1] La regla de autorización automática de pedidos TELEMARK y el «Monto por Cobrar» de Kepler (GP.A.0b).
export * from './finance/autorizacion-pedido.contract';
export * from './finance/autorizacion-por-evento.contract';
export * from './finance/aviso-autorizacion-automatica.contract';
// [CAU.8.10] La autorización vigente: lo que pasaría solo por quedar dentro de lo ya aprobado (R1, en sombra).
export * from './finance/autorizacion-vigente.contract';
export * from './finance/pedidos-pasaron-solos.contract';
export * from './finance/limites-sin-capturar.contract';
// [PGP.97] Lo que salió del banco a un proveedor, contra Kepler y contra el programa de pagos.
export * from './finance/salida-proveedor.contract';
// `[PGP.113]` La factura de sucursal anterior al corte que Oficinas nunca registró se puede programar.
export * from './finance/corte-suelta.contract';
export * from './finance/corte-liberacion.contract';
// `[PGP.266]` La factura que Caja General ya pagó en efectivo y Kepler todavía debe: no se paga otra vez.
export * from './finance/pagada-en-caja.contract';
// `[PGP.117]` A la semana, el pago que nadie pagó se libera del Calendario y queda en la bitácora.
export * from './finance/pago-vencido.contract';
// `[PGP.165]` El importe con letra del cheque (y del anexo de venta): centavos enteros, «un» delante de mil/millón/peso.
export * from './finance/importe-con-letra';
// `[PGP.165]` El cheque impreso: la plantilla en mm (BanBajío), los campos ya escritos y si el pago puede salir en cheque.
export * from './finance/cheque-impreso';
// `[PGP.168.1]` La póliza del cheque: la copia del cheque, los documentos pagados y sus sumas iguales, al centavo.
export * from './finance/poliza-cheque';
// `[PGP.118]` Anticipos a proveedor: el submódulo de Deuda con proveedores.
export * from './finance/anticipos.contract';
export * from './finance/venta-vendedor.contract';
// `[PGP.155]` A una cuenta sin CLABE se transfiere sólo desde una cuenta nuestra del mismo banco.
export * from './finance/mismo-banco.contract';
// `[PGP.221]` El tope por operación del banco (BBVA: $1,000,000): la transferencia que pasa de él sale partida.
export * from './finance/tope-por-transferencia.contract';
// `[PGP.157]` Dónde se entrega el efectivo, y el anticipo autorizado que Caja General tiene por entregar.
export * from './finance/entrega-efectivo.contract';
// `[GX.79]` el tope de un archivo de evidencia de gasto (20 MB): pantalla, API y proxy.
export * from './finance/archivo-gasto.contract';
// `[GX.86]` las rondas de revision de gastos (se informan, no bloquean el alta).
export * from './finance/rondas-revision-gastos.contract';
// `[GX.87]` evidencia adicional en un vale ya capturado: se agrega con su porqué, sin cambiar el estado.
export * from './finance/evidencia-adicional.contract';
// `[GX.115]` borrar un vale repetido (queda `rechazada` + quién, cuándo y por qué) y restaurarlo.
export * from './finance/borrar-vale.contract';
// [GX.116] editar un vale mientras nadie lo aprueba: qué, cuándo, con su porqué, y no firmar una versión vieja.
export * from './finance/editar-vale.contract';
// `[PVI.17]` qué lados tiene un ejercicio de presupuesto y cuáles hacen falta para declarar un
// resultado. Lo leen la pantalla del módulo y el desglose de la cola en «Mi trabajo».
export * from './finance/budget-lados.contract';
// `[GX.78]` los filtros del Historial de levantamientos: el servidor acota el calendario y la
// pantalla la lista del día con la MISMA regla.
export * from './finance/historial-filtro.contract';

// ── [ID.28] authz — NO se re-exporta desde acá, a propósito ───────────────────
// El catálogo de permisos vive en `./authz` y se importa por SUBRUTA. ⚠️ Las rutas que decían
// estas dos líneas (`/permissions` y `/authz` a secas) **NO EXISTEN en `tsconfig.base.json`** —
// corregidas el 2026-10-06 después de que `compras-requisiciones.component.ts` importara del
// barrel y tumbara el build de `main` con `TS2305`. Seguir el comentario viejo llevaba a otro
// import que tampoco resuelve. Las reales, verificadas contra el mapeo:
//   · `@megadulces/contracts/authz/permissions`     → el enum `Permission` (lo que casi siempre querés)
//   · `@megadulces/contracts/authz/authz-tree`      → el árbol
//   · `@megadulces/contracts/authz/permission-meta` → etiquetas
//   · `@megadulces/contracts/authz/role-presets`    → presets
//   · `@megadulces/contracts/authz/suite-map`       → el mapa de la suite
//
// Colgarlo de este barrel fue el primer intento y **rompió el presupuesto de
// bundle de `apps/view`**: este archivo lo importan cosas del chunk inicial de
// las 3 apps Angular, así que los ~80 kB de dato del catálogo —que sólo
// necesita una pantalla lazy— se iban al arranque. +225 kB medidos.
//
// La regla que queda: un barrel compartido por backend y frontend no puede
// llevar dato frío. Si agregás algo grande y sólo lo usa una pantalla, dale su
// subruta.
export * from './finance/caja-firma.contract';
export * from './finance/arqueo-caja.contract';
export * from './finance/caos-conteo-fisico.contract';
export * from './finance/posicion-caja.contract';
export * from './finance/verdad-diferencia.contract';
export * from './finance/arqueo-completo.contract';
export * from './http/vendor-zone-stock.contract';
export * from './http/stock-state.contract';
export * from './http/existencia-historico.contract';
// `[CGA-A.57]`/`[CGA-A.58]` Vinculos CAOS <-> Caja General (supervision + correccion de superadmin).
export * from './finance/caos-vinculos.contract';
export * from './finance/caja-lote-retiro.contract';
// `[CGA-A.61]` Reposicion por sucursal: documentos de Kepler, egresos, retiros y la propuesta de vinculos.
export * from './finance/caja-reposicion.contract';
export * from './finance/gastos-por-pagar.contract';
// `[CGA-A.65]` La hoja de gastos de zona (el Excel «Formato de autorizacion de gastos», armado de Kepler).
export * from './finance/hoja-gastos.contract';
// `[PGP.122]` La solicitud de gasto nace en la Suite: alcance, fechas, AMPARA y la compuerta de «Pedir».
export * from './finance/solicitud-gasto.contract';
// `[PGP.122.23]` Cancelar la solicitud desde «Mis gastos»: sin firmar se cancela sola; firmada, la autoriza otra persona.
export * from './finance/cancelacion-solicitud.contract';
// `[PGP.122]` S.13 — la bandeja de facturas del SAT por registrar: universo, «ya registrada», uno a uno por cercanía y sucursal.
export * from './finance/factura-sat.contract';
// `[PGP.123]` G.5 — cuándo la Suite comprueba un gasto en Kepler (escribe su X-A-10), o por qué no.
export * from './finance/comprobacion-gasto.contract';
// `[CXC.47]` El periodo del estado de cuenta del cliente: una regla para la pantalla de Cartera y para el PDF.
export * from './finance/estado-cuenta-periodo.contract';
// `[COT.52]` Cerrar una cotización sin pedido, con motivo (rechazada por el cliente o cancelada por nosotros).
export * from './http/quote-close.contract';
// `[COT.53]` El buscador del cotizador, anónimo y agregado: qué se busca y qué se elige.
export * from './http/quote-search-event.contract';
// `[COT.54]` Cuánto costó capturar una cotización (sólo se reporta agregado).
export * from './http/quote-capture.contract';
// `[COT.58]` La pieza de un pieza · paquete · caja se vende sólo en piso: en cotización, paquete o caja.
export * from './http/quote-units.contract';
// `[GP.R.2]` El cierre del resto de centavos de un cliente con el Ajuste Abono `U-A-30`, y el insoluto que le queda ante el SAT.
export * from './finance/ajuste-abono.contract';
// `[PGP.229]` La bandeja «Facturas fuera de norma»: la decisión de Administración o Contabilidad (la regla, en finance/norma-fiscal-cfdi).
export * from './finance/facturas-fuera-de-norma.contract';
// `[ICR.Z7]` «Ajuste y exportación» de un inventario total: lotes N-A-30/N-D-30 contra la foto del corte, con acuse.
export * from './http/inventory-adjustment-kepler.contract';
// `[ICR.8E.24]` La revisión del día anterior: qué le falta a una sucursal para contarse.
export * from './http/inventory-preparation.contract';
export * from './http/embarque-ruta.contract';
// `[GP.14]` `[GP.15]` `[GP.ST.6]` La carga del camión por escaneo: unidad, pedidos asignados, bulto y estiba.
export * from './http/embarque-carga.contract';
// `[GP.ST.11]` Qué lleva un bulto, escaneando su etiqueta.
export * from './http/bulto-contenido.contract';
// `[GP.16]` La devolución de un pedido cancelado a medio camino («Por regresar»).
export * from './http/devolucion-pedido.contract';
// [MCP.71] Abrir en Kepler la caja de la ruta vecinal desde la Suite.
export * from './http/presale-register.contract';
// [MCP.72] Devoluciones de preventa ya cobrada.
export * from './http/presale-returns.contract';
// `[RD.C1.7]` Una corrida de comisiones, agrupada en solicitudes de gasto (pantalla y servidor, una sola pieza).
export * from './http/comisiones-solicitudes.contract';
// `[RD.C2.8]` Comisiones pide y firma sus solicitudes de gasto por la puerta de Finanzas.
export * from './ports/commission-expense-request.port';
// `[PQ.203]` «Se le compra a»: el proveedor que de verdad entrega, cuando no es la línea del producto.
export * from './http/buy-from.contract';
// `[PAM.1.7]` R1.3 Lo que contesta la API del plan anual del proveedor con Mercadotecnia.
export * from './http/supplier-plans.contract';
// `[SAL]` El tope del rango de «Salidas»: una sola cifra para el servidor y la pantalla.
export * from './http/salidas-tope-del-rango.contract';
