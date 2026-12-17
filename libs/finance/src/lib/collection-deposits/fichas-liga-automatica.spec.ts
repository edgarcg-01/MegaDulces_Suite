import { FinanceCollectionDepositsModule } from './finance-collection-deposits.module';
import { FichasLigaAutomaticaService } from './fichas-liga-automatica.service';
import { ACTOR_LIGA_AUTOMATICA, CustomerDepositsService } from './customer-deposits.service';
import { seLigaSola, type FichaEnBanco } from './ficha-en-banco';

/**
 * `[CAU.1.9]` La ficha del cliente se liga sola cuando el banco y Kepler la confirman (Edgar, 2026-12-16: «la liga se
 * tiene que hacer en auto»). La regla es la del botón «Ligar las N que el banco confirma». Datos inventados.
 */

const cobro = { sucursal: '06', folio: '0001053', tipo: 'U-A-5', cliente_code: 'C3080', cliente_nombre: 'CLIENTE PRUEBA' };
const banco = (o: Partial<FichaEnBanco> = {}): FichaEnBanco => ({ estado: 'aplicado', cargado_hasta: '2026-12-15', abonos: [], cobro, disputado_con: null, ...o });

describe('[CAU.1.9] seLigaSola', () => {
  it('sólo cuando el banco tiene su abono y Kepler lo aplicó a ESE cliente, sin otra ficha que lo reclame', () => {
    expect(seLigaSola(banco())).toBe(true);
  });

  it('⛔ cualquier otro veredicto se queda por revisar', () => {
    for (const estado of ['sin_aplicar', 'de_otro_cliente', 'varios', 'no_aparece', 'banco_sin_cargar', 'sin_dato'] as const) {
      expect(seLigaSola(banco({ estado }))).toBe(false);
    }
    expect(seLigaSola(banco({ cobro: null }))).toBe(false);
    expect(seLigaSola(banco({ disputado_con: 'otra-ficha' }))).toBe(false);
    expect(seLigaSola(null)).toBe(false);
  });
});

