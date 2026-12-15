import { BadRequestException } from '@nestjs/common';
import { CommercialVendorRoutesService } from './commercial-vendor-routes.service';
import { ADELANTO_MAX_MS, ATRASO_MAX_MS, diaMxSql, horaDelTelefono } from './hora-del-telefono';

/**
 * `[VTK.31]` La visita que el teléfono guardó sin señal se registra con su hora REAL y reintentar no
 * duplica. Negativas: sin hora todo sigue como antes (now()); una hora del futuro, de hace más de 72 h
 * o ilegible es 400; el reintento con la misma hora NO inserta otra visita.
 */
const CID = '44444444-4444-4444-4444-444444444444';
const YO = '11111111-1111-1111-1111-111111111111';

/** Knex de mentira: `first()` de vendor_visits contesta en orden lo que se le da; registra cada consulta. */
function armar(visitas: Array<Record<string, unknown> | undefined> = []) {
  const inserts: Record<string, unknown>[] = [];
  const updates: Record<string, unknown>[] = [];
  const consultas: Array<{ where: unknown[]; raw: unknown[] }> = [];
  const cola = [...visitas];
  const tabla = (nombre: string) => {
    const reg = { where: [] as unknown[], raw: [] as unknown[] };
    const q: any = {};
    q.where = (o: unknown) => { reg.where.push(o); return q; };
    q.whereNull = (c: unknown) => { reg.where.push({ null: c }); return q; };
    q.whereRaw = (s: unknown, b: unknown) => { reg.raw.push([s, b]); return q; };
    q.orderBy = () => q;
    q.first = async () => {
      if (nombre === 'commercial.customers') return { id: CID, latitude: '19.4', longitude: '-99.1' };
      consultas.push(reg);
      return cola.shift();
    };
    q.insert = (o: Record<string, unknown>) => { inserts.push(o); return { returning: async () => [{ id: 'nueva', ...o }] }; };
    q.update = (o: Record<string, unknown>) => { updates.push(o); return { returning: async () => [{ id: 'abierta', ...o }] }; };
    return q;
  };
  const trx: any = Object.assign(tabla, { raw: (s: string) => s, fn: { now: () => 'now()' } });
  const tk = { run: vi.fn(async (fn: (t: unknown) => unknown) => fn(trx)) };
  const ctx = { get: () => ({ tenantId: 't', userId: YO }) };
  const svc = new CommercialVendorRoutesService(tk as any, ctx as any);
  (svc as any).locate = vi.fn(async () => null);
  return { svc, inserts, updates, consultas };
}

const haceHoras = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

describe('horaDelTelefono', () => {
  const ahora = new Date('2026-11-23T20:00:00Z');
  it('sin hora: null (el servidor usa now(), como siempre)', () => {
    expect(horaDelTelefono(undefined, ahora)).toBeNull();
    expect(horaDelTelefono('', ahora)).toBeNull();
    expect(horaDelTelefono(null, ahora)).toBeNull();
  });
  it('una hora de hace horas se acepta tal cual', () => {
    expect(horaDelTelefono('2026-11-23T16:00:00.123Z', ahora)!.toISOString()).toBe('2026-11-23T16:00:00.123Z');
  });
  it('tolera un reloj adelantado hasta 2 min', () => {
    expect(horaDelTelefono(new Date(ahora.getTime() + ADELANTO_MAX_MS).toISOString(), ahora)).not.toBeNull();
  });
  it.each([
    ['ilegible', 'mañana'],
    ['del futuro', new Date(ahora.getTime() + ADELANTO_MAX_MS + 1_000).toISOString()],
    ['de hace más de 72 h', new Date(ahora.getTime() - ATRASO_MAX_MS - 1_000).toISOString()],
  ])('NEGATIVA: %s es 400', (_n, valor) => {
    expect(() => horaDelTelefono(valor, ahora)).toThrow(BadRequestException);
  });
  it('el día se compara contra la hora real (con binding), o contra now() sin ella', () => {
    expect(diaMxSql('visited_at', null)).toEqual({ sql: expect.stringContaining('now()'), bindings: [] });
    const d = diaMxSql('visited_at', new Date('2026-11-22T16:00:00Z'));
    expect(d.sql).not.toContain('now()');
    expect(d.bindings).toEqual(['2026-11-22T16:00:00.000Z']);
  });
});

