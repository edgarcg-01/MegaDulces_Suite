import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { SellerSalesService } from './seller-sales.service';

/** `[MCP.92]` Lo que no se puede medir se dice con palabras de la vendedora, y la persona sale de la sesión. */
const YO = '11111111-1111-1111-1111-111111111111';
const armar = (o: { ruta?: { value: string; route_kind: string; erp_vendor_code: string | null }; kepler?: 'falla' | 'vacio'; userId?: string | null } = {}) => {
  const ruta = o.ruta ?? { value: '9V900 PRUEBA', route_kind: 'vecinal', erp_vendor_code: '9V900' };
  const tabla = (nombre: string) => {
    const q: Record<string, unknown> = {};
    for (const k of ['join', 'where', 'whereIn', 'whereNull', 'select', 'distinct', 'orderBy']) q[k] = () => q;
    const filas = nombre.startsWith('public.daily_assignments')
      ? [1, 2, 3, 4, 5, 6, 7].map((day_of_week) => ({ user_id: YO, day_of_week, route: ruta.value })) : [];
    q['first'] = async () => undefined;
    q['then'] = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(filas).then(ok, ko);
    return q;
  };
  const trx = Object.assign(tabla, {
    raw: async (sql: string) => {
      if (sql.includes('trade.catalogs')) return { rows: [ruta] };
      if (sql.includes('v_kepler_vecinal') && o.kepler === 'falla') throw new Error('relation does not exist');
      return { rows: [] };
    },
    transaction: async (f: (t: unknown) => unknown) => f(trx),
  });
  const userId = o.userId === undefined ? YO : o.userId;
  return new SellerSalesService({ run: (f: (t: unknown) => unknown) => f(trx) } as never, { get: () => ({ userId }) } as never);
};

describe('[MCP.92] SellerSalesService', () => {
  it('ruta con venta en Kepler y sin tickets: es $0 medido, no «sin dato»', async () => {
    expect((await armar().sales('today')).collected).toEqual({ amount: 0, tickets: 0, customers: 0, unmeasured_reason: null });
  });
  it('si Kepler no se puede leer: sin cifra, y lo levantado sigue saliendo', async () => {
    const r = await armar({ kepler: 'falla' }).sales('today');
    expect(r.collected).toMatchObject({ amount: null, unmeasured_reason: expect.stringMatching(/No se pudo leer/) });
    expect(r.raised).toEqual({ orders: 0, amount: 0 });
    expect(await armar({ kepler: 'falla' }).products('today')).toMatchObject({ total: null, products: [] });
  });
  it('camioneta y ruta sin clave dicen cosas distintas, sin nombres de tablas', async () => {
    const camion = (await armar({ ruta: { value: 'RUTA 27', route_kind: 'camion', erp_vendor_code: null } }).sales('today')).collected.unmeasured_reason;
    const sinClave = (await armar({ ruta: { value: 'VECINAL NUEVA', route_kind: 'vecinal', erp_vendor_code: null } }).sales('today')).collected.unmeasured_reason;
    expect(camion).toMatch(/no se cobra en Kepler/);
    expect(sinClave).toMatch(/falta su clave/);
    expect(`${camion} ${sinClave}`).not.toMatch(/trade\.|analytics\.|erp_/);
  });
  it('periodo malo = 400; sin sesión = 401', async () => {
    await expect(armar().sales('custom', '2026-12-31', '2026-12-01')).rejects.toBeInstanceOf(BadRequestException);
    await expect(armar({ userId: null }).sales('today')).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
