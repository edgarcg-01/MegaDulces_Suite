import { Module } from '@nestjs/common';
import { BudgetLinesService } from './budget-lines.service';
import { BudgetLinesController } from './budget-lines.controller';
import { BudgetComparisonService } from './budget-comparison.service';
import { BudgetResultService } from './budget-result.service';
import { BudgetComparisonController } from './budget-comparison.controller';
import { BudgetCashflowService } from './budget-cashflow.service';
import { BudgetPlanningService } from './budget-planning.service';
import { BudgetPlanningController } from './budget-planning.controller';
import { BudgetCampaignsService } from './budget-campaigns.service';
import { BudgetCampaignsController } from './budget-campaigns.controller';
import { BudgetSalesPlanService } from './budget-sales-plan.service';
import { BudgetSalesComparisonService } from './budget-sales-comparison.service';
import { BudgetSalesIndicatorsService } from './budget-sales-indicators.service';
import { BudgetSalesController } from './budget-sales.controller';
import { BudgetExpensePlanService } from './budget-expense-plan.service';
import { BudgetExpenseController } from './budget-expense.controller';
import { BudgetMaterializeService } from './budget-materialize.service';
import { SelloutRollupService } from './sellout-rollup.service';
import { CashflowForecastSnapshotService } from './cashflow-forecast-snapshot.service';
import { CashCycleService } from './cash-cycle.service';
import { PendingApprovalsService } from './pending-approvals.service';
import { PresupuestoDireccionService } from './presupuesto-direccion.service';
import { BudgetAutopilotService } from './budget-autopilot.service';
import { BudgetGenerationService } from './budget-generation.service';
import { BudgetIncomeForecastService } from './budget-income-forecast.service';
import { BudgetIncomeForecastController } from './budget-income-forecast.controller';
import { IncomeForecastVersionsService } from './income-forecast-versions.service';

/**
 * Fase PU — Presupuestos (ADR-066). Sistema de presupuestos: motor de egresos (PU.1, ledger de 5
 * estados) + presupuesto vs real (PU.2, comparación contra `analytics.sales_daily` del ODS) + flujo
 * de efectivo previsto (PU.3, cartera CXC − obligaciones sobre saldo bancario CB) + planeación
 * avanzada (PU.4, escenarios/copia/comparación/import idempotente/proyección de cierre) + Marketing
 * (PU.5, catálogo de campañas + aportaciones + evaluación honesta).
 * Separado del `FinancePaymentCalendarModule` (Fase TP) a propósito: aquel es el ALIMENTADOR del
 * calendario; éste es el sistema de presupuestos. Comparten el schema `budget.*` pero no el módulo.
 */
@Module({
  // ⛔ EL ORDEN DE ESTA LISTA ES EL ORDEN EN QUE EXPRESS PRUEBA LAS RUTAS. `BudgetComparisonController`
  // va ANTES que `BudgetLinesController`: aquél declara `GET budgets/direccion` y éste
  // `GET budgets/:id`. Al revés, `direccion` entraba como id → `invalid input syntax for type
  // uuid: "direccion"` → 500, y la vista Dirección de `/presupuesto` nunca abrió en prod desde
  // `[TES.21]` (medido 2026-11-20, `[PU.15]`). Lo vigila `finance-budget.rutas.spec.ts`.
  controllers: [BudgetIncomeForecastController, BudgetComparisonController, BudgetLinesController, BudgetPlanningController, BudgetCampaignsController, BudgetSalesController, BudgetExpenseController],
  providers: [BudgetIncomeForecastService, IncomeForecastVersionsService, BudgetGenerationService, BudgetAutopilotService, BudgetLinesService, BudgetComparisonService, BudgetResultService, BudgetCashflowService, BudgetPlanningService, BudgetCampaignsService, BudgetSalesPlanService, BudgetSalesComparisonService, BudgetSalesIndicatorsService, BudgetExpensePlanService, BudgetMaterializeService, SelloutRollupService, CashflowForecastSnapshotService, CashCycleService, PendingApprovalsService, PresupuestoDireccionService],
  exports: [BudgetGenerationService, BudgetAutopilotService, BudgetLinesService, BudgetComparisonService, BudgetResultService, BudgetCashflowService, BudgetPlanningService, BudgetCampaignsService, BudgetSalesPlanService, BudgetSalesComparisonService, BudgetSalesIndicatorsService, BudgetExpensePlanService, BudgetMaterializeService, SelloutRollupService, CashflowForecastSnapshotService, CashCycleService, PendingApprovalsService, PresupuestoDireccionService],
})
export class FinanceBudgetModule {}
