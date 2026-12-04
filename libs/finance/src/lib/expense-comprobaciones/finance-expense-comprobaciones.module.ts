import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { CloudinaryModule, AiProductMatcherModule, ScopeModule, requireJwtSecret, jwtVerifyOptions } from '@megadulces/platform-core';
import { ExpenseComprobacionesService } from './expense-comprobaciones.service';
import { ExpenseComprobacionesController } from './expense-comprobaciones.controller';
import { ComprobacionGastosGateway } from './comprobacion-gastos.gateway';

/**
 * GX.8 — Comprobación de Gastos (2ª etapa del ciclo). Captura la comprobación de un
 * gasto de Kepler (XA1001) + su archivo. Reusa `CloudinaryModule` (adjunto img/PDF).
 * Lee los gastos del espejo `analytics.expense_documents`; NO escribe a Kepler.
 * Gateway WS (Fase 2) avisa al autorizador cuando entra/cambia una captura.
 */
@Module({
  imports: [
    CloudinaryModule,
    AiProductMatcherModule,
    // `[GZ.3]` El alcance por sucursal (ADR-050). `ScopeModule` es `@Global()` y ya vive en
    // `app.module`, así que esto no cambia el arranque de la app: va explícito para que un
    // spec que monte SÓLO este módulo tenga el proveedor y no falle por un global ausente.
    ScopeModule,
    // JwtModule local para el handshake del gateway (mismo default que las otras gateways de Finanzas).
    JwtModule.register({
      secret: requireJwtSecret(),
      signOptions: { expiresIn: (process.env.JWT_EXPIRES_IN || '12h') as any, algorithm: 'HS256' },
      verifyOptions: jwtVerifyOptions,
    }),
  ],
  controllers: [ExpenseComprobacionesController],
  providers: [ExpenseComprobacionesService, ComprobacionGastosGateway],
  exports: [ExpenseComprobacionesService],
})
export class FinanceExpenseComprobacionesModule {}
