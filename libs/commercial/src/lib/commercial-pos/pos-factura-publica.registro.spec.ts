import { BadRequestException } from '@nestjs/common';
import { PosFacturaPublicaService } from './pos-factura-publica.controller';
import { celularDeMexico } from '@megadulces/contracts/pos/protocolo-caja';
import { datosDelUltimoCfdi, hayPedido, insertarPedido, rfcProbados, ticketPorHuella, type TicketDelCodigo } from './pos-factura-publica';

/**
 * `[PDV.VAL]` R1d — «Guardar mis datos para mis próximas compras» con el celular. Queda como solicitud en el pedido (la
 * confirma la sucursal); el celular sólo se guarda si el cliente pidió registrarse (S11: lo mínimo).
 */
vi.mock('./pos-factura-publica', async (orig) => ({
  ...(await orig<typeof import('./pos-factura-publica')>()),
  ticketPorHuella: vi.fn(), hayPedido: vi.fn(), datosDelUltimoCfdi: vi.fn(), rfcProbados: vi.fn(), insertarPedido: vi.fn(),
}));

const CODIGO = 'AbCdEfGhIjKlMnOpQrStUv';
const RFC = 'AAA010101AA1';
const HOY = new Date('2026-12-19T12:00:00-06:00');
const ticket: TicketDelCodigo = {
  event_id: 'ev-1', device_id: 'dv-1', folio: 'P-000001', cliente_rfc: null, warehouse_code: '04', fecha: '2026-12-19',
  total_con_impuestos: 100, practica: true,
};
const servicio = () => new PosFacturaPublicaService({ run: async (_t: string, f: (trx: unknown) => unknown) => f({}) } as never);
const guardado = () => vi.mocked(insertarPedido).mock.calls[0][2];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ticketPorHuella).mockResolvedValue(ticket);
  vi.mocked(hayPedido).mockResolvedValue(false);
  vi.mocked(rfcProbados).mockResolvedValue(1);
  vi.mocked(insertarPedido).mockResolvedValue(true);
  vi.mocked(datosDelUltimoCfdi).mockResolvedValue({ rfc: RFC, razon_social: 'X', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000' });
});

describe('[PDV.VAL] R1d guardar los datos con el celular', () => {
  it('el celular como lo teclean, a sus 10 dígitos; otro largo no es un celular de México', () => {
    expect(celularDeMexico('353 123 4567')).toBe('3531234567');
    expect(celularDeMexico('+52 1 353-123-4567')).toBe('3531234567');
    expect(celularDeMexico('+52 3531234567')).toBe('3531234567');
    expect(celularDeMexico('35312345')).toBeNull();
    expect(celularDeMexico('')).toBeNull();
    expect(celularDeMexico(undefined)).toBeNull();
  });

  it('con «guardar mis datos», el pedido lleva el registro y el celular limpio', async () => {
    await servicio().pedir(CODIGO, { aviso_aceptado: true, rfc: RFC, registrar: true, celular: '353-123-4567' }, HOY);
    expect(guardado()).toMatchObject({ registrar: true, celular: '3531234567' });
  });

  it('sin «guardar mis datos», el celular NO se guarda aunque llegue (sólo lo mínimo)', async () => {
    await servicio().pedir(CODIGO, { aviso_aceptado: true, rfc: RFC, celular: '3531234567' }, HOY);
    expect(guardado()).toMatchObject({ registrar: false, celular: null });
  });

  it('NEGATIVA: «guardar mis datos» sin un celular de 10 números no guarda nada', async () => {
    for (const celular of [undefined, '', '35312345']) {
      await expect(servicio().pedir(CODIGO, { aviso_aceptado: true, rfc: RFC, registrar: true, celular }, HOY)).rejects.toThrow(BadRequestException);
    }
    expect(insertarPedido).not.toHaveBeenCalled();
  });
});
