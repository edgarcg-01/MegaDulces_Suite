import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PgListenService } from '@megadulces/platform-core';
import { FinanceBankModule } from './finance-bank.module';
import { BankReconPorAvisoService } from './bank-recon-aviso.service';
import { CANAL_FUENTE_KEPLER } from '../goods-receipt-proofs/entradas-por-aviso';
import { CANAL_CAJA } from '../caja/caja-realtime.service';
import { CANAL_BANCOS } from './aviso-bancos';
import { EstadoDeCuentaService } from './estado-de-cuenta/estado-de-cuenta.service';
import { EstadoDeCuentaController } from './estado-de-cuenta/estado-de-cuenta.controller';
import { ComisionesKeplerService } from './comisiones-kepler/comisiones-kepler.service';
import { ComisionesKeplerController } from './comisiones-kepler/comisiones-kepler.controller';
import { ComisionesKeplerEscritorService } from './comisiones-kepler/comisiones-kepler.escritor.service';
import { KeplerSolicitudGastoSinkAdapter } from '../expense-proofs/solicitud-kepler/kepler-solicitud-gasto-sink.adapter';
import { KeplerGastoSinkAdapter } from '../expense-proofs/comprobacion-kepler/kepler-gasto-sink.adapter';
import { KeplerPagoSinkAdapter } from '../payment-calendar/kepler-pago/kepler-pago-sink.adapter';
import { BancosRealtimeModule } from './bancos-realtime.module';
import { KeplerTraspasoSinkAdapter } from './traspasos-entre-cuentas/kepler-traspaso-sink.adapter';
import { TraspasosKeplerService } from './traspasos-entre-cuentas/traspasos-kepler.service';
import { TraspasosKeplerAvisoService } from './traspasos-entre-cuentas/traspasos-kepler.aviso.service';
import { TraspasosKeplerController } from './traspasos-entre-cuentas/traspasos-kepler.controller';
import { CobrosTerminalKeplerService } from './depositos-terminal/cobros-terminal-kepler.service';
import { CobrosTerminalKeplerAvisoService } from './depositos-terminal/cobros-terminal-kepler.aviso.service';
import { CobrosTerminalKeplerController } from './depositos-terminal/cobros-terminal-kepler.controller';
import { KeplerCobroSinkAdapter } from '../customer-ledger/kepler-cobro-sink.adapter';
import { FinanceCollectionDepositsModule } from '../collection-deposits/finance-collection-deposits.module';
import { ComprasTarjetaService } from './compras-tarjeta/compras-tarjeta.service';
import { ComprasTarjetaEscritorService } from './compras-tarjeta/compras-tarjeta.escritor.service';
import { ComprasTarjetaAvisoService } from './compras-tarjeta/compras-tarjeta.aviso.service';
import { ComprasTarjetaController } from './compras-tarjeta/compras-tarjeta.controller';
import { CANAL_COMPRAS_TARJETA } from './compras-tarjeta/compras-tarjeta.motor';

