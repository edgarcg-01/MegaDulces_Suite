import { GoneException } from '@nestjs/common';
import { PosFacturaPublicaService } from './pos-factura-publica.controller';
import { hayPedido, insertarPedido, ticketPorHuella, type TicketDelCodigo } from './pos-factura-publica';

/**
 * `[PDV.SEG]` S16 — Un ticket que la cajera devolvió ya no tiene venta que facturar: la página lo dice al abrir y el
 * pedido se rechaza con un 410 que la página distingue del plazo vencido (`motivo: 'devuelto'`).
 */
vi.mock('./pos-factura-publica', async (orig) => ({
  ...(await orig<typeof import('./pos-factura-publica')>()),
  ticketPorHuella: vi.fn(), hayPedido: vi.fn(), insertarPedido: vi.fn(),
}));

const CODIGO = 'AbCdEfGhIjKlMnOpQrStUv';
const HOY = new Date('2026-12-21T12:00:00-06:00');
const ticket = (extra: Partial<TicketDelCodigo>): TicketDelCodigo => ({
  event_id: 'ev-1', device_id: 'dv-1', folio: 'P-000001', cliente_rfc: 'AAA010101AA1', warehouse_code: '04', fecha: '2026-12-21',
  total_con_impuestos: 100, practica: true, ...extra,
});
const servicio = () => new PosFacturaPublicaService({ run: async (_t: string, f: (trx: unknown) => unknown) => f({}) } as never);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(hayPedido).mockResolvedValue(false);
  vi.mocked(insertarPedido).mockResolvedValue(true);
});

describe('[PDV.SEG] S16 la factura de un ticket devuelto', () => {
  it('al abrir la liga: devuelto gana sobre «ya tiene» y sobre el plazo', async () => {
    vi.mocked(ticketPorHuella).mockResolvedValue(ticket({ devuelto: true }));
    expect((await servicio().consultar(CODIGO, HOY)).solicitud).toBe('devuelto');
    vi.mocked(hayPedido).mockResolvedValue(true);
    expect((await servicio().consultar(CODIGO, HOY)).solicitud).toBe('devuelto');
    expect((await servicio().consultar(CODIGO, new Date('2026-12-30T12:00:00-06:00'))).solicitud).toBe('devuelto');
  });

  it('CONTROL: sin devolución, la liga sigue disponible', async () => {
    vi.mocked(ticketPorHuella).mockResolvedValue(ticket({ devuelto: false }));
    expect((await servicio().consultar(CODIGO, HOY)).solicitud).toBe('disponible');
  });

  it('NEGATIVA: el pedido de un ticket devuelto se rechaza con 410 y motivo «devuelto», y no se guarda', async () => {
    vi.mocked(ticketPorHuella).mockResolvedValue(ticket({ devuelto: true }));
    const e = await servicio().pedir(CODIGO, { aviso_aceptado: true }, HOY).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(GoneException);
    expect((e as GoneException).getResponse()).toMatchObject({ motivo: 'devuelto', message: expect.stringMatching(/se devolvió/) });
    expect(insertarPedido).not.toHaveBeenCalled();
  });

  it('CONTROL: el plazo vencido sigue siendo 410 SIN motivo «devuelto»', async () => {
    vi.mocked(ticketPorHuella).mockResolvedValue(ticket({ devuelto: false, fecha: '2026-12-10' }));
    const e = await servicio().pedir(CODIGO, { aviso_aceptado: true }, HOY).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(GoneException);
    expect(JSON.stringify((e as GoneException).getResponse())).not.toMatch(/devuelto/);
  });
});