describe('[CAU.1.9] ligarConfirmadas', () => {
  /** El servicio con la base de mentira: las fichas por revisar, su veredicto del banco y `ligar` espiado. */
  function armar(porRevisar: string[], veredictos: Record<string, FichaEnBanco>, fallaLigar: string[] = []) {
    const pedidas: { status?: string; ids?: string[] } = {};
    const trx = (_tabla: string) => {
      const q = {
        where: (w: { status?: string }) => { pedidas.status = w.status; return q; },
        whereIn: (_c: string, ids: string[]) => { pedidas.ids = ids; return q; },
        pluck: async () => (pedidas.ids ? porRevisar.filter((id) => pedidas.ids!.includes(id)) : porRevisar),
      };
      return q;
    };
    const tk = { run: async <T>(fn: (t: unknown) => Promise<T>) => fn(trx) };
    const tenantCtx = { requireTenantId: () => 'T1' };
    const svc = new CustomerDepositsService(tk as never, tenantCtx as never, {} as never, {} as never, {} as never, {} as never);
    const ligadas: Array<{ id: string; sucursal?: string; folio?: string; actor?: string }> = [];
    const s = svc as unknown as {
      bancoDe: (t: unknown, ids: string[]) => Promise<Map<string, FichaEnBanco>>;
      ligar: (id: string, dto: { sucursal?: string; folio?: string }, actor?: string) => Promise<{ id: string; status: string }>;
    };
    s.bancoDe = async (_t, ids) => new Map(ids.filter((id) => veredictos[id]).map((id) => [id, veredictos[id]]));
    s.ligar = async (id, dto, actor) => {
      if (fallaLigar.includes(id)) throw new Error('la ficha no existe o ya está ligada');
      ligadas.push({ id, ...dto, actor });
      return { id, status: 'validado' };
    };
    return { svc, ligadas, pedidas };
  }

  afterEach(() => { delete process.env.DISABLE_FICHAS_LIGA_AUTOMATICA; });

  it('liga sólo las confirmadas, al cobro que dice el banco, firmadas por la Suite; sólo mira las por revisar', async () => {
    const { svc, ligadas, pedidas } = armar(['A', 'B', 'C'], {
      A: banco(),
      B: banco({ estado: 'sin_aplicar', cobro: null }),
      C: banco({ disputado_con: 'D' }),
    });
    const r = await svc.ligarConfirmadas();
    expect(pedidas.status).toBe('recibido');
    expect(r).toEqual({ revisadas: 3, ligadas: ['A'], fallaron: [] });
    expect(ligadas).toEqual([{ id: 'A', sucursal: '06', folio: '0001053', actor: ACTOR_LIGA_AUTOMATICA }]);
  });

  it('una que falla se cuenta y las demás se ligan igual; repetirla no liga dos veces', async () => {
    const { svc, ligadas } = armar(['A', 'B'], { A: banco(), B: banco() }, ['A']);
    const r = await svc.ligarConfirmadas();
    expect(r.ligadas).toEqual(['B']);
    expect(r.fallaron).toEqual([{ id: 'A', motivo: 'la ficha no existe o ya está ligada' }]);
    expect(ligadas.map((l) => l.id)).toEqual(['B']);
  });

  it('con soloIds mira sólo esa ficha (la que acaba de llegar)', async () => {
    const { svc, ligadas } = armar(['A', 'B'], { A: banco(), B: banco() });
    const r = await svc.ligarConfirmadas(['B']);
    expect(r).toEqual({ revisadas: 1, ligadas: ['B'], fallaron: [] });
    expect(ligadas.map((l) => l.id)).toEqual(['B']);
  });

  it('⛔ apagada con DISABLE_FICHAS_LIGA_AUTOMATICA no toca nada', async () => {
    process.env.DISABLE_FICHAS_LIGA_AUTOMATICA = 'true';
    const { svc, ligadas } = armar(['A'], { A: banco() });
    expect(await svc.ligarConfirmadas()).toEqual({ revisadas: 0, ligadas: [], fallaron: [] });
    expect(ligadas).toEqual([]);
  });
});

describe('[CAU.1.9] el oyente de la liga automática', () => {
  const nuevo = () => {
    const canales: string[] = [];
    const listen = { escuchar: (c: string) => { canales.push(c); return () => undefined; } };
    const svc = new FichasLigaAutomaticaService({} as never, {} as never, {} as never, listen as never);
    return { svc, canales };
  };
  const antes = { WORKER: process.env.WORKER, DIS: process.env.DISABLE_FICHAS_LIGA_AUTOMATICA };
  afterEach(() => {
    process.env.WORKER = antes.WORKER; if (antes.WORKER === undefined) delete process.env.WORKER;
    delete process.env.DISABLE_FICHAS_LIGA_AUTOMATICA;
  });

  it('en el worker escucha el banco y la ingesta de Kepler (los avisos de la conciliación)', () => {
    process.env.WORKER = 'true';
    const { svc, canales } = nuevo();
    svc.onModuleInit();
    svc.onModuleDestroy();
    expect(canales.sort()).toEqual(['bancos_movimientos', 'caja_fuente']);
  });

  it('⛔ en el API no escucha, y apagada tampoco', () => {
    process.env.WORKER = 'false';
    const a = nuevo(); a.svc.onModuleInit(); expect(a.canales).toEqual([]);
    process.env.WORKER = 'true'; process.env.DISABLE_FICHAS_LIGA_AUTOMATICA = 'true';
    const b = nuevo(); b.svc.onModuleInit(); expect(b.canales).toEqual([]);
  });

  it('⛔ el módulo lo provee junto a lo que inyecta (#414: una dependencia sin proveedor tira la API)', () => {
    const providers = (Reflect.getMetadata('providers', FinanceCollectionDepositsModule) ?? []) as unknown[];
    expect(providers).toContain(FichasLigaAutomaticaService);
    expect(providers).toContain(CustomerDepositsService);
  });
});
