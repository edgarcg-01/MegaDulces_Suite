/**
 * `[GP.A.3.a]` Pruebas del carril por evento. Lo que se prueba acá es **la plomería**: que nace
 * apagado, que sólo escucha en el worker, que no corre dos pasadas encimadas y que la firma no se
 * mueve sola. La decisión ya está probada aparte (`autorizacion-por-evento.contract.spec`).
 *
 * Cada guarda lleva su control negativo.
 */
import { AutorizacionPorEventoService, CANAL_CARTERA, CANAL_KDM1, FIRMA_SQL } from './autorizacion-por-evento.service';

type Escucha = { canal: string; cb: () => void };

const fakes = () => {
  const escuchas: Escucha[] = [];
  const listen = {
    escuchar: (canal: string, cb: () => void) => { escuchas.push({ canal, cb }); return () => undefined; },
    alConectar: () => () => undefined,
  };
  const knex = { raw: async () => ({ rows: [] }) };
  const tk = { run: async (cb: (trx: unknown) => unknown) => cb({}) };
  const tenantCtx = { run: async (_ctx: unknown, cb: () => unknown) => cb() };
  const cartera = {};
  const svc = new AutorizacionPorEventoService(
    knex as never, listen as never, tk as never, tenantCtx as never, cartera as never);
  return { svc, escuchas };
};

const conEntorno = (vars: Record<string, string | undefined>, fn: () => void): void => {
  const antes: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    antes[k] = process.env[k];
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  try { fn(); } finally {
    for (const [k, v] of Object.entries(antes)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
};

describe('[GP.A.3.a] el carril nace apagado', () => {
  it('⛔ sin AUTORIZACION_POR_EVENTO no se engancha a ningún canal', () => {
    conEntorno({ AUTORIZACION_POR_EVENTO: undefined, WORKER: 'true' }, () => {
      const { svc, escuchas } = fakes();
      svc.onModuleInit();
      expect(escuchas).toEqual([]);
    });
  });

  it('⛔ con la variable en cualquier otro valor tampoco: sólo «encendida» enciende', () => {
    conEntorno({ AUTORIZACION_POR_EVENTO: 'true', WORKER: 'true' }, () => {
      const { svc, escuchas } = fakes();
      svc.onModuleInit();
      expect(escuchas).toEqual([]);
    });
  });

  it('⛔ encendida pero FUERA del worker no escucha: la API tiene varias réplicas', () => {
    conEntorno({ AUTORIZACION_POR_EVENTO: 'encendida', WORKER: undefined }, () => {
      const { svc, escuchas } = fakes();
      svc.onModuleInit();
      expect(escuchas).toEqual([]);
    });
  });

  it('CONTROL POSITIVO: encendida y en el worker escucha los DOS disparos', () => {
    conEntorno({ AUTORIZACION_POR_EVENTO: 'encendida', WORKER: 'true' }, () => {
      const { svc, escuchas } = fakes();
      svc.onModuleInit();
      expect(escuchas.map((e) => e.canal).sort()).toEqual([CANAL_KDM1, CANAL_CARTERA].sort());
      svc.onModuleDestroy();
    });
  });
});

describe('[GP.A.3.a] la pasada', () => {
  it('⛔ no corre dos veces encimada: la segunda se salta', async () => {
    const { svc } = fakes();
    let dentro = 0; let maximo = 0;
    (svc as unknown as { correr: () => Promise<unknown> }).correr = async () => {
      dentro++; maximo = Math.max(maximo, dentro);
      await new Promise((r) => setTimeout(r, 20));
      dentro--;
      return [];
    };
    await Promise.all([svc.pasada(), svc.pasada()]);
    expect(maximo).toBe(1);
  });

  it('después de una pasada el candado se suelta (no se queda trabado para siempre)', async () => {
    const { svc } = fakes();
    let veces = 0;
    (svc as unknown as { correr: () => Promise<unknown> }).correr = async () => { veces++; return []; };
    await svc.pasada();
    await svc.pasada();
    expect(veces).toBe(2);
  });

  it('⛔ si una pasada FALLA, el candado también se suelta', async () => {
    const { svc } = fakes();
    let veces = 0;
    (svc as unknown as { correr: () => Promise<unknown> }).correr = async () => {
      veces++;
      if (veces === 1) throw new Error('prod no contestó');
      return [];
    };
    await expect(svc.pasada()).rejects.toThrow('prod no contestó');
    await svc.pasada();
    expect(veces).toBe(2);
  });
});

describe('[GP.A.3.a] la firma', () => {
  it('⛔ NO mira el reloj: una firma que cambia sola haría correr la pasada siempre', () => {
    expect(FIRMA_SQL).not.toMatch(/\bnow\s*\(\s*\)|current_date|current_timestamp|clock_timestamp/i);
  });

  it('mira las tres cosas que pueden cambiar el plan: pedidos, decisiones de hoy y el carril', () => {
    expect(FIRMA_SQL).toContain('TELEMARK');
    expect(FIRMA_SQL).toContain("k.c11 = 'CREADO'");
    expect(FIRMA_SQL).toContain('finance.order_authorizations');
    expect(FIRMA_SQL).toContain('kepler_push_switch');
  });

  it('⛔ deja fuera los pedidos CANCELADOS: un cancelado no espera autorización', () => {
    expect(FIRMA_SQL).toContain("coalesce(k.c43, '') <> 'C'");
  });
});
