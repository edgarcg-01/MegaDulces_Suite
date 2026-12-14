import { limiteDelRep } from './norma-fiscal-cfdi.contract';

/** `[PGP.259]` El REP de un pago se debe hasta el día 5 del mes siguiente (RMF 2.7.1.32). */
describe('limiteDelRep', () => {
  it('un pago de noviembre se debe hasta el 5 de diciembre', () => {
    expect(limiteDelRep('2026-11-23')).toBe('2026-12-05');
  });
  it('un pago de diciembre cruza el año: se debe hasta el 5 de enero', () => {
    expect(limiteDelRep('2026-12-02')).toBe('2027-01-05');
  });
  it('el día del pago no importa, sólo su mes: el 1 y el 31 dan el mismo límite', () => {
    expect(limiteDelRep('2026-01-01')).toBe('2026-02-05');
    expect(limiteDelRep('2026-01-31')).toBe('2026-02-05');
  });
  it('acepta un instante ISO y se queda con su día', () => {
    expect(limiteDelRep('2026-09-30T18:00:00')).toBe('2026-10-05');
  });
});