/**
 * `[CB.53.1]` — **Que compile no es que arranque.**
 *
 * El 2026-10-21, `BankReconPorAvisoService` entró con el typecheck en VERDE (*«No typescript
 * errors found»*) y tiró el arranque de Nest:
 *
 *     UnknownDependenciesException: Nest can't resolve dependencies of the
 *     BankReconPorAvisoService (KNEX_NEW_DB, TenantContextService, ?, FinanceBankService).
 *     Please make sure that the argument PgListenService at index [2] is available.
 *
 * `PgListenService` **no es global**: lo exporta `CajaRealtimeModule` a propósito, para que todos
 * los oyentes compartan la misma conexión `LISTEN` (`[CG.197]`). Faltaba importarlo. El
 * compilador no puede verlo —la inyección se resuelve en runtime— y es la misma familia del
 * incidente de arranque de #414, que tiró la API en producción con el CI en verde.
 *
 * ── Por qué este candado lee METADATA y no levanta el contenedor ────────────────────────────
 * El primer intento fue `Test.createTestingModule({ imports: [FinanceBankModule] }).compile()`.
 * No sirve acá: `FinanceBankService` depende de la infraestructura **global** de la app
 * (`TenantKnexService`, el sink de hallazgos…), que en un test aislado no existe, así que
 * `compile()` falla por algo que en producción está resuelto — un rojo que no es el defecto.
 * Mockear esos globales obligaría a mockear también `PgListenService`, y entonces el candado
 * dejaría de ver justo lo que vino a ver.
 *
 * Lo que sí es comprobable sin app: **que el proveedor que el servicio pide esté realmente al
 * alcance del módulo** — provisto por él o exportado por alguno de sus imports. Eso es el grafo
 * de Nest leído de sus decoradores, no un regex sobre el texto.
 *
 * ⚠️ Lo que este candado NO prueba: que el oyente reciba avisos, que `runMatch` concilie bien, ni
 * que `WORKER=true` esté puesto en el pod correcto.
 */


const meta = <T>(clave: string, objetivo: unknown): T[] =>
  (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];

/** Lo que el módulo tiene al alcance: lo que provee + lo que exportan sus imports. */
function alcanceDe(modulo: unknown): Set<unknown> {
  const out = new Set<unknown>(meta<unknown>('providers', modulo));
  for (const imp of meta<unknown>('imports', modulo)) {
    for (const exp of meta<unknown>('exports', imp)) out.add(exp);
  }
  return out;
}

describe('[CB.53.1] el grafo de FinanceBankModule cierra', () => {
  /**
   * ⛔ Acá NO se lee `design:paramtypes`, aunque sería lo natural: **vitest transpila sin
   * `emitDecoratorMetadata`**, así que esa clave llega VACÍA y el test pasaría (o fallaría) por
   * la configuración del runner, no por el código. Medido al escribir este candado: el primer
   * intento falló con `expected [] to include [Function PgListenService]`.
   *
   * Lo que sí se puede afirmar sin esa metadata: cuántas dependencias toma el constructor, y que
   * la tercera es la que escucha (lo ejerce el bloque de abajo, que construye el servicio y
   * comprueba quién recibe `escuchar`).
   *
   * ⭐ **Pasó de 4 a 5 el 2026-12-03** (`[CB.62.20]`: el oyente también escribe las comisiones
   * listas en Kepler al llegar el dato). El candado hizo su trabajo —falló y obligó a mirar—, que
   * es para lo que existe: no prohíbe cambiar la firma, exige que el cambio sea consciente. La
   * quinta es `ComisionesKeplerEscritorService`, que **el mismo `FinanceBankModule` provee** (la
   * prueba de abajo recorre su alcance); si no lo hiciera, la API arrancaría rota con el CI en
   * verde, que es exactamente el #414.
   */
  it('el constructor del oyente sigue tomando sus CINCO dependencias', () => {
    expect(BankReconPorAvisoService.length).toBe(5);
  });

  it('⛔ y la quinta, el escritor de comisiones, la provee este mismo módulo (#414)', () => {
    expect(meta<unknown>('providers', FinanceBankModule)).toContain(ComisionesKeplerEscritorService);
  });

  it('⛔ y el módulo tiene PgListenService al alcance: lo exporta uno de sus imports', () => {
    expect(alcanceDe(FinanceBankModule).has(PgListenService)).toBe(true);
  });

  it('NO lo provee por su cuenta: eso abriría una segunda conexión LISTEN contra prod', () => {
    expect(meta<unknown>('providers', FinanceBankModule)).not.toContain(PgListenService);
  });

  it('el oyente está entre los providers del módulo (si no, no se instancia y nadie escucha)', () => {
    expect(meta<unknown>('providers', FinanceBankModule)).toContain(BankReconPorAvisoService);
  });

  it('PRUEBA NEGATIVA: sin el import que lo exporta, la comprobación se pone roja', () => {
    // Sin decorador: un decorador DENTRO del spec no se transforma y Node lo rechaza al cargar el archivo
    // («SyntaxError: Invalid or unexpected token»: las pruebas no corrían). Es la misma metadata que pondría.
    class ModuloSinElImport {}
    Reflect.defineMetadata('providers', [BankReconPorAvisoService], ModuloSinElImport);
    Reflect.defineMetadata('imports', [], ModuloSinElImport);
    expect(alcanceDe(ModuloSinElImport).has(PgListenService)).toBe(false);
  });
});