describe('checkIn con la hora del teléfono', () => {
  it('NEGATIVA: sin hora, igual que antes — busca la abierta de HOY por now() e inserta sin visited_at', async () => {
    const { svc, inserts, consultas } = armar([undefined]);
    await svc.checkIn({ customer_id: CID });
    expect(consultas).toHaveLength(1); // no hubo búsqueda por hora exacta
    expect(String((consultas[0].raw[0] as unknown[])[0])).toContain('now()');
    expect(inserts[0]).not.toHaveProperty('visited_at');
  });

  it('⭐ la llegada guardada sin señal se inserta con SU hora y el día se busca por esa hora', async () => {
    const real = haceHoras(5);
    const { svc, inserts, consultas } = armar([undefined, undefined]);
    const r: any = await svc.checkIn({ customer_id: CID, visited_at: real });
    expect(inserts).toHaveLength(1);
    expect(inserts[0].visited_at).toBe(new Date(real).toISOString());
    expect(consultas[1].raw[0]).toEqual([expect.not.stringContaining('now()'), [new Date(real).toISOString()]]);
    expect(r.reused).toBe(false);
  });

  it('⭐ NEGATIVA: el reintento con la misma hora NO inserta otra visita', async () => {
    const real = haceHoras(5);
    const { svc, inserts, consultas } = armar([{ id: 'ya', visited_at: real, latitude: '19.4', longitude: '-99.1' }]);
    const r: any = await svc.checkIn({ customer_id: CID, visited_at: real });
    expect(inserts).toHaveLength(0);
    expect(r.id).toBe('ya');
    expect(r.reused).toBe(true);
    expect(consultas[0].where[0]).toMatchObject({ visited_at: new Date(real).toISOString() });
  });

  it('NEGATIVA: una hora de hace más de 72 h es 400 y no toca la base', async () => {
    const { svc, inserts } = armar();
    await expect(svc.checkIn({ customer_id: CID, visited_at: haceHoras(73) })).rejects.toThrow(BadRequestException);
    expect(inserts).toHaveLength(0);
  });
});

describe('finishVisit con la hora del teléfono', () => {
  it('NEGATIVA: sin horas, igual que antes — cierra con now()', async () => {
    const { svc, updates } = armar([{ id: 'abierta' }]);
    await svc.finishVisit({ customer_id: CID, no_sale_reason: 'cerrado' });
    expect(updates[0].ended_at).toBe('now()');
  });

  it('⭐ cierra la llegada EXACTA que subió el teléfono, con la hora real del cierre', async () => {
    const llegada = haceHoras(5);
    const cierre = haceHoras(4.9);
    const { svc, updates, consultas } = armar([undefined, { id: 'abierta' }]);
    await svc.finishVisit({ customer_id: CID, no_sale_reason: 'cerrado', visited_at: llegada, ended_at: cierre });
    expect(consultas[0].where[0]).toMatchObject({ ended_at: new Date(cierre).toISOString() }); // ¿ya estaba?
    expect(consultas[1].where[0]).toMatchObject({ visited_at: new Date(llegada).toISOString() });
    expect(updates[0].ended_at).toBe(new Date(cierre).toISOString());
  });

  it('⭐ NEGATIVA: el reintento del mismo cierre NO crea otra visita ni la vuelve a cerrar', async () => {
    const cierre = haceHoras(4);
    const { svc, inserts, updates } = armar([{ id: 'cerrada', ended_at: cierre }]);
    const r: any = await svc.finishVisit({ customer_id: CID, no_sale_reason: 'cerrado', ended_at: cierre });
    expect(inserts).toHaveLength(0);
    expect(updates).toHaveLength(0);
    expect(r.reused).toBe(true);
  });

  it('sin llegada subida, la visita nace a la hora real de la llegada (no a la de subida)', async () => {
    const llegada = haceHoras(6);
    const { svc, inserts } = armar([undefined, undefined]);
    await svc.finishVisit({ customer_id: CID, no_sale_reason: 'cerrado', visited_at: llegada, ended_at: haceHoras(5.9) });
    expect(inserts[0].visited_at).toBe(new Date(llegada).toISOString());
  });

  it('NEGATIVA: una llegada posterior al cierre es 400', async () => {
    const { svc } = armar();
    await expect(
      svc.finishVisit({ customer_id: CID, no_sale_reason: 'cerrado', visited_at: haceHoras(1), ended_at: haceHoras(2) }),
    ).rejects.toThrow(BadRequestException);
  });
});
