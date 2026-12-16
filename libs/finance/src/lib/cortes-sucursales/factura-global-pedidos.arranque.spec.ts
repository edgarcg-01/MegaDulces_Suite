import 'reflect-metadata';
import { BadRequestException, ForbiddenException, RequestMethod } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CANAL_FUENTE_KEPLER, Permission, PERMISSIONS_KEY, RolesGuard } from '@megadulces/platform-core';

import { CajaRealtimeModule } from '../caja/caja-realtime.module';
import { FacturaGlobalAvisoService } from './factura-global.aviso.service';
import * as escritor from './factura-global.escritor';
import { FacturaGlobalKeplerAdapter } from './factura-global.kepler';
import { FinanceFacturaGlobalModule } from './factura-global.module';
import { CANAL_FACTURA_GLOBAL } from './factura-global.pedido';
import { FacturaGlobalPedidosService } from './factura-global.pedidos.service';
import { FacturaGlobalPedidosController } from './factura-global-pedidos.controller';
import { FinanceFacturaGlobalPedidosModule } from './factura-global-pedidos.module';

vi.mock('./factura-global.escritor', async (original) => ({
  ...(await original<typeof import('./factura-global.escritor')>()), prepararFacturaGlobal: vi.fn(), pedirFacturaGlobal: vi.fn(), globalesDelDia: vi.fn(), concluirFacturaGlobal: vi.fn(),
}));

/**
 * `[CSU.GL.3.2]` Que compile no es que arranque (#414): vitest no emite `design:paramtypes`, así que el grafo se lee del módulo
 * y de la aridad. Y lo que no necesita base: quién escucha, qué se rechaza antes de leer nada, y qué se concluye cuando algo
 * falla antes o después de mandarla.
 */
const meta = <T>(clave: string, objetivo: unknown): T[] => (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];

