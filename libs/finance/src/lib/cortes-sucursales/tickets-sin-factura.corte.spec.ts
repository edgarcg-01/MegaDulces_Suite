import { corteComprobado, pagoDelTicketEnCorte } from './tickets-sin-factura.corte';

describe('[CSU.44] pago y pertenencia al corte', () => {
  it('exige efectivo por el total, sin ningún otro medio y con un desglose comprobable', () => {
    expect(pagoDelTicketEnCorte(224.92, ['224.92', '0', '0', '', '0', '0'])).toBe('efectivo');
    expect(pagoDelTicketEnCorte(224.92, ['200', '24.92', '0', '', '0', '0'])).toBe('no_efectivo');
    expect(pagoDelTicketEnCorte(224.92, ['0', '0', '224.92', '', '0', '0'])).toBe('no_efectivo');
    expect(pagoDelTicketEnCorte(224.92, ['200', '0', '0', '', '0', '0'])).toBe('pago_sin_confirmar');
    expect(pagoDelTicketEnCorte(224.92, ['224.92', 'ilegible', '0', '', '0', '0'])).toBe('pago_sin_confirmar');
  });

  it('distingue UD2301 del cierre histórico y aparta los casos ambiguos', () => {
    const apertura = { fecha: '2026-10-21', apertura: '25', folios: 1, folio: '0000098' };
    expect(corteComprobado('2026-10-21', 3, [apertura])?.clave).toBe('corte:3:2026-10-21:25:0000098');
    expect(corteComprobado('2026-10-21', 3, [{ ...apertura, folios: 2 }])).toBeNull();
    expect(corteComprobado('2026-10-21', 3, [apertura, apertura])).toBeNull();
    expect(corteComprobado('2026-10-21', 3, [{ ...apertura, folios: 0, folio: null }])).toBeNull();
    expect(corteComprobado('2026-04-26', 3, [{ fecha: '2026-04-26', apertura: '25', folios: 0, folio: null }])?.clave)
      .toBe('historico:3:2026-04-26:25');
  });
});
