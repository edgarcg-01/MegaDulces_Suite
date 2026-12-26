import type { OpenInvoiceDto } from '@megadulces/contracts';
import { iniciarReparto, marcarFactura, sinComplemento } from './cartera-reparto';

/**
 * `[CAU.4.5]` En el diálogo de reparto, una factura timbrada PUE o sin timbre se ve con su motivo y no se puede marcar:
 * Kepler no la acepta en el cobro CFDI. Facturas inventadas.
 */

const f = (folio: string, payment_method?: string | null): OpenInvoiceDto => ({
  docto: `UD0801-${folio}`, folio, date: '2026-11-20', due_date: null, amount: 1000, balance: 1000,
  ...(payment_method !== undefined ? { payment_method } : {}),
});

describe('[CAU.4.5] sinComplemento', () => {
  it('PPD, o método no leído: se puede repartir', () => {
    expect(sinComplemento(f('1', 'PPD'))).toBeNull();
    expect(sinComplemento(f('2'))).toBeNull();
  });

  it('PUE y sin timbre: dice por qué', () => {
    expect(sinComplemento(f('3', 'PUE'))).toBe('Timbrada PUE: se cobra en Kepler');
    expect(sinComplemento(f('4', null))).toBe('Sin timbre: se cobra en Kepler');
  });

  it('marcar una PUE no hace nada; la PPD sí toma su monto', () => {
    const lineas = iniciarReparto([f('5', 'PUE'), f('6', 'PPD')]);
    const tras = marcarFactura(marcarFactura(lineas, 'UD0801-5', true, 1500), 'UD0801-6', true, 1500);
    expect(tras.map((l) => l.monto)).toEqual([null, 1000]);
  });
});
