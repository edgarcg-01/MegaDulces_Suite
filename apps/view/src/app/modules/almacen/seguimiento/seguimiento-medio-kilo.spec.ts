import { describe, expect, it } from 'vitest';
import { cantidad, nombreDeUnidad, preguntaDeCantidad, totalEnBase, unidadesParaContar } from './seguimiento.logic';

/**
 * `[ICR.SEG.8]` La unidad «500» de la ficha de Kepler es medio kilo (en los 29 productos que además tienen KG, el KG vale
 * 2 de «500»; medido el 2026-12-11). Los casos son los dos productos reales de la lista de Abastos con esa base.
 */
describe('la unidad 500 es medio kilo', () => {
  // CAJETA ENVINADA 25KGS: 500 → KG ×2 → CUB ×50 (la cubeta de 25 kg).
  const cajeta = { unit_base: '500', units: [{ unit: '500', factor: 1, native: true }, { unit: 'KG', factor: 2, native: false }, { unit: 'CUB', factor: 50, native: false }] };
  // CHOC CONFICHOCKY GRANEL 9KG: 500 → CJA ×18 (la caja de 9 kg).
  const granel = { unit_base: '500', units: [{ unit: '500', factor: 1, native: true }, { unit: 'CJA', factor: 18, native: false }] };

  it('se nombra medio kilo, nunca «unidades»', () => {
    expect(nombreDeUnidad('500')).toBe('medios kilos');
    expect(nombreDeUnidad('500', false)).toBe('medio kilo');
    expect(nombreDeUnidad(' 500 ')).toBe('medios kilos');
  });

  it('el teléfono ofrece las unidades con su equivalencia en medios kilos', () => {
    expect(unidadesParaContar(cajeta).map((o) => o.texto)).toEqual(['Medios kilos', 'Kg de 2 medios kilos', 'Cubetas de 50 medios kilos']);
    expect(unidadesParaContar(granel).map((o) => o.texto)).toEqual(['Medios kilos', 'Cajas de 18 medios kilos']);
  });

  it('2 cubetas son 100 medios kilos (50 kg)', () => {
    expect(totalEnBase(2, 'CUB', cajeta)).toBe('Son 100 medios kilos');
  });

  it('Prevención lee la cantidad en medios kilos', () => {
    expect(cantidad(134.93, '500')).toBe('134.93 medios kilos');
    expect(cantidad(1, '500')).toBe('1 medio kilo');
  });

  it('las demás unidades no cambian', () => {
    expect(nombreDeUnidad('PZA')).toBe('piezas');
    expect(nombreDeUnidad('CJA')).toBe('cajas');
    expect(cantidad(3, 'PZA')).toBe('3 pz');
  });
});

describe('la pregunta lleva el género de la unidad', () => {
  it('masculinas y femeninas', () => {
    expect(preguntaDeCantidad('500')).toBe('¿Cuántos medios kilos encontraste?');
    expect(preguntaDeCantidad('KG')).toBe('¿Cuántos kg encontraste?');
    expect(preguntaDeCantidad('PAQ')).toBe('¿Cuántos paquetes encontraste?');
    expect(preguntaDeCantidad('PZA')).toBe('¿Cuántas piezas encontraste?');
    expect(preguntaDeCantidad('CJA')).toBe('¿Cuántas cajas encontraste?');
  });

  it('una unidad sin nombre conocido no se adivina de género', () => {
    expect(preguntaDeCantidad('ROL')).toMatch(/^¿Cuánto encontraste, en /);
  });
});