describe('[CB.53.1] sólo el worker se suscribe', () => {
  const conWorker = async (valor: string, fn: (escuchar: ReturnType<typeof vi.fn>) => void) => {
    const anterior = process.env.WORKER;
    process.env.WORKER = valor;
    try {
      const escuchar = vi.fn().mockReturnValue(() => undefined);
      const svc = new BankReconPorAvisoService({} as never, {} as never, { escuchar } as never, {} as never, {} as never);
      svc.onModuleInit();
      fn(escuchar);
      svc.onModuleDestroy();
    } finally {
      if (anterior === undefined) delete process.env.WORKER; else process.env.WORKER = anterior;
    }
  };

  it('fuera del worker no se suscribe, y no revienta por eso', async () => {
    await conWorker('false', (escuchar) => expect(escuchar).not.toHaveBeenCalled());
  });

  it('en el worker se suscribe UNA vez a cada lado: los documentos de Kepler y, desde CB.60b, Bancos', async () => {
    await conWorker('true', (escuchar) => {
      expect(escuchar.mock.calls.map((c) => c[0])).toEqual([CANAL_FUENTE_KEPLER, CANAL_BANCOS]);
    });
  });

  it('[negativa] NO escucha caja_movimientos: ese aviso sólo suena por cuentas de EFECTIVO (cero corridas en prod, 2026-11-11)', async () => {
    await conWorker('true', (escuchar) => {
      expect(escuchar.mock.calls.map((c) => c[0])).not.toContain(CANAL_CAJA);
    });
  });
});

/**
 * `[CB.58]` — El estado de cuenta de la banca vive en su PROPIO controlador para no tocar la firma
 * inyectada de `FinanceBankController` (#414). Lo que se puede afirmar sin `design:paramtypes`
 * (ver arriba por qué vitest no la emite): que los dos están registrados —si no, Nest no los
 * instancia y la ruta da 404 con el CI en verde— y que el servicio sigue pidiendo sólo dos
 * dependencias, los globales de platform-core que `FinanceBankService` ya resuelve en este módulo.
 */
describe('[CB.58] el estado de cuenta de la banca está registrado en el módulo', () => {
  it('el servicio está entre los providers y el controlador entre los controllers', () => {
    expect(meta<unknown>('providers', FinanceBankModule)).toContain(EstadoDeCuentaService);
    expect(meta<unknown>('controllers', FinanceBankModule)).toContain(EstadoDeCuentaController);
  });

  it('el servicio pide dos dependencias y el controlador una (si cambian, revisar el arranque)', () => {
    expect(EstadoDeCuentaService.length).toBe(2);
    expect(EstadoDeCuentaController.length).toBe(1);
  });

  it('PRUEBA NEGATIVA: un módulo sin el servicio no lo tiene al alcance', () => {
    // Sin decorador, igual que la prueba negativa de [CB.53.1]: un decorador DENTRO del spec no se
    // transforma y Node rechaza el archivo entero (SyntaxError, 0 pruebas). Es la misma metadata.
    class SinServicio {}
    Reflect.defineMetadata('providers', [], SinServicio);
    Reflect.defineMetadata('imports', [], SinServicio);
    expect(alcanceDe(SinServicio).has(EstadoDeCuentaService)).toBe(false);
  });
});

