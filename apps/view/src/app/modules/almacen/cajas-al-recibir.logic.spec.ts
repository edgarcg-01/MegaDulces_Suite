import { describe, expect, it } from 'vitest';
import { MAX_CAJAS_POR_ENVIO } from '@megadulces/contracts';
import { cajasDelPedido, finDeMes, sucursalPropuesta, totalDeCajas } from './cajas-al-recibir.logic';

const HOY = '2026-12-15';

describe('cajasDelPedido [PQ.112.12]', () => {
  it('CONTROL: 2 cajas AGO 27 y 1 SEP 27, desde la caja 5 → cajas 5, 6 y 7 con SU caducidad', () => {
    const r = cajasDelPedido([{ cajas: 2, caducidad: '2027-08-31' }, { cajas: 1, caducidad: '2027-09-30' }], 5, false, HOY);
    expect(r).toEqual([
      { consecutivo: 5, caducidad: '2027-08-31' },
      { consecutivo: 6, caducidad: '2027-08-31' },
      { consecutivo: 7, caducidad: '2027-09-30' },
    ]);
  });

  it('«no lleva caducidad» es una decisión: todas salen sin fecha', () => {
    const r = cajasDelPedido([{ cajas: 2, caducidad: null }], 1, true, HOY);
    expect(r).toEqual([{ consecutivo: 1, caducidad: null }, { consecutivo: 2, caducidad: null }]);
  });

  it('caduca hoy todavía se etiqueta', () => {
    expect(Array.isArray(cajasDelPedido([{ cajas: 1, caducidad: HOY }], 1, false, HOY))).toBe(true);
  });

  it('⭐ «DIC 26» a mitad de diciembre se etiqueta: el empaque dice el mes, no el día', () => {
    expect(Array.isArray(cajasDelPedido([{ cajas: 1, caducidad: '2026-12-01' }], 1, false, HOY))).toBe(true);
    expect(Array.isArray(cajasDelPedido([{ cajas: 1, caducidad: finDeMes(new Date(2026, 11, 1)) }], 1, false, HOY))).toBe(true);
  });

  it('⛔ [negativa] un código de barras tecleado en «Cajas» se detiene en el tope sin armar las cajas', () => {
    const t0 = performance.now();
    const r = cajasDelPedido([{ cajas: 7501234567890, caducidad: '2027-08-31' }], 1, false, HOY);
    expect(typeof r).toBe('string');
    expect(performance.now() - t0).toBeLessThan(50);
  });

  it.each<[string, Parameters<typeof cajasDelPedido>[0], boolean]>([
    ['sin renglones', [], false],
    ['una fecha vacía NO es «sin caducidad»', [{ cajas: 3, caducidad: null }], false],
    ['cero cajas', [{ cajas: 0, caducidad: '2027-08-31' }], false],
    ['cajas sin capturar', [{ cajas: null, caducidad: '2027-08-31' }], false],
    ['cajas con fracción', [{ cajas: 2.5, caducidad: '2027-08-31' }], false],
    ['una caducidad de un mes que ya pasó', [{ cajas: 1, caducidad: '2026-11-30' }], false],
    ['una fecha que no es fecha', [{ cajas: 1, caducidad: '31/08/2027' }], false],
    ['más cajas que el tope', [{ cajas: MAX_CAJAS_POR_ENVIO + 1, caducidad: '2027-08-31' }], false],
  ])('⛔ [negativa] %s se detiene con un mensaje', (_caso, grupos, sinCad) => {
    const r = cajasDelPedido(grupos, 1, sinCad, HOY);
    expect(typeof r).toBe('string');
  });
});

describe('finDeMes [PQ.112.12]', () => {
  it('el último día del mes del empaque, con febrero bisiesto', () => {
    expect(finDeMes(new Date(2027, 7, 5))).toBe('2027-08-31');
    expect(finDeMes(new Date(2028, 1, 1))).toBe('2028-02-29');
    expect(finDeMes(new Date(2027, 1, 20))).toBe('2027-02-28');
  });
  it('⛔ [negativa] sin fecha, o una fecha inválida, no inventa un mes', () => {
    expect(finDeMes(null)).toBeNull();
    expect(finDeMes(new Date('no'))).toBeNull();
  });
});

describe('totalDeCajas [PQ.112.12]', () => {
  it('el total ignora lo vacío o inválido', () => {
    expect(totalDeCajas([{ cajas: 3, caducidad: null }, { cajas: null, caducidad: null }, { cajas: 2.5, caducidad: null }])).toBe(3);
  });
});

describe('sucursalPropuesta [PQ.112.12]', () => {
  it('la recordada en este equipo, si todavía se puede escribir en ella', () => {
    expect(sucursalPropuesta(['00', '08'], '08')).toBe('08');
  });
  it('⛔ [negativa] una recordada que ya no está en el alcance no se usa: CEDIS', () => {
    expect(sucursalPropuesta(['00', '08'], '05')).toBe('00');
  });
  it('sin CEDIS, la primera; sin ninguna, null', () => {
    expect(sucursalPropuesta(['07', '08'], null)).toBe('07');
    expect(sucursalPropuesta([], null)).toBeNull();
  });
});
