import { Module } from '@nestjs/common';
import { CreditorStatementsService } from './creditor-statements.service';
import { CreditorStatementsController } from './creditor-statements.controller';
import { NotasSatController } from './notas-sat.controller';
import { NotasSatService } from './notas-sat.service';

/**
 * `[ECA.1]` Estado de cuenta de acreedores. Read-only sobre `kepler_ods.kdxe/kdxf/kdxd/kdmm`
 * (derive-no-copy). TenantKnexService viene del core global.
 * `[ECA.10]` Notas del SAT que Kepler no descontó: lectura derivada + la marca HITL (`finance.sat_credit_note_reviews`).
 */
@Module({
  controllers: [CreditorStatementsController, NotasSatController],
  providers: [CreditorStatementsService, NotasSatService],
  exports: [CreditorStatementsService],
})
export class FinanceCreditorStatementsModule {}
