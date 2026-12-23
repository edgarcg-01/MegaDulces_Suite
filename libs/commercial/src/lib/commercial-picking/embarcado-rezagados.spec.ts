import { DIAS_REZAGO, EmbarcadoKeplerService, porQueNoSeEmbarca } from './embarcado-kepler.service';

/**
 * `[GP.12.6]` El pedido que se quedaba sin EMBARCADO: al terminar la carga su CHECADO seguía `pendiente`, el reintento lo
 * escribía después y nadie volvía a terminar esa carga. `encolarRezagados` lo recoge en la pasada de embarcado.
 * Lo que la base garantiza (RLS, únicos, el JOIN real) lo prueba la simulación contra Postgres
 * (`gp-12-6-reintento-por-evento.simulacion.it.spec.ts`, escenario 5).
 */
function knexFalso(responde: (tabla: string, ops: string[]) => unknown, raw: (sql: string, b?: unknown[]) => unknown) {
  const log: { tabla: string; ops: string[]; args: unknown[][] }[] = [];
  const sqls: { sql: string; b?: unknown[] }[] = [];
  const trx = ((tabla: string) => {
    const e = { tabla, ops: [] as string[], args: [] as unknown[][] };
    log.push(e);
    const q: Record<string, unknown> = {};
    for (const m of ['where', 'first', 'insert', 'onConflict', 'ignore', 'returning']) {
      q[m] = (...a: unknown[]) => { e.ops.push(m); e.args.push(a); return q; };
    }
    q['then'] = (ok: (v: unknown) => unknown, ko: (x: unknown) => unknown) => Promise.resolve().then(() => responde(tabla, e.ops)).then(ok, ko);
    return q;
  }) as unknown as Record<string, unknown> & ((t: string) => unknown);
  trx.raw = async (sql: string, b?: unknown[]) => { sqls.push({ sql, b }); return raw(sql, b); };
  trx.fn = { now: () => 'now()' };
  return { trx, log, sqls };
}

const rezagado = (check_id: string) => ({
  load_id: 'L1', check_id, finished_by: 'quien-termino', finished_at: '2026-12-18T17:00:00Z',
  status: 'escrito', branch: '01', order_series: 1, order_folio: '0002781', lines: 3,
});

function servicio(filas: ReturnType<typeof rezagado>[], encendida: boolean) {
  const { trx, log, sqls } = knexFalso(
    (tabla, ops) => {
      if (tabla === 'commercial.kepler_push_switch') return { encendida, tope_dia: 1 };
      if (tabla === 'commercial.order_ship_kepler_writes' && ops.includes('insert')) return [{ id: 'nuevo' }];
      return [];
    },
    (sql) => (/vehicle_load_orders/.test(sql) ? { rows: filas } : { rows: [{ hay: true }] }),
  );
  const svc = new EmbarcadoKeplerService({} as never, {} as never);
  return { run: () => svc.encolarRezagados(trx as never, 'T'), log, sqls };
}

describe('[GP.12.6] encolarRezagados: el CHECADO que llegó tarde también embarca', () => {
  it('encola el pedido a nombre de quien terminó la carga y con su hora', async () => {
    const { run, log } = servicio([rezagado('c1')], true);
    expect(await run()).toBe(1);
    const ins = log.filter((l) => l.tabla === 'commercial.order_ship_kepler_writes' && l.ops.includes('insert'));
    expect(ins).toHaveLength(1);
    expect(ins[0].args[0][0]).toMatchObject({
      tenant_id: 'T', load_id: 'L1', check_id: 'c1', branch: '01', order_series: 1, order_folio: '0002781', lines: 3,
      shipped_by: 'quien-termino', shipped_at: '2026-12-18T17:00:00Z', created_by: 'quien-termino',
    });
    // Idempotente: dos pasadas a la vez no lo duplican.
    expect(ins[0].ops).toEqual(expect.arrayContaining(['onConflict', 'ignore']));
  });

  it('con el interruptor de embarcado apagado no encola nada', async () => {
    const { run, log } = servicio([rezagado('c1')], false);
    expect(await run()).toBe(0);
    expect(log.some((l) => l.ops.includes('insert'))).toBe(false);
  });

  it('sólo busca cargas terminadas, checados escritos, sin embarcado todavía y de los últimos días', async () => {
    const { run, sqls } = servicio([], true);
    expect(await run()).toBe(0);
    const q = sqls.find((s) => /vehicle_load_orders/.test(s.sql))!;
    expect(q.sql).toMatch(/l\.status = 'terminada'/);
    expect(q.sql).toMatch(/w\.status = 'escrito'/);
    expect(q.sql).toMatch(/o\.removed_at IS NULL/);
    expect(q.sql).toMatch(/NOT EXISTS \(SELECT 1 FROM commercial\.order_ship_kepler_writes/);
    expect(q.b).toContain(String(DIAS_REZAGO));
  });

  it('sin las bandejas (migración no aplicada) no consulta nada', async () => {
    const { trx, sqls } = knexFalso(() => [], () => ({ rows: [{ hay: false }] }));
    const svc = new EmbarcadoKeplerService({} as never, {} as never);
    expect(await svc.encolarRezagados(trx as never, 'T')).toBe(0);
    expect(sqls.some((s) => /vehicle_load_orders/.test(s.sql))).toBe(false);
  });
});

describe('[GP.12.6] la pasada de embarcado recoge los rezagados antes de escribir', () => {
  function conTk(rezagados: () => Promise<number>) {
    const orden: string[] = [];
    const trx = Object.assign(() => undefined, { raw: async () => { orden.push('bandeja'); return { rows: [{ hay: false }] }; } });
    const tk = { run: async (_t: string, fn: (x: unknown) => Promise<unknown>) => fn(trx) };
    const svc = new EmbarcadoKeplerService(tk as never, {} as never);
    svc.encolarRezagados = vi.fn(async () => { orden.push('rezagados'); return rezagados(); });
    return { svc, orden };
  }

  it('primero los rezagados, después la bandeja', async () => {
    const { svc, orden } = conTk(async () => 1);
    await svc.pasada('T', '2026-12-18');
    expect(orden[0]).toBe('rezagados');
    expect(orden).toContain('bandeja');
  });

  it('si recoger los rezagados falla, la pasada sigue', async () => {
    const { svc, orden } = conTk(async () => { throw new Error('se cayó'); });
    const r = await svc.pasada('T', '2026-12-18');
    expect(orden).toContain('bandeja');
    expect(r.candidatos).toBe(0);
  });
});

describe('[GP.12.6] porQueNoSeEmbarca con el CHECADO todavía pendiente', () => {
  const P = (status: string) => ({ check_id: 'c', checado: { status, branch: '01', order_series: 1, order_folio: '0000001', lines: 2 } });
  it('no entra al terminar la carga, y dice que entra solo cuando se escriba', () => {
    for (const s of ['pendiente', 'escribiendo']) {
      const m = porQueNoSeEmbarca(P(s), { encendida: true });
      expect(m).toContain(s);
      expect(m).toContain('entra solo');
    }
  });
  it('rechazado o en duda sigue siendo «se recaptura en Kepler»', () => {
    expect(porQueNoSeEmbarca(P('rechazado'), { encendida: true })).toContain('se recaptura');
    expect(porQueNoSeEmbarca(P('en_duda'), { encendida: true })).toContain('se recaptura');
  });
});
