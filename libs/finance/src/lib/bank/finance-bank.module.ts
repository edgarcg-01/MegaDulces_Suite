import { Module } from '@nestjs/common';
import { FinanceBankService } from './finance-bank.service';
import { FinanceBankController } from './finance-bank.controller';
import { SheetSyncService } from './sheet-sync.service';
import { BancosRealtimeModule } from './bancos-realtime.module';
import { FinanceJobsModule } from '../jobs/finance-jobs.module';
import { CajaRealtimeModule } from '../caja/caja-realtime.module';
import { BankReconPorAvisoService } from './bank-recon-aviso.service';
import { EstadoDeCuentaService } from './estado-de-cuenta/estado-de-cuenta.service';
import { EstadoDeCuentaController } from './estado-de-cuenta/estado-de-cuenta.controller';
import { ComisionesKeplerService } from './comisiones-kepler/comisiones-kepler.service';
import { ComisionesKeplerController } from './comisiones-kepler/comisiones-kepler.controller';
import { ComisionesKeplerEscritorService } from './comisiones-kepler/comisiones-kepler.escritor.service';
import { FinanceExpenseProofsModule } from '../expense-proofs/finance-expense-proofs.module';
import { FinancePaymentCalendarModule } from '../payment-calendar/finance-payment-calendar.module';
import { KeplerTraspasoSinkAdapter } from './traspasos-entre-cuentas/kepler-traspaso-sink.adapter';
import { TraspasosKeplerService } from './traspasos-entre-cuentas/traspasos-kepler.service';
import { TraspasosKeplerAvisoService } from './traspasos-entre-cuentas/traspasos-kepler.aviso.service';
import { TraspasosKeplerController } from './traspasos-entre-cuentas/traspasos-kepler.controller';
import { FinanceCollectionDepositsModule } from '../collection-deposits/finance-collection-deposits.module';
import { CobrosTerminalKeplerService } from './depositos-terminal/cobros-terminal-kepler.service';
import { CobrosTerminalKeplerAvisoService } from './depositos-terminal/cobros-terminal-kepler.aviso.service';
import { CobrosTerminalKeplerController } from './depositos-terminal/cobros-terminal-kepler.controller';
import { CobrosClientesService } from './cobros-clientes/cobros-clientes.service';
import { CobroClienteKeplerAdapter } from './cobros-clientes/registrar-cobro.kepler';
import { CobrosClientesSinClicAvisoService } from './cobros-clientes/cobros-clientes-sin-clic.aviso.service';
import { CobrosClientesController } from './cobros-clientes/cobros-clientes.controller';
import { EfectivoTiendaService } from './efectivo-tienda/efectivo-tienda.service';
import { EfectivoTiendaController } from './efectivo-tienda/efectivo-tienda.controller';
import { DepositosPorIdentificarService } from './depositos-por-identificar/depositos-por-identificar.service';
import { DepositosPorIdentificarController } from './depositos-por-identificar/depositos-por-identificar.controller';
import { ComprasTarjetaService } from './compras-tarjeta/compras-tarjeta.service';
import { ComprasTarjetaEscritorService } from './compras-tarjeta/compras-tarjeta.escritor.service';
import { ComprasTarjetaAvisoService } from './compras-tarjeta/compras-tarjeta.aviso.service';
import { ComprasTarjetaController } from './compras-tarjeta/compras-tarjeta.controller';
import { TarjetasEmpresaService } from './compras-tarjeta/tarjetas-empresa.service';
import { TarjetasEmpresaController } from './compras-tarjeta/tarjetas-empresa.controller';