/** `[CB.62]` La propuesta de comisiones a Kepler: mismo candado que `[CB.58]` (registrada y con dos globales). */
describe('[CB.62] la propuesta de comisiones a Kepler está registrada en el módulo', () => {
  it('el servicio está entre los providers y el controlador entre los controllers', () => {
    expect(meta<unknown>('providers', FinanceBankModule)).toContain(ComisionesKeplerService);
    expect(meta<unknown>('controllers', FinanceBankModule)).toContain(ComisionesKeplerController);
  });

  it('el servicio pide dos dependencias y el controlador UNA (si cambian, revisar el arranque)', () => {
    expect(ComisionesKeplerService.length).toBe(2);
    // ⭐ `[CB.62.41]` (D6, Edgar 2026-12-07): el controlador **perdió el escritor** y volvió a una sola
    // dependencia, porque se retiraron los dos endpoints que escribían en Kepler (`POST generar` y
    // `POST terminar-finanzas`). ⛔ Si este número vuelve a 2, alguien le devolvió una puerta de escritura
    // a una pantalla donde Finanzas sólo observa (D3) — y eso se decide con Edgar, no en un refactor.
    expect(ComisionesKeplerController.length).toBe(1);
  });

  /**
   * ⛔⛔ `[CB.62.41]` **La prueba de que la capacidad se retiró, no se escondió.** Un botón quitado del
   * template con el endpoint vivo detrás no es «Finanzas sólo observa»: es la misma capacidad a un `curl`
   * de distancia, y se vuelve a encender el día que alguien tenga prisa. Esto mira el controlador real.
   */
  it('⛔ el controlador de comisiones NO expone ningún método que escriba', () => {
    const fuente = readFileSync(
      join(__dirname, 'comisiones-kepler', 'comisiones-kepler.controller.ts'), 'utf8');
    for (const verbo of ['@Post(', '@Put(', '@Patch(', '@Delete(']) {
      expect(fuente, `el controlador de comisiones volvió a traer ${verbo}`).not.toContain(verbo);
    }
    expect(fuente).toContain('@Get()');
  });

  it('PRUEBA NEGATIVA: un módulo sin el controlador no lo registra (la ruta daría 404 con el CI en verde)', () => {
    class SinControlador {}
    Reflect.defineMetadata('controllers', [EstadoDeCuentaController], SinControlador);
    expect(meta<unknown>('controllers', SinControlador)).not.toContain(ComisionesKeplerController);
  });
});

/**
 * `[CB.62.4]` **El escritor de comisiones pide SEIS cosas y tres no son globales.** Los tres adaptadores que
 * encadena (`[PGP.122]`, `[PGP.123]`, `[PGP.106]`) viven en otros módulos: si esos módulos no los EXPORTAN, o
 * si éste no los importa, el typecheck sigue en verde y Nest tira la API al arrancar
 * (`UnknownDependenciesException`) — la misma familia de #414 y del incidente del 2026-10-21.
 */
describe('[CB.62.4] el escritor de comisiones puede resolver sus tres escritores', () => {
  it('está entre los providers del módulo', () => {
    expect(meta<unknown>('providers', FinanceBankModule)).toContain(ComisionesKeplerEscritorService);
  });

  it('pide seis dependencias (si cambia, revisar el arranque)', () => {
    expect(ComisionesKeplerEscritorService.length).toBe(6);
  });

  it('los tres adaptadores de Kepler están al alcance del módulo', () => {
    const alcance = alcanceDe(FinanceBankModule);
    expect(alcance.has(KeplerSolicitudGastoSinkAdapter)).toBe(true);
    expect(alcance.has(KeplerGastoSinkAdapter)).toBe(true);
    expect(alcance.has(KeplerPagoSinkAdapter)).toBe(true);
  });

  it('PRUEBA NEGATIVA: sin importar los dos módulos, los tres adaptadores NO están al alcance (la API no arrancaría)', () => {
    class SinLosImports {}
    Reflect.defineMetadata('imports', [BancosRealtimeModule], SinLosImports);
    Reflect.defineMetadata('providers', meta<unknown>('providers', FinanceBankModule), SinLosImports);
    const alcance = alcanceDe(SinLosImports);
    expect(alcance.has(KeplerSolicitudGastoSinkAdapter)).toBe(false);
    expect(alcance.has(KeplerGastoSinkAdapter)).toBe(false);
    expect(alcance.has(KeplerPagoSinkAdapter)).toBe(false);
  });

  it('PRUEBA NEGATIVA: si los módulos dejan de EXPORTARLOS, tampoco (exportar no es proveer)', () => {
    class ExpenseProofsSinExports {}
    Reflect.defineMetadata('exports', [], ExpenseProofsSinExports);
    class ModuloConEseImport {}
    Reflect.defineMetadata('imports', [ExpenseProofsSinExports], ModuloConEseImport);
    Reflect.defineMetadata('providers', [ComisionesKeplerEscritorService], ModuloConEseImport);
    expect(alcanceDe(ModuloConEseImport).has(KeplerSolicitudGastoSinkAdapter)).toBe(false);
  });
});