describe('[CSU.GL.3.2] el módulo de los pedidos', () => {
  it('declara el adaptador, el servicio y el oyente, e importa el alcance y PgListenService en vez de proveerlos', () => {
    expect(meta('providers', FinanceFacturaGlobalPedidosModule)).toEqual([FacturaGlobalKeplerAdapter, FacturaGlobalPedidosService, FacturaGlobalAvisoService]);
    expect(meta('imports', FinanceFacturaGlobalPedidosModule)).toEqual([FinanceFacturaGlobalModule, CajaRealtimeModule]);
    expect([FacturaGlobalKeplerAdapter.length, FacturaGlobalPedidosService.length, FacturaGlobalAvisoService.length]).toEqual([0, 5, 4]);
    expect((Reflect.getMetadata('self:paramtypes', FacturaGlobalAvisoService) as { index: number }[]).map((x) => x.index)).toEqual([0]);
  });
  it('⛔ [CSU.GL.4] ver cómo va se abre con ver Cortes; pedirla, buscarla y descartarla, sólo con su llave', () => {
    expect(meta('controllers', FinanceFacturaGlobalPedidosModule)).toEqual([FacturaGlobalPedidosController]);
    expect(meta('exports', FinanceFacturaGlobalPedidosModule)).toEqual([]);
    expect(Reflect.getMetadata('path', FacturaGlobalPedidosController)).toBe('finance/cortes-sucursales/factura-global/pedidos');
    expect(meta('__guards__', FacturaGlobalPedidosController)).toEqual([RolesGuard]);
    const p = FacturaGlobalPedidosController.prototype;
    const rutas = Object.getOwnPropertyNames(p).filter((n) => n !== 'constructor').map((n) => {
      const fn = (p as unknown as Record<string, object>)[n];
      return [n, RequestMethod[Reflect.getMetadata('method', fn) as number], Reflect.getMetadata('path', fn), Reflect.getMetadata(PERMISSIONS_KEY, fn)];
    });
    expect(rutas).toEqual([
      ['lista', 'GET', '/', [Permission.FINANCE_CORTES_VER]],
      ['pedir', 'POST', '/', [Permission.FINANCE_CORTES_TIMBRAR_GLOBAL]],
      ['buscar', 'POST', ':id/buscar', [Permission.FINANCE_CORTES_TIMBRAR_GLOBAL]],
      ['descartar', 'POST', ':id/descartar', [Permission.FINANCE_CORTES_TIMBRAR_GLOBAL]],
    ]);
  });
  it('[CSU.GL.4] quién la pidió sale de la sesión, no del cuerpo; un id que no es un UUID no se guarda', async () => {
    const svc = { pedir: vi.fn(async () => ({ ok: false, motivo: 'm' })), descartar: vi.fn(async () => ({ ok: true })) };
    const c = new FacturaGlobalPedidosController(svc as never);
    const body = { sucursal: '04', fecha: '2026-12-15', tickets: 2, total: 10, quien: 'otra' };
    const ID = '00000000-0000-0000-0000-0000000000a1', permissions = { [Permission.FINANCE_CORTES_TIMBRAR_GLOBAL]: true };
    await c.pedir(body, { user: { sub: ID, username: 'ana', permissions } });
    expect(svc.pedir).toHaveBeenLastCalledWith(body, { id: ID, nombre: 'ana' });
    await c.pedir(body, { user: { id: 'kiosco-1', permissions } });
    expect(svc.pedir).toHaveBeenLastCalledWith(body, { id: null, nombre: 'sin usuario' });
    await c.descartar(ID, undefined as never, { user: { sub: ID, username: 'ana', permissions } });
    expect(svc.descartar).toHaveBeenLastCalledWith(ID, undefined, { id: ID, nombre: 'ana' });
  });
  it('⛔ [CSU.GL.4] sólo quien lleva la llave (D4): el acceso total pasa el guardia sin ella, y aun así no la pide, ni la busca, ni la descarta; superoot sí, con la suya', async () => {
    const svc = { lista: vi.fn(async () => 'lista'), pedir: vi.fn(), buscar: vi.fn(), descartar: vi.fn() };
    const c = new FacturaGlobalPedidosController(svc as never);
    const p = FacturaGlobalPedidosController.prototype;
    const propios: Record<string, Record<string, boolean>> = { superoot: { [Permission.FINANCE_CORTES_TIMBRAR_GLOBAL]: true } };
    const guardia = new RolesGuard(new Reflector(), {
      getPermissionsForUser: async (id: string) => ({ [Permission.FINANCE_CORTES_VER]: true, ...propios[id] }), getRolesForUser: async () => ['superadmin'],
    } as never);
    const ID = '00000000-0000-0000-0000-0000000000a1';
    for (const username of ['direccion', 'superoot']) {
      const req: { user: { sub: string; username: string; role_name: string; permissions?: Record<string, boolean> } } = { user: { sub: username, username, role_name: 'superadmin' } };
      const pasa = (fn: object): Promise<boolean> => guardia.canActivate({ getType: () => 'http', getHandler: () => fn, getClass: () => FacturaGlobalPedidosController, switchToHttp: () => ({ getRequest: () => req }) } as never);
      for (const [fn, llama] of [
        [p.pedir, () => c.pedir({ sucursal: '04', fecha: '2026-12-15', tickets: 2, total: 10 }, req)],
        [p.buscar, () => c.buscar(ID, req)],
        [p.descartar, () => c.descartar(ID, { motivo: 'no está en Kepler' }, req)],
      ] as Array<[object, () => unknown]>) {
        await expect(pasa(fn)).resolves.toBe(true);
        if (username === 'direccion') expect(llama).toThrow(ForbiddenException); else llama();
      }
      const veces = username === 'direccion' ? 0 : 1;
      expect([svc.pedir, svc.buscar, svc.descartar].map((f) => f.mock.calls.length)).toEqual([veces, veces, veces]);
    }
    await expect(c.lista()).resolves.toBe('lista'); // ver cómo va no cambia
  });
});

