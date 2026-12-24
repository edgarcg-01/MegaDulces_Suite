import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { CloudinaryModule, AiProductMatcherModule, requireJwtSecret, jwtVerifyOptions, PgListenService } from '@megadulces/platform-core';
import { ExpenseProofsService } from './expense-proofs.service';
import { ExpenseProofsController } from './expense-proofs.controller';
import { ExpenseProofsGateway } from './expense-proofs.gateway';
import { ExpenseCaptureLinksService } from './expense-capture-links.service';
import { ExpenseCaptureLinksController } from './expense-capture-links.controller';
import { ExpenseCapturePublicController } from './expense-capture-public.controller';
import { CierreKeplerService } from './cierre-kepler.service';
import { KeplerAutorizacionGastoAdapter } from './autorizacion-kepler/kepler-autorizacion-gasto.adapter';
import { AutorizacionKeplerLecturaService } from './autorizacion-kepler/autorizacion-kepler-lectura.service';
import { AutorizacionKeplerController } from './autorizacion-kepler/autorizacion-kepler.controller';
import { KeplerSolicitudGastoSinkAdapter } from './solicitud-kepler/kepler-solicitud-gasto-sink.adapter';
import { SolicitudGastoService } from './solicitud-kepler/solicitud-gasto.service';
import { CommissionExpenseRequestAdapter } from './commission-expense-request.adapter';
import { SolicitudGastoController } from './solicitud-kepler/solicitud-gasto.controller';
import { SolicitudPorEventoService } from './solicitud-kepler/solicitud-por-evento.service';
import { CancelacionSolicitudService } from './solicitud-kepler/cancelacion-solicitud.service';
import { CancelacionSolicitudController } from './solicitud-kepler/cancelacion-solicitud.controller';
import { FacturasSatService } from './solicitud-kepler/facturas-sat.service';
import { FacturasSatController } from './solicitud-kepler/facturas-sat.controller';
import { KeplerGastoSinkAdapter } from './comprobacion-kepler/kepler-gasto-sink.adapter';
import { ComprobacionGastoService } from './comprobacion-kepler/comprobacion-gasto.service';
import { KeplerGastoCancelacionAdapter } from './comprobacion-kepler/kepler-gasto-cancelacion.adapter';
import { GastosPorPagarService } from './gastos-por-pagar.service';
import { GastosPorPagarController } from './gastos-por-pagar.controller';
import { PagoDeGastoEnEfectivoService } from './pago-de-gasto.service';
import { FinancePaymentCalendarModule } from '../payment-calendar/finance-payment-calendar.module';

/**
 * GX.7 — Comprobación de gasto (captura del comprobante fiscal en plataforma,
 * reemplaza el Google Form). Sube a Cloudinary + guarda en `finance.expense_proofs`.
 */
@Module({
  imports: [
    CloudinaryModule,
    AiProductMatcherModule,
    // `[PGP.254]` Por `KeplerPagoSinkAdapter`: el pago del gasto de caja chica se escribe con EL MISMO
    // escritor del pago a proveedor, no con una copia (una segunda instancia abriría su propio pozo de
    // conexiones a cada Kepler de sucursal). El calendario no importa este módulo: no hay ciclo.
    FinancePaymentCalendarModule,
    // JwtModule local para el handshake del gateway (mismo default que las otras gateways de Finanzas).
    JwtModule.register({
      secret: requireJwtSecret(),
      signOptions: { expiresIn: (process.env.JWT_EXPIRES_IN || '12h') as any, algorithm: 'HS256' },
      verifyOptions: jwtVerifyOptions,
    }),
  ],
  // `[PGP.79]` AutorizacionKeplerController: la solicitud de Kepler de los vales que la pantalla ya tiene.
  // `[PGP.122]` SolicitudGastoController: la solicitud de gasto nace en la Suite (ruta propia).
  // `[PGP.122]` S.13 FacturasSatController: la bandeja de facturas del SAT por registrar (debajo de la de la solicitud).
  // `[PGP.122.23]` CancelacionSolicitudController: cancelar la solicitud desde «Mis gastos» (sin firmar, sola; firmada, autorizada).
  controllers: [ExpenseProofsController, ExpenseCaptureLinksController, ExpenseCapturePublicController, AutorizacionKeplerController, SolicitudGastoController, FacturasSatController, GastosPorPagarController,
    CancelacionSolicitudController],
  // `[GX.85]` CierreKeplerService: cierra el vale cuando Kepler lo aplica (F).
  // `[PGP.79]` KeplerAutorizacionGastoAdapter: firmar autoriza la solicitud en Kepler (apagado por default).
  // `[PGP.122]` KeplerSolicitudGastoSinkAdapter + SolicitudGastoService: firmar ESCRIBE en Kepler la solicitud
  // nacida en la Suite (apagado por default: bandera, plantilla por servidor, interruptor y GRANT).
  // `[PGP.123]` KeplerGastoSinkAdapter + ComprobacionGastoService: validar el vale COMPRUEBA su gasto en Kepler (X-A-10
  // con su póliza; apagado por default: bandera, interruptor y GRANT; DG7 se retiró con G.1).
  // `[PGP.122]` R1 por evento: SolicitudPorEventoService escucha `solicitud_gasto_kepler` (sólo en el worker).
  // PgListenService NO es global: cada módulo que escucha lo provee (como CarteraPorEventoService).
  // `[PGP.265]` KeplerGastoCancelacionAdapter: autorizar la cancelación de una solicitud con su gasto vivo cancela en
  // Kepler el gasto y la solicitud (apagado por default: bandera, conexión, interruptor `cancelacion_gasto` y GRANT).
  providers: [ExpenseProofsService, ExpenseProofsGateway, ExpenseCaptureLinksService, CierreKeplerService, KeplerAutorizacionGastoAdapter, AutorizacionKeplerLecturaService,
    KeplerSolicitudGastoSinkAdapter, SolicitudGastoService, FacturasSatService, KeplerGastoSinkAdapter, ComprobacionGastoService,
    PgListenService, SolicitudPorEventoService, GastosPorPagarService, PagoDeGastoEnEfectivoService, CancelacionSolicitudService, KeplerGastoCancelacionAdapter,
    // `[RD.C2.8]` La puerta por la que Comisiones pide y firma sus solicitudes (el enlace vive en apps/api/src/composition).
    CommissionExpenseRequestAdapter],
  // `[CB.62.4]` Los dos escritores de Kepler se EXPORTAN para que las comisiones de la terminal (Bancos) los
  // encadenen en vez de inventar un tercero: una segunda instancia abriría su propio pozo de conexiones a cada
  // Kepler de sucursal.
  exports: [ExpenseProofsService, ExpenseCaptureLinksService, KeplerSolicitudGastoSinkAdapter, KeplerGastoSinkAdapter, CommissionExpenseRequestAdapter],
})
export class FinanceExpenseProofsModule {}
