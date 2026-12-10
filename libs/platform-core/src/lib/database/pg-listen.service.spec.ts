
/**
 * `[OPS.PG.1]` Una conexión por proceso, no una por cada `escuchar()`.
 *
 * Medido en prod el 2026-12-09: el worker abrió **29** conexiones `pg-listen` (y anunció «LISTEN activo» 29 veces)
 * con 7 instancias del servicio. `asegurarConexion()` no sabía que ya había un `connect()` en vuelo: cada
 * `escuchar()`/`alConectar()` del arranque abría otra, todas se suscribían, y cada aviso llegaba hasta 16 veces.
 */

const { FakeClient, clientes } = vi.hoisted(() => {
  type Manejador = (arg?: unknown) => void;
  const clientes: InstanceType<typeof FakeClient>[] = [];
  class FakeClient {
    consultas: string[] = [];
    manejadores = new Map<string, Manejador>();
    terminado = false;
    private soltar!: () => void;
    private readonly conectado = new Promise<void>((r) => { this.soltar = r; });
    constructor() { clientes.push(this); }
    on(evento: string, fn: Manejador) { this.manejadores.set(evento, fn); return this; }
    connect() { return this.conectado; }
    terminarConexion() { this.soltar(); }
    query(sql: string) { this.consultas.push(sql); return Promise.resolve({}); }
    end() { this.terminado = true; return Promise.resolve(); }
    emitir(evento: string, arg?: unknown) { this.manejadores.get(evento)?.(arg); }
  }
  return { FakeClient, clientes };
});

vi.mock('pg', () => ({ Client: FakeClient }));

import { PgListenService } from './pg-listen.service';

/** Deja correr las promesas pendientes. */
const vaciar = () => new Promise<void>((r) => setImmediate(r));

describe('PgListenService · una conexión por proceso [OPS.PG.1]', () => {
  beforeEach(() => {
    clientes.length = 0;
    process.env.DATABASE_URL = 'postgres://x@pg-prod:5432/railway';
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('varios escuchar() y alConectar() en el arranque abren UNA sola conexión', async () => {
    const s = new PgListenService();
    const volvio = vi.fn();
    s.escuchar('canal_a', () => undefined);
    s.escuchar('canal_b', () => undefined);
    s.alConectar(volvio);
    s.escuchar('canal_c', () => undefined);

    expect(clientes).toHaveLength(1);
    clientes[0].terminarConexion();
    await vaciar();

    expect(clientes).toHaveLength(1);
    expect(clientes[0].consultas).toEqual(['LISTEN canal_a', 'LISTEN canal_b', 'LISTEN canal_c']);
    expect(volvio).toHaveBeenCalledTimes(1);
    await s.onModuleDestroy();
  });

  it('el error de una conexión que ya no es la vigente no tira la vigente', async () => {
    vi.useFakeTimers();
    const s = new PgListenService();
    s.escuchar('canal_a', () => undefined);
    clientes[0].terminarConexion();
    await vi.advanceTimersByTimeAsync(0);

    clientes[0].emitir('error', new Error('se cayó'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(clientes).toHaveLength(2);
    clientes[1].terminarConexion();
    await vi.advanceTimersByTimeAsync(0);

    // la vieja vuelve a gritar: no debe soltar la nueva ni abrir otra
    clientes[0].emitir('error', new Error('eco tardío'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(clientes).toHaveLength(2);
    expect(clientes[1].terminado).toBe(false);
    await s.onModuleDestroy();
    expect(clientes[1].terminado).toBe(true);
  });
});