/**
 * `[CB.96]` **Los traspasos a Kepler arrancan.** El escritor del `N-A-26`, su servicio, su controlador y el oyente del
 * worker tienen que estar registrados y con sus dependencias al alcance: si falta uno, el typecheck sigue en verde y Nest
 * tira la API al arrancar (#414) o la ruta da 404 (el controlador sin registrar).
 */
describe('[CB.96] los traspasos a Kepler están registrados y sus dependencias al alcance', () => {
  it('escritor, servicio y oyente entre los providers; el controlador entre los controllers', () => {
    const providers = meta<unknown>('providers', FinanceBankModule);
    expect(providers).toContain(KeplerTraspasoSinkAdapter);
    expect(providers).toContain(TraspasosKeplerService);
    expect(providers).toContain(TraspasosKeplerAvisoService);
    expect(meta<unknown>('controllers', FinanceBankModule)).toContain(TraspasosKeplerController);
  });

  it('cuántas dependencias pide cada uno (si cambian, revisar el arranque)', () => {
    expect(KeplerTraspasoSinkAdapter.length).toBe(0);
    expect(TraspasosKeplerService.length).toBe(3);
    expect(TraspasosKeplerAvisoService.length).toBe(4);
    expect(TraspasosKeplerController.length).toBe(1);
  });

  it('el oyente tiene PgListenService al alcance sin proveerlo (una sola conexión LISTEN)', () => {
    expect(alcanceDe(FinanceBankModule).has(PgListenService)).toBe(true);
    expect(meta<unknown>('providers', FinanceBankModule)).not.toContain(PgListenService);
  });

  it('sólo el worker se suscribe, a bancos_movimientos', () => {
    const anterior = process.env.WORKER;
    const disable = process.env.DISABLE_TRASPASOS_KEPLER;
    delete process.env.DISABLE_TRASPASOS_KEPLER;
    try {
      for (const [valor, esperado] of [['false', []], ['true', [CANAL_BANCOS]]] as const) {
        process.env.WORKER = valor;
        const escuchar = vi.fn().mockReturnValue(() => undefined);
        const svc = new TraspasosKeplerAvisoService({} as never, {} as never, {} as never, { escuchar } as never);
        svc.onModuleInit();
        expect(escuchar.mock.calls.map((c) => c[0])).toEqual(esperado);
        svc.onModuleDestroy();
      }
    } finally {
      if (anterior === undefined) delete process.env.WORKER; else process.env.WORKER = anterior;
      if (disable !== undefined) process.env.DISABLE_TRASPASOS_KEPLER = disable;
    }
  });

  it('PRUEBA NEGATIVA: un módulo sin el escritor no lo tiene al alcance', () => {
    class SinEscritor {}
    Reflect.defineMetadata('providers', [TraspasosKeplerService], SinEscritor);
    Reflect.defineMetadata('imports', [], SinEscritor);
    expect(alcanceDe(SinEscritor).has(KeplerTraspasoSinkAdapter)).toBe(false);
  });
});

