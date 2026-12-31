// @megadulces/finance — barrel público.
// Dominio Finanzas (ADR-028 Maat): base de conocimiento, motor de patrones,
// hallazgos con feedback y chat AI. Depende solo de platform-core.
// NO importa commercial, trade ni logistics (frontera limpia: query-service
// propio sobre analytics.*/finance.*).

export * from './lib/maat/finance-maat.module';
export * from './lib/maat/maat-knowledge.service';
export * from './lib/maat/maat-chat.service';
export * from './lib/maat/maat-findings-sink.service';
export * from './lib/expense-proofs/finance-expense-proofs.module';
export * from './lib/expense-proofs/expense-proofs.service';
// [RD.C2.8] Comisiones pide y firma sus solicitudes de gasto por esta puerta.
export * from './lib/expense-proofs/commission-expense-request.adapter';
export * from './lib/expense-comprobaciones/finance-expense-comprobaciones.module';
// [GX.15] El expediente del gasto: los cuatro eslabones juntos + su PDF.
export * from './lib/expense-dossier/finance-expediente-gasto.module';
export * from './lib/expense-dossier/expediente-gasto.service';
// [GX.16] Asignacion asistida de areas de gasto (el motor propone, la persona confirma).
export * from './lib/expense-areas/finance-expense-areas.module';
export * from './lib/expense-areas/area-match';
export * from './lib/expense-comprobaciones/expense-comprobaciones.service';
export * from './lib/collection-deposits/finance-collection-deposits.module';
export * from './lib/collection-deposits/collection-deposits.service';
export * from './lib/customer-ledger/finance-customer-ledger.module';
export * from './lib/customer-ledger/customer-ledger.service';
export * from './lib/customer-ledger/customer-receivables-scanner.service';
export * from './lib/supplier-payment-proofs/finance-supplier-payment-proofs.module';
export * from './lib/supplier-payment-proofs/supplier-payment-proofs.service';
export * from './lib/goods-receipt-proofs/finance-goods-receipt-proofs.module';
export * from './lib/goods-receipt-proofs/goods-receipt-proofs.service';
export * from './lib/bank/finance-bank.module';
export * from './lib/jobs/finance-jobs.module';
export * from './lib/jobs/finance-jobs.service';
export * from './lib/bank/finance-bank.service';
export * from './lib/bank-capture/finance-bank-capture.module';
export * from './lib/bank-capture/bank-capture.service';
export * from './lib/polizas/finance-polizas.module';
export * from './lib/polizas/polizas.service';
export * from './lib/polizas/poliza-type-audit.service';
export * from './lib/purchase-book/finance-purchase-book.module';
export * from './lib/purchase-book/purchase-book.service';
export * from './lib/purchase-book/cfdi-estatus.port';
export * from './lib/payment-program/finance-payment-program.module';
export * from './lib/payment-program/payment-program.service';
export * from './lib/caja/finance-caja-general.module';
// [CP.8.31] El puente ContPAQi: el cuadre tiene su @Cron y su umbral en CRON_JOBS desde
// [CP.8.10], y el modulo no estaba registrado en ninguna app -- o sea que el latido existia y
// nunca latia. Un umbral sin proceso detras se ve igual que un proceso sano que no tiene nada
// que hacer.
export * from './lib/contpaqi/finance-contpaqi.module';
export * from './lib/contpaqi/contpaqi-cuadre.service';
export * from './lib/contpaqi/contpaqi-armado.service';
export * from './lib/contpaqi/txt-sink.adapter';
export * from './lib/contpaqi/contpaqi-bridge.controller';
export * from './lib/caos/finance-caos.module';
export * from './lib/caos/caos.service';
export * from './lib/caja/caja-general.service';
export * from './lib/caja/cash-ledger.service';
export * from './lib/caja/caja-autofill.service';
export * from './lib/caja/caja-autofill.engine';
export * from './lib/caja/cash-cut.service';
export * from './lib/caja/cash-cut.engine';
export * from './lib/caja/caja-arqueo.service';
// [CG.58] El conciliador de ingresos de CAOS. El MOTOR no se reexporta (patron de la casa).
export * from './lib/caos/caos-ingreso-recon.service';
export * from './lib/caos/caos-ingreso-cron.service';
export * from './lib/caos/caos-deposito-grano';
export * from './lib/caos/caos-saldo';
export * from './lib/cancelled-docs/finance-cancelled-docs.module';
export * from './lib/cancelled-docs/cancelled-docs.service';
// [CSU.1] Cortes/Sucursales. El motor NO se reexporta: sus nombres cortos (r2, estadoCobro) chocarían en el barril.
export * from './lib/cortes-sucursales/finance-cortes-sucursales.module';
export * from './lib/cortes-sucursales/cortes-sucursales.service';
export * from './lib/cortes-sucursales/factura-global.module';
export * from './lib/cortes-sucursales/factura-global-pedidos.module';
export * from './lib/cortes-sucursales/global-de-mas.module';
// [CAU.8.3] Crédito › Depósitos: qué cobro de crédito todavía no está en el banco.
export * from './lib/credito/depositos/finance-credito-depositos.module';
// [ECA.1] Estado de cuenta de acreedores. El motor tampoco se reexporta (r2 chocaría con el de CSU).
export * from './lib/creditor-statements/finance-creditor-statements.module';
export * from './lib/creditor-statements/creditor-statements.service';
// [EMB.29] Vale de comisiones y viáticos de logística: sólo viajes cerrados y cargas en Kepler.
export * from './lib/trip-pay/finance-trip-pay.module';
export * from './lib/feed-notify/finance-feed-notify.module';
export * from './lib/feed-notify/finance-feed-scanner.service';
export * from './lib/budget/finance-budget.module';
export * from './lib/budget/budget-lines.service';
export * from './lib/budget/budget-comparison.service';
export * from './lib/budget/budget-cashflow.service';
export * from './lib/budget/budget-planning.service';
export * from './lib/budget/budget-campaigns.service';
export * from './lib/budget/budget-sales-plan.service';
export * from './lib/budget/budget-sales-comparison.service';
export * from './lib/budget/budget-sales-indicators.service';
export * from './lib/budget/budget-expense-plan.service';
export * from './lib/budget/budget-materialize.service';
export * from './lib/payment-calendar/finance-payment-calendar.module';
export * from './lib/payment-calendar/budget-capacity.service';
export * from './lib/payment-calendar/budget-expense-obligations.service';
export * from './lib/payment-calendar/financial-commitments.service';
export * from './lib/payment-calendar/payment-calendar.service';
export * from './lib/payment-calendar/payment-calendar-document.service';
// [LE.4] El libro de efectivo de partida doble (ADR-102/103): el servicio y su controlador. Las
// reglas puras (`lib/cashbook/reglas.ts`) no se exportan aquí: sus nombres son genéricos.
export { CashbookService, type UsuarioDelLibro } from './lib/cashbook/cashbook.service';
export { CashbookController } from './lib/cashbook/cashbook.controller';
export { CashbookCaosCarril } from './lib/cashbook/cashbook-caos.carril';
export { CashbookVentanillaService } from './lib/cashbook/cashbook-ventanilla.service';
// `[CAH.1.2]` La ÚNICA regla de `reglas.ts` que sale del barril, y por la razón que el comentario
// de arriba da al revés: su nombre NO es genérico. La necesita el orquestador de caja de ahorro,
// que vive en `apps/api` porque los límites de Nx prohíben que `hr` y `finance` se vean.
export { semanaDeCajaDeAhorro, envioAlFondoDeCajaAhorro, entregaDeCajaDeAhorro, prestamoDeCajaDeAhorro, retiroDeCajaDeAhorro, cierreDeCajaDeAhorro, regresoDelFondoDeCajaAhorro, entregaDelCierreDeCajaDeAhorro, fondeoDeCajaDeAhorro, devolucionDeCajaDeAhorro, prestamoEnEfectivoDeCajaDeAhorro, type LiquidacionEnEfectivo, type Contexto, type Propuesta } from './lib/cashbook/reglas';
// `[CAH.2.2]` La traducción de lo que el libro rechaza, UNA para todo el que escribe en él (ley 9).
// Sin ella el orquestador de caja de ahorro devolvía un 500 cuando firmaba alguien sin el puesto.
export { traducirErrorDelLibro } from './lib/cashbook/errores';
export * from './lib/supplier-payment-accounts/finance-supplier-payment-accounts.module';
export * from './lib/supplier-payment-accounts/supplier-payment-accounts.service';
// `[GP.R.3]` Cerrar el resto de centavos de un cliente con el Ajuste Abono `U-A-30` (y declarar el insoluto del SAT).
export * from './lib/customer-ledger/ajuste-abono.service';
export * from './lib/customer-ledger/kepler-ajuste-abono-sink.adapter';