/**
 * CB.2 — Conciliación bancaria (ADR-033). Tablero de bancos sobre `finance.bank_*`:
 * cuentas, catálogo de categorías, estados de cuenta, movimientos y CONCENTRADO,
 * más reclasificación. TenantKnexService/TenantContextService son globales
 * (platform-core) → no requiere imports extra.
 *
 * CB.23 — SheetSyncService: sync del workbook maestro (Google Sheet) vía export
 * público (cron @3min + botón). Usa el @Cron de @nestjs/schedule (ScheduleModule
 * está en el root del API).
 *
 * CB.53 — BankReconPorAvisoService: la conciliación corre al llegar el dato (oyente de
 * `caja_fuente`), no por reloj. Se registra acá, pero **sólo escucha en el worker**
 * (`WORKER=true`): en los pods de `api` se queda inerte y lo dice en el log.
 *
 * CB.58 — EstadoDeCuentaService/Controller: subir el estado de cuenta descargado de la banca
 * (revisar → confirmar) a `finance.bank_statement_files/lines`. Sólo pide los dos globales de
 * platform-core (`TenantKnexService`, `TenantContextService`).
 *
 * CB.62 — ComisionesKeplerService/Controller: la propuesta de las comisiones de la terminal que irían a
 * Kepler (sólo lectura). Mismos dos globales.
 *
 * CB.62.4 — ComisionesKeplerEscritorService: **escribe** esas comisiones en Kepler. ⛔ No escribe él: encadena
 * los tres escritores que ya existen y ya se probaron contra el Kepler vivo, así que necesita que sus módulos
 * **exporten** sus adaptadores y se importen acá: `FinanceExpenseProofsModule` (la solicitud `X-A-15` de
 * `[PGP.122]` y el gasto `X-A-10` de `[PGP.123]`) y `FinancePaymentCalendarModule` (el pago `X-D-26` de
 * `[PGP.106]`). ⚠️ **Se importan los módulos, no se declaran los adaptadores en `providers`**: declararlos acá
 * compila igual y crea una SEGUNDA instancia con su propio pozo de conexiones contra cada Kepler de sucursal —
 * el mismo error de forma que el de `CajaRealtimeModule` de abajo. Ninguno de los dos importa a éste: no hay
 * ciclo (verificado el 2026-11-26; el único que importa `FinanceBankModule` es `FinanceMaatModule`).
 *
 * CB.96 — Los traspasos entre cuentas propias (`traspasos-entre-cuentas/`): el escritor del `N-A-26` es de ESTE módulo
 * (nadie más lo usa: una sola instancia, un solo pozo de conexiones a Kepler 00), su servicio, su controlador y el oyente
 * del worker que lo escribe solo con cada carga del banco (`bancos_movimientos`, por el mismo `PgListenService`).
 *
 * CB.103.1 — Los cobros de terminal (`depositos-terminal/`): su servicio, su lectura y el oyente del worker que los
 * escribe solos con cada carga del banco. El escritor (`KeplerCobroSinkAdapter`) es el de `[CC.33]` y vive en
 * `FinanceCollectionDepositsModule`, que lo exporta: **se importa el módulo, no se declara el adaptador**, por la misma
 * razón que los escritores de CB.62.4 (una segunda instancia = un segundo pozo de conexiones a cada Kepler). Sin ciclo:
 * `FinanceCollectionDepositsModule` no importa nada de Bancos (verificado el 2026-12-06).
 *
 * ⛔ **`CajaRealtimeModule` se importa por `PgListenService`, y NO se provee acá.** No es global:
 * lo exporta ese módulo a propósito —*«para que el autollenado se cuelgue del MISMO canal con la
 * MISMA conexión»* (`[CG.197]`)—. Declararlo en los `providers` de este módulo compila igual y
 * abre una **segunda conexión `LISTEN`** contra prod para escuchar exactamente el mismo aviso.
 * ⚠️ Olvidarlo tampoco falla al compilar: **tira el arranque de Nest** con
 * `UnknownDependenciesException`, que es lo que pasó el 2026-10-21 (el typecheck estaba limpio).
 */
@Module({
  imports: [BancosRealtimeModule, FinanceJobsModule, CajaRealtimeModule, FinanceExpenseProofsModule, FinancePaymentCalendarModule, FinanceCollectionDepositsModule],
  controllers: [FinanceBankController, EstadoDeCuentaController, ComisionesKeplerController, TraspasosKeplerController, CobrosTerminalKeplerController, CobrosClientesController, ComprasTarjetaController, TarjetasEmpresaController, EfectivoTiendaController, DepositosPorIdentificarController],
  providers: [
    FinanceBankService, SheetSyncService, BankReconPorAvisoService, EstadoDeCuentaService, ComisionesKeplerService, ComisionesKeplerEscritorService,
    KeplerTraspasoSinkAdapter, TraspasosKeplerService, TraspasosKeplerAvisoService,
    CobrosTerminalKeplerService, CobrosTerminalKeplerAvisoService,
    // [CAU.1.4] Los cobros de clientes que el banco prueba, en sombra; [CAU.1.3] y el alta de uno en Kepler, con su
    // adaptador propio (una conexión por clic, sin pozo: no es el de terminal).
    CobrosClientesService, CobroClienteKeplerAdapter,
    // [CAU.1.7] El oyente del worker que registra sin clic (al subir el estado de cuenta), apagado por sucursal.
    CobrosClientesSinClicAvisoService,
    // [CB.132.1] El efectivo de las tiendas, leído por su llave (sólo lee; pide dos globales).
    EfectivoTiendaService,
    // [CSU.51] De quién es cada depósito: lee y guarda lo que contesta una persona (dos globales; nada de Kepler).
    DepositosPorIdentificarService,
    // [CB.112] Las compras con tarjeta: leer y confirmar (dos globales), escribir (los tres escritores de los módulos
    // importados, como comisiones) y el oyente del worker (carga del banco + confirmación).
    ComprasTarjetaService, ComprasTarjetaEscritorService, ComprasTarjetaAvisoService,
    // [CB.118] Qué tarjeta es cada una, de qué sucursal y quién la trae (dos globales; no escribe en Kepler).
    TarjetasEmpresaService,
  ],
  exports: [FinanceBankService],
})
export class FinanceBankModule {}
