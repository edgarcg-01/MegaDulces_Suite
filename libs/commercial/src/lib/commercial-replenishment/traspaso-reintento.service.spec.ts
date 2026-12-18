// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver requisicion-oc.spec.ts).
import { BadRequestException } from '@nestjs/common';
import { MOTIVO_TRASPASO_NO_EJECUTADO } from './traspaso-no-ejecutado';
import { REINTENTO_SQL, TraspasoReintentoService, detieneLaSucursal } from './traspaso-reintento.service';

/**
 * `[PQ.198]` DT38 + DT39 — la tarea del worker: cierra lo vencido después de preguntarle a Kepler, y reintenta
 * lo que sigue en plazo por el mismo `pushToKepler` del botón. Con dobles: la consulta de verdad la prueba la
 * base (`test-newdb-traspaso-no-ejecutado.js`).
 */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const AHORA = new Date('2026-12-17T18:00:00Z');

interface Opciones {
  lista?: boolean;
  candidatos?: Array<{ id: string; folio: string; origen: string | null }>;
  reintento?: Array<{ id: string; folio: string; origen: string | null }>;
  buscar?: ((suc: string, folios: string[]) => Promise<unknown>) | null;
  push?: (id: string) => Promise<{ ya_estaba?: boolean }>;
}

function armar(o: Opciones = {}) {
  const updates: Array<{ id: unknown; set: Record<string, unknown> }> = [];
  const raws: string[] = [];
  const trx: any = () => {
    const w: Record<string, unknown> = {};
    const b: any = {
      where: (x: Record<string, unknown>) => { Object.assign(w, x); return b; },
      whereNull: () => b, whereRaw: () => b,
      update: async (set: Record<string, unknown>) => { updates.push({ id: w['id'], set }); return 1; },
    };
    return b;
  };
  trx.fn = { now: () => 'NOW()' };
  trx.raw = async (sql: string) => {
    raws.push(sql);
    if (sql.includes('?::timestamptz >=')) {
      return { rows: (o.candidatos ?? []).map((c) => ({ ...c, requested_by_branch: true, kepler_error: null, aprobada: new Date('2026-12-15T18:00:00Z') })) };
    }
    if (sql === REINTENTO_SQL) return { rows: o.reintento ?? [] };
    return { rows: [] };
  };
  const tk = { run: async (_t: string, fn: (t: unknown) => unknown) => fn(trx), global: vi.fn() };
  const ctxRuns: Array<{ tenantId: string; roleName: string }> = [];
  const tenantCtx = { run: (c: { tenantId: string; roleName: string }, fn: () => unknown) => { ctxRuns.push(c); return fn(); } };
  const pushToKepler = vi.fn(o.push ?? (async () => ({ ya_estaba: false })));
  const motor = { envioColLista: vi.fn(async () => o.lista ?? true), pushToKepler };
  const buscarTraspasos = o.buscar === null ? undefined : vi.fn(o.buscar ?? (async () => ({ estado: 'contesto', encontrados: new Map() })));
  const sink = { entregar: vi.fn(), disponible: async () => true, buscarTraspasos };
  const svc = new TraspasoReintentoService(tk as never, tenantCtx as never, motor as never, sink as never);
  return { svc, updates, raws, pushToKepler, buscarTraspasos, ctxRuns, tk };
}

