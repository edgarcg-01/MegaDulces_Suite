import { NotFoundException } from '@nestjs/common';
import { PosFacturaPublicaController, PosFacturaPublicaService, tenantDeLaFacturaPublica } from './pos-factura-publica.controller';
import { esCodigoFactura, huellaDeCodigo, MENSAJE_SIN_TICKET, ticketPorHuella } from './pos-factura-publica';

/**
 * `[PDV.VAL]` R1b — La consulta pública del ticket por el código del QR: la puerta (sin sesión, con límite propio) y
 * lo que responde. Lo que la consulta hace con la base lo prueba `pos-factura-publica.it.spec.ts`.
 */
vi.mock('./pos-factura-publica', async (orig) => ({ ...(await orig<typeof import('./pos-factura-publica')>()), ticketPorHuella: vi.fn() }));

const MEGA = '00000000-0000-0000-0000-00000000d01c';
const CODIGO = 'AbCdEfGhIjKlMnOpQrStUv';

function servicio() {
  const tenants: string[] = [];
  const tk = { run: async (t: string, f: (trx: unknown) => unknown) => { tenants.push(t); return f({}); } };
  return { s: new PosFacturaPublicaService(tk as never), tenants };
}

describe('[PDV.VAL] R1b la puerta pública', () => {
  it('no pide sesión, y tiene su propio límite (10 por minuto, como la liga de depósitos)', () => {
    const m = PosFacturaPublicaController.prototype.consultar as object;
    expect(Reflect.getMetadata('isPublic', m)).toBe(true);
    expect(Reflect.getMetadata('THROTTLER:LIMITmedium', m)).toBe(10);
    expect(Reflect.getMetadata('THROTTLER:TTLmedium', m)).toBe(60_000);
  });

  it('el tenant lo fija el servidor: su variable, luego DEFAULT_TENANT_ID, luego Mega Dulces', () => {
    expect(tenantDeLaFacturaPublica({ FACTURA_PUBLICA_TENANT_ID: 'a', DEFAULT_TENANT_ID: 'b' })).toBe('a');
    expect(tenantDeLaFacturaPublica({ DEFAULT_TENANT_ID: 'b' })).toBe('b');
    expect(tenantDeLaFacturaPublica({})).toBe(MEGA);
  });

  it('la huella es la misma que calcula la caja (SHA-256 en hexadecimal, vector del estándar)', () => {
    expect(huellaDeCodigo('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(esCodigoFactura(CODIGO)).toBe(true);
    for (const t of ['', 'P-000001', CODIGO + 'x', CODIGO.slice(1), null, 7]) expect(esCodigoFactura(t), String(t)).toBe(false);
  });
});

describe('[PDV.VAL] R1b lo que responde', () => {
  beforeEach(() => vi.clearAllMocks());

  it('NEGATIVA: un código con otra forma no llega a la base y da el mismo mensaje que uno que no existe (S1, S2)', async () => {
    const { s, tenants } = servicio();
    await expect(s.consultar('P-000001')).rejects.toThrow(new NotFoundException(MENSAJE_SIN_TICKET));
    expect(tenants).toEqual([]);
    vi.mocked(ticketPorHuella).mockResolvedValue(null);
    await expect(s.consultar(CODIGO)).rejects.toThrow(new NotFoundException(MENSAJE_SIN_TICKET));
  });

  it('busca por la HUELLA del código, nunca por el código, con el tenant del servidor', async () => {
    const { s, tenants } = servicio();
    vi.mocked(ticketPorHuella).mockResolvedValue({ warehouse_code: '06', fecha: '2026-12-18', total_con_impuestos: 384.28, practica: true });
    await s.consultar(CODIGO);
    expect(tenants).toEqual([MEGA]);
    expect(vi.mocked(ticketPorHuella).mock.calls[0][1]).toBe(MEGA);
    expect(vi.mocked(ticketPorHuella).mock.calls[0][2]).toBe(huellaDeCodigo(CODIGO));
  });

  it('sólo lo que trae el papel: la sucursal por su nombre, la fecha, el total y si es de práctica (S4)', async () => {
    const { s } = servicio();
    vi.mocked(ticketPorHuella).mockResolvedValue({ warehouse_code: '06', fecha: '2026-12-18', total_con_impuestos: 384.28, practica: true });
    const r = await s.consultar(CODIGO);
    expect(r).toEqual({ sucursal: r.sucursal, fecha: '2026-12-18', total_con_impuestos: 384.28, estado: 'practica' });
    expect(r.sucursal).not.toBe('06');
    vi.mocked(ticketPorHuella).mockResolvedValue({ warehouse_code: '06', fecha: '2026-12-18', total_con_impuestos: 10, practica: false });
    expect((await s.consultar(CODIGO)).estado).toBe('por_confirmar');
  });
});