describe('[CSU.GL.3.2] el oyente', () => {
  const armar = (pasada = vi.fn(async () => ({ pedidos: 0, escritas: 0, en_duda: 0, notas: [] as string[] }))) => {
    const oidos = new Map<string, () => void>();
    const knex = () => ({ where: () => ({ pluck: async () => ['T1', 'T2'] }) });
    const listen = { escuchar: (canal: string, fn: () => void) => { oidos.set(canal, fn); return () => oidos.delete(canal); } };
    const s = new FacturaGlobalAvisoService(knex as never, { run: async (_c: unknown, fn: () => unknown) => fn() } as never, { pasada } as never, listen as never);
    return { s, oidos, pasada };
  };
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

  it('⛔ la API no escucha, y `DISABLE_FACTURA_GLOBAL` apaga también al worker', async () => {
    for (const env of [{ WORKER: '' }, { WORKER: 'true', DISABLE_FACTURA_GLOBAL: 'true' }]) {
      for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
      const { s, oidos, pasada } = armar();
      s.onModuleInit();
      await vi.advanceTimersByTimeAsync(60_000);
      expect([oidos.size, pasada.mock.calls.length]).toEqual([0, 0]);
    }
  });
  it('el worker retoma al arrancar, atiende a quien la pide, y con lo que llega de Kepler sólo mira de vez en cuando', async () => {
    vi.stubEnv('WORKER', 'true');
    vi.setSystemTime(new Date('2026-12-16T15:01:00Z'));
    const { s, oidos, pasada } = armar();
    s.onModuleInit();
    expect([...oidos.keys()].sort()).toEqual([CANAL_FACTURA_GLOBAL, CANAL_FUENTE_KEPLER].sort());
    await vi.advanceTimersByTimeAsync(5_000);
    expect(pasada).toHaveBeenCalledTimes(2); // una por tenant
    oidos.get(CANAL_FUENTE_KEPLER)?.();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(pasada).toHaveBeenCalledTimes(2);
    oidos.get(CANAL_FACTURA_GLOBAL)?.();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(pasada).toHaveBeenCalledTimes(4);
    s.onModuleDestroy();
    expect(oidos.size).toBe(0);
  });
  it('si un tenant falla, el otro corre; y un aviso a media pasada da otra vuelta', async () => {
    let soltar: () => void = () => undefined;
    const pasada = vi.fn(async () => ({ pedidos: 0, escritas: 0, en_duda: 0, notas: [] as string[] }));
    pasada.mockRejectedValueOnce(new Error('x')).mockImplementationOnce(() => new Promise((r) => { soltar = () => r({ pedidos: 0, escritas: 0, en_duda: 0, notas: [] }); }));
    const { s } = armar(pasada);
    const una = s.correr();
    await vi.waitFor(() => expect(pasada).toHaveBeenCalledTimes(2));
    await s.correr();
    expect(pasada).toHaveBeenCalledTimes(2);
    soltar();
    await una;
    expect(pasada).toHaveBeenCalledTimes(4);
  });
});

