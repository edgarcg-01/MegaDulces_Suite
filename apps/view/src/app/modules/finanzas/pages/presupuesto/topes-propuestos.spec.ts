import type { CapacityProposal, CapacityProposalItem } from '@megadulces/contracts';
import { rangoDeLaUrl, repartoDeTopes, textosDelReparto } from './topes-propuestos';

const dia = (date: string, amount: number, o: Partial<CapacityProposalItem> = {}) => ({ date, amount, week: date, cobros_week: null, bloqueado: null, tope_actual: null, ...o });
const p = { available: true, items: [dia('2027-01-04', 100.1), dia('2027-01-05', 200.2, { tope_actual: 0 }), dia('2027-01-06', 300, { bloqueado: 'released', tope_actual: 300 })] } as unknown as CapacityProposal;

describe('[PU.22] qué topes se van a escribir', () => {
  it('⭐ por omisión sólo los que no tienen; un tope en cero también es un tope', () => {
    expect(repartoDeTopes(p, false)).toEqual({ escribir: [{ date: '2027-01-04', amount: 100.1 }], conTope: 1, enPagos: 1, total: 100.1 });
  });
  it('si se pide, también los que ya tienen; los que pasaron a Pagos, nunca', () => {
    const r = repartoDeTopes(p, true);
    expect(r.escribir.map((x) => x.date)).toEqual(['2027-01-04', '2027-01-05']);
    expect(r.total).toBe(300.3);
  });
  it('lo dice en llano, también cuando es uno o cuando no queda ninguno', () => {
    expect(textosDelReparto(repartoDeTopes(p, false), false)).toEqual({
      boton: 'Confirmar topes de 1 día', casilla: 'Cambiar también el día que ya tiene tope', nota: '1 día ya tiene tope y no cambia. 1 día ya está en Pagos y no cambia.',
    });
    expect(textosDelReparto({ escribir: [], conTope: 3, enPagos: 0, total: 0 }, false)).toEqual({
      boton: 'Confirmar topes', casilla: 'Cambiar también los 3 días que ya tienen tope', nota: 'No hay días por confirmar en este rango. 3 días ya tienen tope y no cambian.',
    });
    expect(textosDelReparto({ escribir: [{ date: '2027-01-04', amount: 1 }, { date: '2027-01-05', amount: 1 }], conTope: 1, enPagos: 2, total: 2 }, true).nota).toBe('2 días ya están en Pagos y no cambian.');
  });
  it('sin propuesta no hay nada que escribir', () => {
    expect(repartoDeTopes(null, true)).toEqual({ escribir: [], conTope: 0, enPagos: 0, total: 0 });
  });
});

describe('[PU.22] el rango que trae la liga', () => {
  const q = (from: string | null, to: string | null) => ({ get: (k: string) => (k === 'from' ? from : to) });
  it('lo toma si las dos son fechas en orden', () => {
    expect(rangoDeLaUrl(q('2027-01-04', '2027-04-30'))).toEqual({ from: '2027-01-04', to: '2027-04-30' });
  });
  it.each([[null, '2027-04-30'], ['2027-01-04', null], ['2027-13-40', '2027-12-01'], ['hoy', 'mañana'], ['2027-04-30', '2027-01-04']])('⛔ %p a %p no es un rango', (a, b) => {
    expect(rangoDeLaUrl(q(a, b))).toBeNull();
  });
});
