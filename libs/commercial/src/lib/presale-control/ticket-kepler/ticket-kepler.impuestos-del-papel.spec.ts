/**
 * `[MCP.88]` La respuesta del cobro lleva el IVA y el IEPS que quedaron escritos en el ticket, para el papel del cliente.
 * IEPS 8 % incluido en 150.32 = 150.32 × 8 ÷ 108 = 11.13 (a mano, el del ticket de la opción B).
 */
import { impuestosDelDocumento } from './ticket-kepler.armador';
import { TicketKeplerService } from './ticket-kepler.service';

type Interno = { reunir: () => Promise<unknown>; evaluar: () => Promise<unknown>; ligarLoDeKepler: () => Promise<void> };

function servicio(impuestos: { iva?: number; ieps?: number }) {
  const escribir = async () => ({ estado: 'escrito', kepler: {
    sucursal: '05', caja: 2, ticket: '0001234', folioDigital: '05UD1002-0001234', factura: '0000001', total: 384.28,
    tablaPoliza: 'kdc22612', poliza: 1, ...impuestos,
  } });
  const svc = new TicketKeplerService({} as never, { get: () => ({ userId: 'u-1' }) } as never, {} as never, { escribir } as never);
  const i = svc as unknown as Interno & { tk: { run: (f: (t: unknown) => unknown) => unknown } };
  i.tk = { run: (f) => f({}) };
  i.reunir = async () => ({ fila: { code: 'PD-2026-00001' }, ligado: null, sucursal: '05', caja: 2, vendedor: '5V001', cliente: 'C1', lineas: [], descuentoCanasta: 0, interruptor: null, desde: '2026-12-28' });
  i.evaluar = async () => ({ motivos: [], marcaEnKepler: null, ajenos: [] });
  i.ligarLoDeKepler = async () => undefined;
  return svc;
}

describe('[MCP.88] los impuestos del ticket en la respuesta del cobro', () => {
  it('⭐ van los que escribió Kepler, también cuando uno es cero', async () => {
    const r = await servicio({ iva: 0, ieps: 11.13 }).cobrar('o-1', {}, { payment_method: 'cash' });
    expect(r).toMatchObject({ status: 'escrito', total_with_taxes: 384.28, vat_total: 0, excise_total: 11.13 });
  });

  it('NEGATIVO: sin el dato no se manda un cero', async () => {
    const r = await servicio({}).cobrar('o-1', {}, { payment_method: 'cash' });
    expect(r).not.toHaveProperty('vat_total');
    expect(r).not.toHaveProperty('excise_total');
  });

  it('el armador los calcula en positivo (la ficha los guarda en negativo)', () => {
    expect(impuestosDelDocumento([{ importe: 233.96, iva: 0, ieps: 0 }, { importe: 150.32, iva: 0, ieps: -8 }])).toEqual({ iva: 0, ieps: 11.13 });
  });
});
