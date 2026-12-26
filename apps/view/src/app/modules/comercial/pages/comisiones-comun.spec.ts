import { describe, expect, it } from 'vitest';
import { compararParaOrden, ordenarFilas, sumaEnCentavos } from './comisiones-comun';

/** `[RD.C3.1]` El orden y la suma de las tablas de comisiones. */
describe('ordenarFilas', () => {
  const rutas = () => [{ r: '10' }, { r: '2' }, { r: null }, { r: '2V001' }, { r: '1' }];

  it('ordena la ruta como número: la 2 va antes que la 10', () => {
    const data = rutas();
    ordenarFilas({ data, field: 'r', order: 1 });
    expect(data.map((x) => x.r)).toEqual(['1', '2', '2V001', '10', null]);
  });

  it('al revés también, y lo vacío sigue al final', () => {
    const data = rutas();
    ordenarFilas({ data, field: 'r', order: -1 });
    expect(data.map((x) => x.r)).toEqual(['10', '2V001', '2', '1', null]);
  });

  it('el orden de PrimeNG (localeCompare sin numeric) daba la 10 antes que la 2', () => {
    // Control: si este deja de cumplirse, el orden propio sobra.
    expect(['10', '2'].sort((a, b) => a.localeCompare(b))).toEqual(['10', '2']);
  });

  it('números como números', () => {
    const data = [{ v: 1500.5 }, { v: -3 }, { v: 20 }];
    ordenarFilas({ data, field: 'v', order: 1 });
    expect(data.map((x) => x.v)).toEqual([-3, 20, 1500.5]);
    expect(compararParaOrden(9, 10)).toBeLessThan(0);
  });

  it('sin campo no toca nada', () => {
    const data = rutas();
    ordenarFilas({ data, order: 1 });
    expect(data).toEqual(rutas());
  });
});

describe('sumaEnCentavos', () => {
  it('suma en centavos, sin el error de coma flotante', () => {
    const filas = [{ m: 0.1 }, { m: 0.2 }, { m: '1.15' }, { m: null }];
    expect(sumaEnCentavos(filas, (f) => f.m)).toBe(1.45);
    expect(0.1 + 0.2).not.toBe(0.3); // el control: sumar flotantes sí se desvía
  });
});
