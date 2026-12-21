import { Global, Module } from '@nestjs/common';
import { COMMISSION_EXPENSE_REQUEST_PORT } from '@megadulces/contracts';
import { CommissionExpenseRequestAdapter, FinanceExpenseProofsModule } from '@megadulces/finance';

/**
 * `[RD.C2.8]` — Liga la puerta por la que Comisiones (libs/commercial) pide y firma sus solicitudes de gasto con
 * Finanzas (`CommissionExpenseRequestAdapter`). @Global() para que el token resuelva sin que commercial importe
 * finance. Único lugar que conoce ambos lados.
 *
 * Sin este módulo, autorizar la catorcena sigue funcionando: las solicitudes quedan «falló» con el motivo
 * (la inyección es @Optional) y Prevención las teclea.
 */
@Global()
@Module({
  imports: [FinanceExpenseProofsModule],
  providers: [{ provide: COMMISSION_EXPENSE_REQUEST_PORT, useExisting: CommissionExpenseRequestAdapter }],
  exports: [COMMISSION_EXPENSE_REQUEST_PORT],
})
export class CommissionExpenseRequestBindingModule {}