/**
 * `[CB.103.1]` **Los cobros de terminal a Kepler arrancan.** Su servicio, su controlador y el oyente del worker viven en
 * este módulo; el escritor (`KeplerCobroSinkAdapter`, el de `[CC.33]`) NO: lo provee `FinanceCollectionDepositsModule` y lo
 * EXPORTA. Si este módulo lo declarara también, Nest crearía una segunda instancia con su propio pozo de conexiones contra
 * cada Kepler de sucursal (la misma forma de error que la de `CajaRealtimeModule`); si el otro dejara de exportarlo, la
 * API no arrancaría con el typecheck en verde (#414).
 */
describe('[CB.103.1] los cobros de terminal a Kepler están registrados y su escritor al alcance', () => {
  it('servicio y oyente entre los providers; el controlador entre los controllers', () => {
    const providers = meta<unknown>('providers', FinanceBankModule);
    expect(providers).toContain(CobrosTerminalKeplerService);
    expect(providers).toContain(CobrosTerminalKeplerAvisoService);
    expect(meta<unknown>('controllers', FinanceBankModule)).toContain(CobrosTerminalKeplerController);
  });

  it('cuántas dependencias pide cada uno (si cambian, revisar el arranque)', () => {
    expect(CobrosTerminalKeplerService.length).toBe(3);
    expect(CobrosTerminalKeplerAvisoService.length).toBe(4);
    expect(CobrosTerminalKeplerController.length).toBe(1);
  });

  it('el escritor está al alcance por el import, y este módulo NO lo provee (un solo pozo de conexiones a Kepler)', () => {
    expect(alcanceDe(FinanceBankModule).has(KeplerCobroSinkAdapter)).toBe(true);
    expect(meta<unknown>('providers', FinanceBankModule)).not.toContain(KeplerCobroSinkAdapter);
    expect(meta<unknown>('providers', FinanceCollectionDepositsModule)).toContain(KeplerCobroSinkAdapter);
  });

  it('sólo el worker se suscribe, a bancos_movimientos; DISABLE_COBROS_TERMINAL_KEPLER lo apaga entero', () => {
    const anterior = process.env.WORKER;
    const disable = process.env.DISABLE_COBROS_TERMINAL_KEPLER;
    try {
      for (const [worker, apagado, esperado] of [['false', undefined, []], ['true', undefined, [CANAL_BANCOS]], ['true', 'true', []]] as const) {
        process.env.WORKER = worker;
        if (apagado === undefined) delete process.env.DISABLE_COBROS_TERMINAL_KEPLER; else process.env.DISABLE_COBROS_TERMINAL_KEPLER = apagado;
        const escuchar = vi.fn().mockReturnValue(() => undefined);
        const svc = new CobrosTerminalKeplerAvisoService({} as never, {} as never, {} as never, { escuchar } as never);
        svc.onModuleInit();
        expect(escuchar.mock.calls.map((c) => c[0])).toEqual(esperado);
        svc.onModuleDestroy();
      }
    } finally {
      if (anterior === undefined) delete process.env.WORKER; else process.env.WORKER = anterior;
      if (disable === undefined) delete process.env.DISABLE_COBROS_TERMINAL_KEPLER; else process.env.DISABLE_COBROS_TERMINAL_KEPLER = disable;
    }
  });

  it('PRUEBA NEGATIVA: si FinanceCollectionDepositsModule deja de EXPORTAR el escritor, no está al alcance (la API no arrancaría)', () => {
    class CobranzaSinExport {}
    Reflect.defineMetadata('exports', [], CobranzaSinExport);
    class ModuloConEseImport {}
    Reflect.defineMetadata('imports', [CobranzaSinExport], ModuloConEseImport);
    Reflect.defineMetadata('providers', [CobrosTerminalKeplerService], ModuloConEseImport);
    expect(alcanceDe(ModuloConEseImport).has(KeplerCobroSinkAdapter)).toBe(false);
  });
});

