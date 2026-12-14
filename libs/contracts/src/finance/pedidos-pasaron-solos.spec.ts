import { describe, expect, it } from 'vitest';

import { comoQuedo } from './pedidos-pasaron-solos.contract';

const f = (o: Partial<{ folio: string; importe: number; cancelada: boolean; saldo: number | null }> = {}) =>
  ({ folio: '0002935', importe: 5001, cancelada: false, saldo: 5001, ...o });

describe('comoQuedo', () => {
  it('el pedido cancelado en Kepler se dice cancelado, aunque traiga estatus de embarcado (el 0005098 del 12-dic)', () => {
    expect(comoQuedo({ kepler_estado: 'EMBARCADO', cancelado: true, factura: null })).toEqual({ texto: 'Cancelado en Kepler', debe: null });
  });

  it('la factura viva con saldo es dinero en la calle (el 0005101 del 12-dic)', () => {
    expect(comoQuedo({ kepler_estado: 'EMBARCADO', cancelado: false, factura: f() })).toEqual({ texto: 'Facturado (0002935), con saldo', debe: 5001 });
  });

  it('la factura pagada dice pagado y debe cero', () => {
    expect(comoQuedo({ kepler_estado: 'EMBARCADO', cancelado: false, factura: f({ saldo: 0 }) })).toEqual({ texto: 'Facturado (0002935), pagado', debe: 0 });
  });

  it('una factura cancelada no se lee como facturado', () => {
    expect(comoQuedo({ kepler_estado: 'EMBARCADO', cancelado: false, factura: f({ cancelada: true }) }).texto).toBe('Factura 0002935 cancelada');
  });

  it('factura sin saldo en la cartera: se dice que falta el dato, sin inventar un saldo ni leerse como sano', () => {
    expect(comoQuedo({ kepler_estado: 'EMBARCADO', cancelado: false, factura: f({ saldo: null }) })).toEqual({ texto: 'Facturado (0002935), saldo sin dato', debe: null });
  });

  it('sin factura, el estatus del pedido en palabras; regresado a creado se nombra', () => {
    expect(comoQuedo({ kepler_estado: 'SURTIDO', cancelado: false, factura: null }).texto).toBe('Surtido');
    expect(comoQuedo({ kepler_estado: 'CREADO', cancelado: false, factura: null }).texto).toBe('Regresado sin autorizar');
    expect(comoQuedo({ kepler_estado: 'EMBARCADO', cancelado: false, factura: null }).texto).toBe('Embarcado, sin factura');
  });

  it('sin dato de Kepler no se pinta un estatus', () => {
    expect(comoQuedo({ kepler_estado: null, cancelado: false, factura: null })).toEqual({ texto: 'Sin dato de Kepler', debe: null });
  });
});