describe('[PQ.198] el cierre pregunta a Kepler antes de cerrar (DT39)', () => {
  it('⭐ liga lo que Kepler tiene, cierra lo que no, y deja por confirmar lo que no contestó', async () => {
    const { svc, updates, buscarTraspasos } = armar({
      candidatos: [
        { id: 'a', folio: 'RQ-1', origen: '08' }, { id: 'b', folio: 'RQ-2', origen: '08' },
        { id: 'c', folio: 'RQ-3', origen: null }, { id: 'd', folio: 'RQ-4', origen: '07' },
      ],
      buscar: async (suc) => (suc === '08'
        ? { estado: 'contesto', encontrados: new Map([['RQ-1', { folio: '0002001', cancelado: false }]]) }
        : { estado: 'sin_respuesta', motivo: 'timeout' }),
    });
    const r = await svc.corrida(TENANT, AHORA);
    expect(r.cierre).toEqual({ cerrados: 2, ligados: 1, por_confirmar: 1, sin_tocar: 0 });
    // Una consulta por servidor, con todos sus folios; el que no tiene clave no se pregunta.
    expect(buscarTraspasos).toHaveBeenCalledTimes(2);
    expect(buscarTraspasos).toHaveBeenCalledWith('08', ['RQ-1', 'RQ-2']);
    expect(buscarTraspasos).toHaveBeenCalledWith('07', ['RQ-4']);
    const por = Object.fromEntries(updates.map((u) => [u.id, u.set]));
    expect(por['a']).toMatchObject({ estado: 'ordered', kepler_folio: '0002001' });
    expect(por['b']).toMatchObject({ estado: 'cancelled' });
    expect(String(por['c']['rejection_reason'])).toContain('El almacén que surte no tiene clave de Kepler');
    expect(por['d']).toEqual({ kepler_push_status: 'unconfirmed', updated_at: 'NOW()' });
  });

  it('el cancelado en Kepler se cierra con su folio en el motivo, sin ligarse', async () => {
    const { svc, updates } = armar({
      candidatos: [{ id: 'a', folio: 'RQ-1', origen: '08' }],
      buscar: async () => ({ estado: 'contesto', encontrados: new Map([['RQ-1', { folio: '0001597', cancelado: true }]]) }),
    });
    await svc.corrida(TENANT, AHORA);
    expect(updates[0].set).toMatchObject({ estado: 'cancelled' });
    expect(String(updates[0].set['rejection_reason'])).toContain('lo tiene cancelado (pedido 0001597)');
    expect(updates[0].set).not.toHaveProperty('kepler_folio');
  });

  it('⛔ sin la búsqueda en Kepler (despliegue sin el método) nada se cierra: todo queda por confirmar', async () => {
    const { svc, updates } = armar({ candidatos: [{ id: 'a', folio: 'RQ-1', origen: '08' }], buscar: null });
    const r = await svc.corrida(TENANT, AHORA);
    expect(r.cierre).toEqual({ cerrados: 0, ligados: 0, por_confirmar: 1, sin_tocar: 0 });
    expect(updates.every((u) => u.set['estado'] === undefined)).toBe(true);
  });

  it('un servidor que la Suite no tiene se cierra: la Suite no pudo haber escrito ahí', async () => {
    const { svc, updates } = armar({
      candidatos: [{ id: 'a', folio: 'RQ-1', origen: '09' }],
      buscar: async () => ({ estado: 'sin_servidor', motivo: 'La Suite no tiene conexión con el Kepler 09' }),
    });
    await svc.corrida(TENANT, AHORA);
    expect(updates[0].set).toMatchObject({ estado: 'cancelled' });
    expect(String(updates[0].set['rejection_reason']).startsWith(MOTIVO_TRASPASO_NO_EJECUTADO)).toBe(true);
  });
});

