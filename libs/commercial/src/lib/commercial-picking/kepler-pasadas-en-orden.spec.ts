import { KeplerPasadasService, pasadasEnOrden } from './kepler-pasadas-en-orden.service';

const logger = { error: vi.fn() };

/** Un servicio falso con `pasada`, que anota en `orden` cuándo empieza y cuándo termina. */
function falso(nombre: string, orden: string[], opts: { falla?: boolean; espera?: Promise<void> } = {}) {
  return {
    pasada: vi.fn(async () => {
      orden.push(`${nombre}:inicia`);
      if (opts.espera) await opts.espera;
      if (opts.falla) throw new Error(`${nombre} sin red`);
      orden.push(`${nombre}:termina`);
    }),
  };
}

describe('[GP.12.6] pasadasEnOrden', () => {
  it('corre surtido → checado → embarcado, una después de otra', async () => {
    const orden: string[] = [];
    const r = await pasadasEnOrden([
      { etapa: 'surtido', pasada: falso('s', orden).pasada },
      { etapa: 'checado', pasada: falso('c', orden).pasada },
      { etapa: 'embarcado', pasada: falso('e', orden).pasada },
    ], 't1', logger);
    expect(orden).toEqual(['s:inicia', 's:termina', 'c:inicia', 'c:termina', 'e:inicia', 'e:termina']);
    expect(r).toEqual({ corridas: ['surtido', 'checado', 'embarcado'], fallidas: [] });
  });

  it('una que falla no frena a las siguientes, y se dice cuál', async () => {
    const orden: string[] = [];
    logger.error.mockClear();
    const r = await pasadasEnOrden([
      { etapa: 'surtido', pasada: falso('s', orden, { falla: true }).pasada },
      { etapa: 'checado', pasada: falso('c', orden).pasada },
    ], 't1', logger);
    expect(r).toEqual({ corridas: ['checado'], fallidas: ['surtido'] });
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('surtido'));
  });

  it('sin servicio de una etapa, se salta (no es una falla)', async () => {
    const orden: string[] = [];
    const r = await pasadasEnOrden([{ etapa: 'surtido' }, { etapa: 'checado', pasada: falso('c', orden).pasada }], 't1', logger);
    expect(r).toEqual({ corridas: ['checado'], fallidas: [] });
  });
});

describe('[GP.12.6] KeplerPasadasService.correr', () => {
  it('pasa el tenant a las tres pasadas', async () => {
    const orden: string[] = [];
    const [s, c, e] = [falso('s', orden), falso('c', orden), falso('e', orden)];
    await new KeplerPasadasService(s as never, c as never, e as never).correr('t1', 'prueba');
    for (const x of [s, c, e]) expect(x.pasada).toHaveBeenCalledWith('t1');
  });

  it('dos disparos a la vez no corren dos vueltas juntas: la segunda pide UNA vuelta más', async () => {
    const orden: string[] = [];
    let soltar!: () => void;
    const espera = new Promise<void>((r) => { soltar = r; });
    const s = falso('s', orden, { espera });
    const svc = new KeplerPasadasService(s as never, undefined, undefined);
    const a = svc.correr('t1', 'acto 1');
    const b = svc.correr('t1', 'acto 2');
    const c = svc.correr('t1', 'acto 3');
    expect(s.pasada).toHaveBeenCalledTimes(1); // nadie corre en paralelo
    soltar();
    await Promise.all([a, b, c]);
    expect(s.pasada).toHaveBeenCalledTimes(2); // la vuelta actual + UNA más, no una por disparo
    expect(orden.filter((x) => x === 's:inicia')).toHaveLength(2);
  });

  it('al terminar se puede volver a disparar', async () => {
    const orden: string[] = [];
    const s = falso('s', orden);
    const svc = new KeplerPasadasService(s as never);
    await svc.correr('t1', 'uno');
    await svc.correr('t1', 'dos');
    expect(s.pasada).toHaveBeenCalledTimes(2);
  });

  it('una falla no deja trabado al tenant', async () => {
    const orden: string[] = [];
    const s = falso('s', orden, { falla: true });
    const svc = new KeplerPasadasService(s as never);
    await svc.correr('t1', 'uno');
    await svc.correr('t1', 'dos');
    expect(s.pasada).toHaveBeenCalledTimes(2);
  });

  it('esperar no pide otra vuelta: sólo espera la que corre', async () => {
    const orden: string[] = [];
    let soltar!: () => void;
    const espera = new Promise<void>((r) => { soltar = r; });
    const s = falso('s', orden, { espera });
    const svc = new KeplerPasadasService(s as never);
    await svc.esperar('t1'); // sin vuelta en curso: regresa de inmediato
    const a = svc.correr('t1', 'acto');
    const b = svc.esperar('t1');
    soltar();
    await Promise.all([a, b]);
    expect(s.pasada).toHaveBeenCalledTimes(1);
  });

  it('tenants distintos no se esperan entre sí', async () => {
    const orden: string[] = [];
    let soltar!: () => void;
    const espera = new Promise<void>((r) => { soltar = r; });
    const s = { pasada: vi.fn(async (t: string) => { if (t === 't1') await espera; orden.push(t); }) };
    const svc = new KeplerPasadasService(s as never);
    const a = svc.correr('t1', 'x');
    await svc.correr('t2', 'y');
    expect(orden).toEqual(['t2']);
    soltar();
    await a;
  });
});
