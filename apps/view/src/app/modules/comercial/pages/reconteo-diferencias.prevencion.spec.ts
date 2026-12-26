import { describe, expect, it } from 'vitest';
import { cantidadesDePrevencion, dondeDePrevencion } from './reconteo-diferencias.logic';

/** ⭐ `[ICR.RD7]` Cómo se lee un producto que pasa a Prevención: dónde está y lo contado contra Kepler, en palabras. */
describe('[ICR.RD7] un producto de Prevención, en palabras', () => {
  const base = { contado: null, recontado: null, kepler: null, unidad: null, tal_cual: null };

  it('dónde: SKU y lugares; sin lugar lo dice; sin SKU también', () => {
    expect(dondeDePrevencion({ sku: '30555', lugares: ['TE07 · nivel 5'] })).toBe('SKU 30555 · TE07 · nivel 5');
    expect(dondeDePrevencion({ sku: '30555', lugares: ['TE07 · nivel 5', 'BB02 · nivel 1'] })).toBe('SKU 30555 · TE07 · nivel 5, BB02 · nivel 1');
    expect(dondeDePrevencion({ sku: '31542', lugares: [] })).toBe('SKU 31542 · nadie lo anotó');
    expect(dondeDePrevencion({ sku: null, lugares: ['TA01 · nivel 2'] })).toBe('Sin SKU · TA01 · nivel 2');
  });

  it('sin cantidades del servidor no inventa nada', () => {
    expect(cantidadesDePrevencion(base)).toBeNull();
  });

  it('las tres en la misma unidad: la unidad va una vez, al final', () => {
    expect(cantidadesDePrevencion({ ...base, contado: 12, recontado: 7, kepler: 10, unidad: 'PAQ' })).toBe('Contó 12 · recontó 7 · Kepler 10 paquetes');
    expect(cantidadesDePrevencion({ ...base, contado: 0, kepler: 1, unidad: 'CJA' })).toBe('Contó 0 · Kepler 1 caja');
    expect(cantidadesDePrevencion({ ...base, contado: 1250, kepler: 1300, unidad: 'PZA' })).toBe('Contó 1,250 · Kepler 1,300 piezas');
  });

  it('recontado en otra unidad: cada número con la suya', () => {
    expect(cantidadesDePrevencion({ ...base, contado: 4, kepler: 6, unidad: 'PZA', tal_cual: [{ cantidad: 5, unidad: 'CJA' }] }))
      .toBe('Contó 4 piezas · recontó 5 cajas · Kepler 6 piezas');
  });

  it('sin la unidad, lo dice en vez de dar un número suelto', () => {
    expect(cantidadesDePrevencion({ ...base, contado: 3, kepler: 5 })).toBe('Contó 3 · Kepler 5 (unidad sin dato)');
  });
});