describe('[CSU.GL.3.2] lo que se rechaza antes de tocar la base', () => {
  const armar = (o: { escribe?: boolean } = {}) => {
    const run = vi.fn(async () => { throw new Error('no debía tocar la base'); });
    const assertCanWrite = vi.fn(async () => { if (o.escribe === false) throw new ForbiddenException('sin escritura'); });
    const s = new FacturaGlobalPedidosService({ run } as never, { requireTenantId: () => 'T' } as never,
      { diaPermitido: async (sucursal: string, fecha: string) => ({ sucursal, fecha }) } as never, {} as never, { assertCanWrite } as never);
    return { s, run, assertCanWrite };
  };
  const ANA = { id: null, nombre: 'ana' };
  it('❌ ver la sucursal no basta para timbrarle: sin alcance de escritura → 403', async () => {
    const { s, run, assertCanWrite } = armar({ escribe: false });
    await expect(s.pedir({ sucursal: '04', fecha: '2026-12-15', tickets: 2, total: 10 }, ANA)).rejects.toBeInstanceOf(ForbiddenException);
    expect(assertCanWrite).toHaveBeenCalledWith('warehouse', '04', 'finanzas');
    expect(run).not.toHaveBeenCalled();
  });
  it('❌ sin decir cuántos tickets y cuánto suman → 400; de otro mes → que no, con su porqué', async () => {
    const { s, run } = armar();
    for (const mal of [{}, { tickets: 0, total: 10 }, { tickets: 1.5, total: 10 }, { tickets: 2, total: 0 }, { tickets: 2 }]) {
      await expect(s.pedir({ sucursal: '04', fecha: '2026-12-15', ...mal }, ANA)).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(s.pedir({ sucursal: '04', fecha: '2026-01-05', tickets: 2, total: 10 }, ANA)).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/^No se puede timbrar/) });
    expect(run).not.toHaveBeenCalled();
  });
  it('❌ descartar un pedido que no es un pedido, o sin decir por qué → 400', async () => {
    const { s, run } = armar();
    await expect(s.descartar("1' OR 1=1", 'no está', ANA)).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.buscar("1' OR 1=1", ANA)).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.descartar('00000000-0000-0000-0000-000000000001', 'no', ANA)).rejects.toThrow(/por qué/);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('[CSU.GL.3.2] qué concluye el adaptador cuando algo falla', () => {
  const P = { sucursal: '04', dia: '2026-12-15', tickets: [], fuera: [] };
  const ENV = {
    KEPLER_FACTURA_GLOBAL_ESCRITURA: 'encendida', KEPLER_PUSH_URL_04: 'postgres://10.0.0.4:5432/md_04',
    KEPLER_GLOBAL_USUARIO: 'SUITE', KEPLER_GLOBAL_CONTRASENA: 'C', KEPLER_GLOBAL_ROL: 'R', KEPLER_GLOBAL_NOMBRE: 'N',
  };
  const m = vi.mocked(escritor);
  const adaptador = (env: Record<string, string>, conKepler?: (s: string, fn: (c: unknown) => unknown) => Promise<unknown>) => {
    const a = new (class extends FacturaGlobalKeplerAdapter { protected override get env() { return env; } })();
    return Object.assign(a, { conKepler: conKepler ?? (async (_s: string, fn: (c: unknown) => unknown) => fn({})) }) as unknown as FacturaGlobalKeplerAdapter;
  };
  const pedir = (a: FacturaGlobalKeplerAdapter) => a.pedir(P, {} as never, '2026-12-16');
  beforeEach(() => {
    vi.clearAllMocks();
    m.prepararFacturaGlobal.mockResolvedValue({ ok: true, valor: {} } as never);
    m.pedirFacturaGlobal.mockResolvedValue({ estado: 'incierta', motivo: 'se cortó' });
    m.globalesDelDia.mockResolvedValue([]);
    m.concluirFacturaGlobal.mockReturnValue({ estado: 'rechazada', error: 'la conclusión del escritor' });
  });

  it('⛔ con el dial apagado no abre ni una conexión', async () => {
    const conKepler = vi.fn();
    await expect(pedir(adaptador({ ...ENV, KEPLER_FACTURA_GLOBAL_ESCRITURA: '' }, conKepler))).resolves.toMatchObject({ estado: 'sin_enviar' });
    expect(conKepler).not.toHaveBeenCalled();
  });
  it('antes de mandarla (no conecta, no se pudo preparar): no se mandó', async () => {
    await expect(pedir(adaptador(ENV, async () => { throw new Error('ECONNREFUSED'); }))).resolves.toEqual({ estado: 'sin_enviar', motivo: 'Kepler no contesta', detalle: 'ECONNREFUSED' });
    m.prepararFacturaGlobal.mockResolvedValue({ ok: false, motivo: 'la caja 1 no ha cortado' });
    await expect(pedir(adaptador(ENV))).resolves.toEqual({ estado: 'sin_enviar', motivo: 'la caja 1 no ha cortado' });
    expect(m.pedirFacturaGlobal).not.toHaveBeenCalled();
  });
  it('⛔ después de mandarla, todo lo que falle es duda, nunca «no se mandó»', async () => {
    m.pedirFacturaGlobal.mockRejectedValueOnce(new Error('reventó'));
    await expect(pedir(adaptador(ENV))).resolves.toEqual({ estado: 'en_duda', motivo: 'La conexión con Kepler se cortó mientras se pedía', detalle: 'reventó' });
    m.globalesDelDia.mockRejectedValueOnce(new Error('sin red'));
    await expect(pedir(adaptador(ENV))).resolves.toMatchObject({ estado: 'en_duda', motivo: expect.stringMatching(/^se cortó, y después no se pudo leer/) });
  });
  it('si el escritor se negó a mandarla, eso; si no, decide él con lo que hay en la base de Kepler', async () => {
    m.pedirFacturaGlobal.mockResolvedValueOnce({ estado: 'sin_enviar', motivo: 'cambió el día' });
    await expect(pedir(adaptador(ENV))).resolves.toEqual({ estado: 'sin_enviar', motivo: 'cambió el día' });
    await expect(pedir(adaptador(ENV))).resolves.toEqual({ estado: 'rechazada', error: 'la conclusión del escritor' });
    expect(m.concluirFacturaGlobal).toHaveBeenCalledWith({}, { estado: 'incierta', motivo: 'se cortó' }, []);
  });
});
