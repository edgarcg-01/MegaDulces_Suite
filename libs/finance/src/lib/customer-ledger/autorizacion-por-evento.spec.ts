/**
 * `[GP.A.3.a]` Pruebas del carril por evento. Lo que se prueba acá es **la plomería**: que nace
 * apagado, que sólo escucha en el worker, que no corre dos pasadas encimadas y que la firma no se
 * mueve sola. La decisión ya está probada aparte (`autorizacion-por-evento.contract.spec`).
 *
 * Cada guarda lleva su control negativo.
 */
import { AutorizacionPorEventoService, CANAL_CARTERA, CANAL_KDM1, FIRMA_SQL } from './autorizacion-por-evento.service';

type Escucha = { canal: string; cb: () => void };

const fakes = (opciones: { rows?: unknown[] } = {}) => {
  const escuchas: Escucha[] = [];
  const listen = {
    escuchar: (canal: string, cb: () => void) => { escuchas.push({ canal, cb }); return () => undefined; },
    alConectar: () => () => undefined,
  };
  // ⛔ El pool CRUDO: si alguien lo vuelve a usar, estas pruebas lo ven. No trae `app.tenant_id`,
  //   asi que contra prod devolveria CERO filas sin error (RLS forzado) — medido el 2026-12-03.
  const crudas: string[] = [];
  const porTenant: string[] = [];
  const trx = { raw: async (sql: string) => { porTenant.push(sql); return { rows: opciones.rows ?? [] }; } };
  const tk = { run: async (cb: (t: unknown) => unknown) => cb(trx) };
  const tenantCtx = { run: async (_ctx: unknown, cb: () => unknown) => cb() };
  const cartera = {};
  const autorizados: string[] = [];
  const decision = {
    autorizarAutomatico: async (s: string, serie: number, folio: string) => {
      autorizados.push(`${s}:${serie}-${folio}`);
      return { escrito: true, motivo: 'Autorizado en Kepler.', corte: null };
    },
  };
  const avisados: number[] = [];
  const aviso = { avisarPendientes: async () => { avisados.push(1); return 1; } };
  const svc = new AutorizacionPorEventoService(
    listen as never, tk as never, tenantCtx as never, cartera as never,
    decision as never, aviso as never);
  return { svc, escuchas, autorizados, avisados, decision, aviso, crudas, porTenant };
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

/** `[GP.A.3.b]` La ejecución del plan: lo que el carril hace con lo que decidió. */
describe('[GP.A.3.b] ejecutar el plan', () => {
  const ped = (folio: string, sucursal = '08') => ({ sucursal, serie: 1, folio, cliente: 'C' + folio, cliente_nombre: null });
  const plan = (p: Record<string, unknown> = {}) => ({
    sucursal: '08', puede_automatico: true, tope_dia: 5, autorizados_hoy: 0, cupo: 5,
    sanear: [], autorizar: [], aplazados: 0, esperan_persona: 0, motivo: null, desacuerdo_carril: null, ...p,
  });
  const ejecutar = (svc: AutorizacionPorEventoService, p: unknown) =>
    (svc as unknown as { ejecutar: (x: unknown) => Promise<void> }).ejecutar(p);

  it('manda autorizar CADA pedido del plan, con su sucursal, serie y folio', async () => {
    const { svc, autorizados } = fakes();
    await ejecutar(svc, plan({ autorizar: [ped('1'), ped('2')] }));
    expect(autorizados).toEqual(['08:1-1', '08:1-2']);
  });

  it('⛔ CONTROL NEGATIVO: un plan sin autorizaciones NO escribe nada', async () => {
    const { svc, autorizados, avisados } = fakes();
    await ejecutar(svc, plan({ sanear: [{ sucursal: '08', cliente: 'C1', cliente_nombre: null, pesos: 3.5, pedidos: 1 }] }));
    expect(autorizados).toEqual([]);
    expect(avisados).toEqual([]);
  });

  it('⭐ avisa a Crédito y cobranza DESPUÉS de escribir, una vez por pasada y no una por pedido', async () => {
    const { svc, avisados } = fakes();
    await ejecutar(svc, plan({ autorizar: [ped('1'), ped('2'), ped('3')] }));
    expect(avisados).toHaveLength(1);
  });

  it('⛔ si NINGÚN pedido se escribió, NO se manda aviso (un aviso vacío enseña a ignorarlos)', async () => {
    const { svc, decision, avisados, autorizados } = fakes();
    decision.autorizarAutomatico = async () => ({ escrito: false, motivo: 'el interruptor está apagado', corte: 'apagado' as const });
    await ejecutar(svc, plan({ autorizar: [ped('1')] }));
    expect(autorizados).toEqual([]);
    expect(avisados).toEqual([]);
  });

  it('⛔ un pedido que REVIENTA no se lleva a los demás', async () => {
    const { svc, avisados } = fakes();
    const vistos: string[] = [];
    (svc as unknown as { decision: { autorizarAutomatico: (s: string, n: number, f: string) => Promise<unknown> } }).decision = {
      autorizarAutomatico: async (_s: string, _n: number, f: string) => {
        vistos.push(f);
        if (f === '2') throw new Error('Kepler no contestó');
        return { escrito: true, motivo: 'ok', corte: null };
      },
    };
    await ejecutar(svc, plan({ autorizar: [ped('1'), ped('2'), ped('3')] }));
    expect(vistos).toEqual(['1', '2', '3']);
    expect(avisados).toHaveLength(1); // los dos que sí pasaron se avisan igual
  });
});

/**
 * ⛔⛔ El defecto que encontró la primera pasada en vivo (prod, 2026-12-03, a los 30 s de encender):
 * «no hay ningún carril de autorización configurado» con **nueve** renglones en la tabla.
 *
 * Causa: las dos consultas salían por el pool crudo, que no trae `app.tenant_id`, y las dos tablas
 * tienen **RLS forzado** (`tenant_id = current_tenant_id()`) — o sea **cero filas y ningún error**.
 *
 * ⭐ Y se habían ejercido contra prod antes de empujar, con `psql` como `postgres`: superusuario, que
 * SALTA el RLS. Probar un SQL con una conexión de otros permisos que la que lo corre no lo prueba.
 */
describe('[GP.A.3.a] toda consulta pasa por el carril que pone el tenant (RLS)', () => {
  it('⛔ los CARRILES se leen con el tenant puesto, no por el pool crudo', async () => {
    const { svc, crudas, porTenant } = fakes();
    await (svc as unknown as { carriles: () => Promise<unknown> }).carriles();
    expect(crudas).toEqual([]);
    expect(porTenant.join(' ')).toContain('kepler_push_switch');
  });

  it('⛔ la FIRMA también: si no, la pasada decide con una firma que mide cero', async () => {
    const { svc, crudas, porTenant } = fakes();
    await (svc as unknown as { firma: () => Promise<string> }).firma();
    expect(crudas).toEqual([]);
    expect(porTenant.join(' ')).toContain('finance.order_authorizations');
  });

  it('⛔ CONTROL: el servicio ya NO recibe la conexión cruda — lo que no está no se usa por error', () => {
    expect(AutorizacionPorEventoService.length).toBe(6);
  });
});
