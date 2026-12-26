import { leerFalla } from './factura-qr.logica';

/** `[PDV.SEG]` S16 — Los dos 410 del servidor: el ticket se devolvió, o pasó el plazo. La página los distingue por `motivo`. */
describe('[PDV.SEG] S16 la página con un ticket devuelto', () => {
  it('410 con motivo «devuelto» → la vista de devuelto', () => {
    expect(leerFalla({ status: 410, error: { message: 'Este ticket se devolvió en la sucursal: ya no se puede facturar.', motivo: 'devuelto' } as never }, 'x'))
      .toEqual({ tipo: 'devuelto' });
  });

  it('CONTROL: 410 sin motivo, o con otro, sigue siendo el plazo vencido', () => {
    expect(leerFalla({ status: 410 }, 'x')).toEqual({ tipo: 'vencida' });
    expect(leerFalla({ status: 410, error: { message: 'Ya pasó el plazo.' } }, 'x')).toEqual({ tipo: 'vencida' });
    expect(leerFalla({ status: 410, error: 'devuelto' }, 'x')).toEqual({ tipo: 'vencida' });
  });
});