/**
 * `[CB.112]` **Las compras con tarjeta a Kepler arrancan.** La lectura y la confirmación, el escritor, el controlador y el
 * oyente del worker viven en este módulo; los tres escritores de Kepler NO: los proveen y EXPORTAN los módulos importados,
 * igual que para las comisiones (`[CB.62.4]`). Si este módulo los declarara también, Nest abriría un segundo pozo de
 * conexiones contra cada Kepler; si los otros dejaran de exportarlos, la API no arrancaría con el typecheck en verde (#414).
 */
describe('[CB.112] las compras con tarjeta a Kepler están registradas y sus escritores al alcance', () => {
  it('servicio, escritor y oyente entre los providers; el controlador entre los controllers', () => {
    const providers = meta<unknown>('providers', FinanceBankModule);
    expect(providers).toContain(ComprasTarjetaService);
    expect(providers).toContain(ComprasTarjetaEscritorService);
    expect(providers).toContain(ComprasTarjetaAvisoService);
    expect(meta<unknown>('controllers', FinanceBankModule)).toContain(ComprasTarjetaController);
  });

  it('cuántas dependencias pide cada uno (si cambian, revisar el arranque)', () => {
    expect(ComprasTarjetaService.length).toBe(2);
    expect(ComprasTarjetaEscritorService.length).toBe(5);
    expect(ComprasTarjetaAvisoService.length).toBe(4);
    expect(ComprasTarjetaController.length).toBe(1);
  });

  it('los tres escritores están al alcance por los imports, y este módulo NO los provee', () => {
    const alcance = alcanceDe(FinanceBankModule);
    const providers = meta<unknown>('providers', FinanceBankModule);
    for (const a of [KeplerSolicitudGastoSinkAdapter, KeplerGastoSinkAdapter, KeplerPagoSinkAdapter]) {
      expect(alcance.has(a)).toBe(true);
      expect(providers).not.toContain(a);
    }
  });

  it('sólo el worker se suscribe, a la carga del banco Y a la confirmación; DISABLE_COMPRAS_TARJETA_KEPLER lo apaga entero', () => {
    const anterior = process.env.WORKER;
    const disable = process.env.DISABLE_COMPRAS_TARJETA_KEPLER;
    try {
      for (const [worker, apagado, esperado] of [['false', undefined, []], ['true', undefined, [CANAL_BANCOS, CANAL_COMPRAS_TARJETA]], ['true', 'true', []]] as const) {
        process.env.WORKER = worker;
        if (apagado === undefined) delete process.env.DISABLE_COMPRAS_TARJETA_KEPLER; else process.env.DISABLE_COMPRAS_TARJETA_KEPLER = apagado;
        const escuchar = vi.fn().mockReturnValue(() => undefined);
        const svc = new ComprasTarjetaAvisoService({} as never, {} as never, {} as never, { escuchar } as never);
        svc.onModuleInit();
        expect(escuchar.mock.calls.map((c) => c[0])).toEqual(esperado);
        svc.onModuleDestroy();
      }
    } finally {
      if (anterior === undefined) delete process.env.WORKER; else process.env.WORKER = anterior;
      if (disable === undefined) delete process.env.DISABLE_COMPRAS_TARJETA_KEPLER; else process.env.DISABLE_COMPRAS_TARJETA_KEPLER = disable;
    }
  });

  it('PRUEBA NEGATIVA: sin los imports, los tres escritores NO están al alcance (la API no arrancaría)', () => {
    class SinLosImports {}
    Reflect.defineMetadata('imports', [BancosRealtimeModule], SinLosImports);
    Reflect.defineMetadata('providers', [ComprasTarjetaEscritorService], SinLosImports);
    const alcance = alcanceDe(SinLosImports);
    expect(alcance.has(KeplerSolicitudGastoSinkAdapter) || alcance.has(KeplerGastoSinkAdapter) || alcance.has(KeplerPagoSinkAdapter)).toBe(false);
  });
});
