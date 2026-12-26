import { NotFoundException } from '@nestjs/common';
import { PosFacturaPublicaController, PosFacturaPublicaService } from './pos-factura-publica.controller';
import { MENSAJE_SIN_TICKET, ticketPorHuella, type TicketDelCodigo } from './pos-factura-publica';
import { regimenesSat, usosCfdiSat } from '../customer-onboarding/catalogos-sat';

/**
 * `[PDV.VAL]` R1d — Los catálogos del SAT para el cliente nuevo de la página pública. Son datos públicos, pero la puerta
 * es la misma: sin sesión, con límite propio, y sólo con un código de ticket válido (S1, S2).
 */
vi.mock('./pos-factura-publica', async (orig) => ({
  ...(await orig<typeof import('./pos-factura-publica')>()),
  ticketPorHuella: vi.fn(),
}));
vi.mock('../customer-onboarding/catalogos-sat', async (orig) => ({
  ...(await orig<typeof import('../customer-onboarding/catalogos-sat')>()),
  regimenesSat: vi.fn(), usosCfdiSat: vi.fn(),
}));

const CODIGO = 'AbCdEfGhIjKlMnOpQrStUv';
const ticket: TicketDelCodigo = {
  event_id: 'ev-1', device_id: 'dv-1', folio: 'P-000001', cliente_rfc: null, warehouse_code: '06', fecha: '2026-12-18',
  total_con_impuestos: 384.28, practica: true,
};
const REG = [{ clave: '601', descripcion: 'General de Ley Personas Morales', persona_fisica: false, persona_moral: true }];
const USOS = [{ clave: 'G03', descripcion: 'Gastos en general', regimenes: ['601'] }];

function servicio() {
  const tk = { run: async (_t: string, f: (trx: unknown) => unknown) => f({}) };
  return new PosFacturaPublicaService(tk as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ticketPorHuella).mockResolvedValue(ticket);
  vi.mocked(regimenesSat).mockResolvedValue(REG);
  vi.mocked(usosCfdiSat).mockResolvedValue(USOS);
});

describe('[PDV.VAL] R1d los catálogos de la página pública', () => {
  it('no pide sesión y tiene su propio límite (10 por minuto, como la consulta)', () => {
    const c = PosFacturaPublicaController.prototype.catalogos as object;
    expect(Reflect.getMetadata('isPublic', c)).toBe(true);
    expect(Reflect.getMetadata('THROTTLER:LIMITmedium', c)).toBe(10);
  });

  it('con un código válido, los de Alta de clientes', async () => {
    expect(await servicio().catalogos(CODIGO)).toEqual({ regimenes: REG, usos_cfdi: USOS });
  });

  it('NEGATIVA: sin ticket, o con un código de otra forma, la misma respuesta que la consulta y sin leer el catálogo', async () => {
    vi.mocked(ticketPorHuella).mockResolvedValue(null);
    await expect(servicio().catalogos(CODIGO)).rejects.toThrow(new NotFoundException(MENSAJE_SIN_TICKET));
    await expect(servicio().catalogos('P-000001')).rejects.toThrow(new NotFoundException(MENSAJE_SIN_TICKET));
    expect(regimenesSat).not.toHaveBeenCalled();
  });
});
