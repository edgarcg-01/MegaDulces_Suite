import { formaDePagoDelRenglon } from './propuesta-cobro';

/**
 * `[CAU.1.5]` «Abono Interbancario» es transferencia (`03`). El texto tiene la forma de la descarga real (medido el
 * 2026-12-15, prod: 79 renglones desde septiembre; el único con cobro en Kepler, la persona lo capturó `03`).
 */
describe('[CAU.1.5] formaDePagoDelRenglon — abono interbancario', () => {
  it('el abono interbancario es transferencia, 03', () => {
    expect(
      formaDePagoDelRenglon(['Abono Interbancario Sucursal: 859 Referencia Númerica: 5570891 Referencia Alfanúmerica: C1034 Autorización: 01944428', '01944428']),
    ).toBe('03');
  });

  it('⛔ un abono interbancario que además dice efectivo no se adivina', () => {
    expect(formaDePagoDelRenglon(['ABONO INTERBANCARIO DEPOSITO EN EFECTIVO'])).toBeNull();
  });

  it('⛔ una devolución SPEI no es transferencia de un cliente: no se reconoce', () => {
    expect(formaDePagoDelRenglon(['ABONO POR DEVOLUCIONES SPEI Sucursal: 1'])).toBeNull();
  });
});