describe('[PQ.198] el reintento (DT38)', () => {
  it('⭐ reintenta por el mismo pushToKepler del botón, como sistema y en el tenant', async () => {
    const { svc, pushToKepler, ctxRuns } = armar({ reintento: [{ id: 'x', folio: 'RQ-9', origen: '08' }] });
    const r = await svc.corrida(TENANT, AHORA);
    expect(pushToKepler).toHaveBeenCalledWith('x');
    expect(ctxRuns).toEqual([{ tenantId: TENANT, roleName: 'system' }]);
    expect(r).toMatchObject({ intentados: 1, salieron: 1, ya_estaban: 0, no_salieron: 0 });
  });

  it('⛔ la sucursal que topó el día no se sigue intentando en esa corrida; las demás sí', async () => {
    const { svc, pushToKepler } = armar({
      reintento: [{ id: 'x', folio: 'RQ-1', origen: '08' }, { id: 'y', folio: 'RQ-2', origen: '08' }, { id: 'z', folio: 'RQ-3', origen: '07' }],
      push: async (id) => {
        if (id === 'x') throw new BadRequestException('Tope diario del servidor 08: ya van 35 pedidos hoy');
        return { ya_estaba: id === 'z' };
      },
    });
    const r = await svc.corrida(TENANT, AHORA);
    expect(pushToKepler.mock.calls.map((c) => c[0])).toEqual(['x', 'z']);
    expect(r).toMatchObject({ intentados: 2, salieron: 0, ya_estaban: 1, no_salieron: 1 });
    expect(r.detenidas).toHaveLength(1);
  });

  it('un freno de UN traspaso (ya se pidió, caja que no coincide) no detiene a los demás de su sucursal', async () => {
    const { svc, pushToKepler } = armar({
      reintento: [{ id: 'x', folio: 'RQ-1', origen: '08' }, { id: 'y', folio: 'RQ-2', origen: '08' }],
      push: async (id) => { if (id === 'x') throw new BadRequestException('Ya se pidió en Kepler: …'); return {}; },
    });
    await svc.corrida(TENANT, AHORA);
    expect(pushToKepler.mock.calls.map((c) => c[0])).toEqual(['x', 'y']);
  });

  it('qué detiene a la sucursal: tope, Kepler sin contestar o escritura apagada', () => {
    expect(detieneLaSucursal('Tope diario del servidor 08')).toBe(true);
    expect(detieneLaSucursal('El Kepler de CEDIS no contestó (timeout); reintenta desde la ficha.')).toBe(true);
    expect(detieneLaSucursal('La escritura a Kepler de la sucursal 08 (traspaso) está apagada desde la Suite')).toBe(true);
    expect(detieneLaSucursal('Ya se pidió en Kepler: …')).toBe(false);
  });

  it('⛔ lo que se reintenta: en plazo, libre, con su unidad guardada en cada renglón, y a lo más 20', () => {
    const sql = REINTENTO_SQL.replace(/\s+/g, ' ');
    expect(sql).toContain(`r.estado = 'approved' AND r.source_type = 'branch'`);
    expect(sql).toContain('r.kepler_folio IS NULL AND r.oc_folio IS NULL');
    expect(sql).toMatch(/AND now\(\) < \(/);
    expect(sql).toContain(`kepler_push_status IS DISTINCT FROM 'sending'`);
    expect(sql).toContain('l.final_qty > 0 AND l.order_uom IS NULL');
    expect(sql).toContain('ORDER BY r.kepler_push_attempt_at NULLS FIRST');
    expect(sql).toMatch(/LIMIT \?\s*$/);
  });
});

describe('[PQ.198] cuándo no corre', () => {
  it('sin la migración no cierra ni reintenta, y no le habla a Kepler', async () => {
    const { svc, raws, pushToKepler, buscarTraspasos } = armar({ lista: false, candidatos: [{ id: 'a', folio: 'RQ-1', origen: '08' }] });
    await svc.corrida(TENANT, AHORA);
    expect(raws).toEqual([]);
    expect(pushToKepler).not.toHaveBeenCalled();
    expect(buscarTraspasos).not.toHaveBeenCalled();
  });

  it('apagado con DISABLE_CRONS (la API) o ENABLE_TRASPASO_REINTENTO=false', async () => {
    const antes = { d: process.env['DISABLE_CRONS'], e: process.env['ENABLE_TRASPASO_REINTENTO'] };
    try {
      for (const [d, e] of [['true', undefined], [undefined, 'false']] as const) {
        if (d === undefined) delete process.env['DISABLE_CRONS']; else process.env['DISABLE_CRONS'] = d;
        if (e === undefined) delete process.env['ENABLE_TRASPASO_REINTENTO']; else process.env['ENABLE_TRASPASO_REINTENTO'] = e;
        const { svc, tk } = armar();
        await svc.programado();
        expect(tk.global).not.toHaveBeenCalled();
      }
    } finally {
      if (antes.d === undefined) delete process.env['DISABLE_CRONS']; else process.env['DISABLE_CRONS'] = antes.d;
      if (antes.e === undefined) delete process.env['ENABLE_TRASPASO_REINTENTO']; else process.env['ENABLE_TRASPASO_REINTENTO'] = antes.e;
    }
  });

  it('⛔ una corrida a la vez: la segunda, mientras la primera sigue, no arranca', async () => {
    const antes = process.env['DISABLE_CRONS'];
    delete process.env['DISABLE_CRONS'];
    try {
      const { svc, tk } = armar();
      let soltar!: () => void;
      tk.global.mockImplementation(() => ({ where: () => ({ select: () => new Promise<Array<{ id: string }>>((ok) => { soltar = () => ok([]); }) }) }));
      const primera = svc.programado();
      await svc.programado();
      expect(tk.global).toHaveBeenCalledTimes(1);
      soltar();
      await primera;
      // Terminada la primera, la siguiente sí corre.
      tk.global.mockImplementation(() => ({ where: () => ({ select: async () => [] }) }));
      await svc.programado();
      expect(tk.global).toHaveBeenCalledTimes(2);
    } finally {
      if (antes === undefined) delete process.env['DISABLE_CRONS']; else process.env['DISABLE_CRONS'] = antes;
    }
  });
});
