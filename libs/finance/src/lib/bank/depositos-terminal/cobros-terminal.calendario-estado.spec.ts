import { calendarioDelEstado } from './cobros-terminal.motor';

// `[CB.136.1]` Lo que la pantalla recibe del calendario del banco: el mismo que usa el detector.
describe('[CB.136.1] el calendario del banco en la lectura de cobros de tarjeta', () => {
  it('⭐ publica el rango, los inhábiles ordenados y las sucursales encendidas', () => {
    const cal = { desde: '2026-10-11', hasta: '2026-12-31', inhabiles: new Set(['2026-12-25', '2026-11-02']), fuente: 'x' };
    expect(calendarioDelEstado(cal, new Set(['07', '05']))).toEqual({
      desde: '2026-10-11', hasta: '2026-12-31', inhabiles: ['2026-11-02', '2026-12-25'], sucursales: ['05', '07'],
    });
  });
  it('⛔ sin calendario declarado, el rango va en null (no «sin feriados») y las sucursales se publican igual', () => {
    expect(calendarioDelEstado(null, new Set(['05']))).toEqual({ desde: null, hasta: null, inhabiles: [], sucursales: ['05'] });
  });
});
