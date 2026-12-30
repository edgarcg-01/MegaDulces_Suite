import { faltaPagarTrasCaja, motivoPagadaEnCaja, pagadaCompletaEnCaja, textoPagadaEnCaja } from './pagada-en-caja.contract';

describe('[PGP.266] la factura que Caja General ya pagó en efectivo', () => {
  it('pagada completa: no falta nada, tampoco por redondeo ni si se pagó de más', () => {
    expect(pagadaCompletaEnCaja({ pendiente: 1000, pagado: 1000 })).toBe(true);
    expect(pagadaCompletaEnCaja({ pendiente: 0.3, pagado: 0.1 + 0.2 })).toBe(true);
    expect(faltaPagarTrasCaja({ pendiente: 1000, pagado: 1200 })).toBe(0);
  });

  it('⛔ un centavo que falta sí es deuda', () => {
    expect(faltaPagarTrasCaja({ pendiente: 1000, pagado: 999.99 })).toBe(0.01);
    expect(pagadaCompletaEnCaja({ pendiente: 1000, pagado: 999.99 })).toBe(false);
  });

  it('dice el folio y el día en palabras', () => {
    expect(textoPagadaEnCaja({ caja_folio: 'CG-2099-00001', caja_fecha: '2099-03-02' })).toBe('Pagada en caja el 2 mar con CG-2099-00001; falta su pago en Kepler');
  });

  it('el motivo dice qué hacer: nada que pagar, o sólo lo que falta', () => {
    const base = { caja_folio: 'CG-2099-00001', caja_fecha: '2099-03-02', pagado: 400 };
    expect(motivoPagadaEnCaja({ ...base, falta: 0 })).toContain('No se vuelve a pagar');
    expect(motivoPagadaEnCaja({ ...base, falta: 600 })).toContain('Sólo faltan $600.00 por pagar');
    expect(motivoPagadaEnCaja({ ...base, falta: 600 })).not.toContain('No se vuelve a pagar');
  });
});
