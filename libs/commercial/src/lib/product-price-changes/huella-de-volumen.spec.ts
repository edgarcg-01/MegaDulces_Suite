import { armarEstados, huellaDeEstados, type FilaFicha, type FilaLista, type FilaTramo } from './estado-de-precio';

// `[CPK.1.7.2]` Escenario 51: si alguien cambia las cantidades de un nivel en Kepler entre proponer y aprobar, la
// propuesta se vence. Producto sintético.
const ficha: FilaFicha = {
  s: '01', k: 'X0001', descripcion: 'PRODUCTO DE PRUEBA', prov: '00010', u1: 'PZA', u2: null, u3: null, f2: '0', f3: '0',
  k1: '2.50', k2: '0', k3: '0', m1: '10', m2: '0', m3: '0', p1: '2.75', p2: '0', p3: '0', iva: '0', ieps: '0',
};
const lista: FilaLista = { s: '01', prov: '00010', costo: '2.50', d1: '0', d2: '0', t1: '2.50', t2: '0', t3: '0' };
const con = (o: Partial<FilaTramo> = {}) =>
  huellaDeEstados(armarEstados([ficha], [lista], [{ s: '01', u: 'PZA', n: '0', desde: '3', hasta: '999999', m: '5', p: '2.63', ...o }]));

describe('la huella mira las cantidades del nivel [CPK.1.7.2]', () => {
  it('⛔ cambia si se mueve «desde» o «hasta»', () => {
    expect(con({ desde: '4' })).not.toBe(con());
    expect(con({ hasta: '12' })).not.toBe(con());
    expect(con({ hasta: null })).not.toBe(con());
  });
  it('CONTROL: no cambia con el formato de los números', () => {
    expect(con({ desde: '3.000000', hasta: '999999.00', n: '0.0' })).toBe(con());
  });
});
