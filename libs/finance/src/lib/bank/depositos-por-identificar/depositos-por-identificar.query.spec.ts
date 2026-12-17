import { diaDeCadaCorte, diasDeVenta, type CorteDeCaja } from './depositos-por-identificar.query';

const corte = (c: Partial<CorteDeCaja> = {}): CorteDeCaja => ({ suc: '07', corte: '0000101', caja: 'Caja 1-55', fecha: '2026-12-10', ...c });
const dia = (arqueos: { suc?: string; caja?: string; dia: string }[], c: Partial<CorteDeCaja> = {}) =>
  diaDeCadaCorte([corte(c)], arqueos.map((a) => ({ suc: '07', caja: 'Caja 1-55', ...a }))).get('07|0000101');

describe('[CSU.51] el día de la venta de cada corte', () => {
  it('es el día de la caja de ese corte, no la fecha en que se hizo', () => {
    expect(dia([{ dia: '2026-12-09' }])).toBe('2026-12-09');
  });

  it('la caja se busca de tres días antes a uno después, con los dos extremos', () => {
    expect(dia([{ dia: '2026-12-07' }])).toBe('2026-12-07');
    expect(dia([{ dia: '2026-12-11' }])).toBe('2026-12-11');
    expect(dia([{ dia: '2026-12-06' }])).toBe('2026-12-10');
    expect(dia([{ dia: '2026-12-12' }])).toBe('2026-12-10');
  });

  it('el número de caja se repite con los meses: de las que caben, la más vieja', () => {
    expect(dia([{ dia: '2026-12-10' }, { dia: '2026-12-08' }, { dia: '2026-10-08' }])).toBe('2026-12-08');
  });

  it('la misma caja de otra sucursal no cuenta, y sin arqueo queda la fecha del corte', () => {
    expect(dia([{ suc: '08', dia: '2026-12-09' }, { caja: 'Caja 2-55', dia: '2026-12-09' }])).toBe('2026-12-10');
    expect(dia([])).toBe('2026-12-10');
  });

  it('el mismo folio en dos sucursales son dos cortes', () => {
    const m = diaDeCadaCorte([corte(), corte({ suc: '08', fecha: '2026-12-03' })], [{ suc: '07', caja: 'Caja 1-55', dia: '2026-12-09' }]);
    expect([...m]).toEqual([['07|0000101', '2026-12-09'], ['08|0000101', '2026-12-03']]);
  });
});

describe('[CSU.51] los días de venta que pagó un cobro', () => {
  const diaDe = new Map([['07|A', '2026-12-09'], ['07|B', '2026-12-09'], ['07|C', '2026-12-08'], ['08|A', '2026-12-01']]);
  const de = (...xs: [string, string, string, number][]) => [...diasDeVenta(xs.map(([suc, folio, corte, importe]) => ({ suc, folio, corte, importe })), diaDe)];

  it('dos cortes del mismo día se suman, al centavo, y el día más viejo va primero', () => {
    expect(de(['07', '900', 'A', 0.1], ['07', '900', 'B', 0.2], ['07', '900', 'C', 50])).toEqual([
      ['07|900', [{ dia_venta: '2026-12-08', importe: 50 }, { dia_venta: '2026-12-09', importe: 0.3 }]],
    ]);
  });

  it('un corte que no se encontró no inventa su día, y el mismo folio en otra sucursal es otro cobro', () => {
    expect(de(['07', '900', 'X', 10], ['07', '901', 'A', 20], ['08', '901', 'A', 30])).toEqual([
      ['07|901', [{ dia_venta: '2026-12-09', importe: 20 }]], ['08|901', [{ dia_venta: '2026-12-01', importe: 30 }]],
    ]);
  });
});
