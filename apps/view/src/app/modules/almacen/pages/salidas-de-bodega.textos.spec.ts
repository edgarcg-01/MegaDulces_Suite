import { caducidadEnPalabras, cantidadEnPalabras } from './salidas-de-bodega.component';
import { diaEnPalabras, moverDia } from './salidas-de-bodega-dia.component';

describe('[SDB.1] salidas de bodega · cómo se lee cada salida', () => {
  it('la cantidad dice su unidad y su equivalente en piezas, con palabras', () => {
    expect(cantidadEnPalabras({ cantidad: 2, unidad: 'CJA', unidad_base: 'PZA', piezas: 48 })).toBe('2 cajas (48 piezas)');
    expect(cantidadEnPalabras({ cantidad: 1, unidad: 'CJA', unidad_base: 'PZA', piezas: 24 })).toBe('1 caja (24 piezas)');
    expect(cantidadEnPalabras({ cantidad: 5, unidad: 'PZA', unidad_base: 'PZA', piezas: 5 })).toBe('5 piezas');
  });

  it('sin factor confirmado no inventa las piezas: lo dice', () => {
    expect(cantidadEnPalabras({ cantidad: 1, unidad: 'CJA', unidad_base: 'PZA', piezas: null })).toBe('1 caja (sin equivalencia en piezas)');
  });

  it('la caducidad sale como DD/MM/AAAA o «Sin fecha»', () => {
    expect(caducidadEnPalabras({ caducidad: '2031-03-31', sin_caducidad: false })).toBe('31/03/2031');
    expect(caducidadEnPalabras({ caducidad: null, sin_caducidad: true })).toBe('Sin fecha');
  });

  it('el día se mueve por calendario, cruzando mes y año', () => {
    expect(moverDia('2026-12-31', 1)).toBe('2027-01-01');
    expect(moverDia('2026-03-01', -1)).toBe('2026-02-28');
    expect(diaEnPalabras('2026-12-20')).toMatch(/20 de diciembre/);
  });
});
