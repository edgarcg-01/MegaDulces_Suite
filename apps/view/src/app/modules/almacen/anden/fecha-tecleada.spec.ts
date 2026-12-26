import { conDiagonales, leerFecha, mesTecleado } from './fecha-tecleada';

/** Padre Hidalgo, 2026-12-24: «que me deje escribir la fecha». El testigo de cada caso es lo que dice el empaque. */
const HOY = '2026-12-24';
const mes = (t: string) => { const r = leerFecha(t, HOY); return r.ok ? r.mes : null; };

describe('leerFecha', () => {
  it('⭐ mes y año, como venga: 0827, 08/27, 8/27, 08/2027, 082027', () => {
    for (const t of ['0827', '08/27', '8/27', '08/2027', '082027', '08-27', '08 27']) expect(mes(t)).toBe('2027-08');
  });

  it('⭐ con día, el del empaque: 15/08/27, 15082027, 5/8/27', () => {
    for (const t of ['15/08/27', '150827', '15/08/2027', '15082027', '5/8/27']) expect(mes(t)).toBe('2027-08');
  });

  it('el día que también puede ser mes no se confunde: 10/08/27 es agosto, no octubre', () => {
    expect(leerFecha('1008', HOY)).toMatchObject({ ok: false, sigue: true });
    expect(mes('10/08/27')).toBe('2027-08');
  });

  it('a medio escribir se espera, sin error: 08/20 puede ser 08/2027', () => {
    for (const t of ['0', '08', '08/2', '08/20', '08/202', '15/08', '15/08/2', '15/08/20', '15/08/202']) {
      expect(leerFecha(t, HOY)).toMatchObject({ ok: false, sigue: true });
    }
  });

  it('⛔ lo que ya pasó, lo que queda muy lejos y lo que no es fecha se dice', () => {
    expect(leerFecha('0825', HOY)).toMatchObject({ ok: false, sigue: false, motivo: '08/2025 ya pasó: revisa la fecha.' });
    expect(leerFecha('1126', HOY)).toMatchObject({ ok: false, sigue: false });
    expect(leerFecha('0899', HOY)).toMatchObject({ ok: false, sigue: false, motivo: '08/2099 queda muy lejos: revisa el año.' });
    expect(leerFecha('1399', HOY)).toMatchObject({ ok: false, sigue: false });
    expect(leerFecha('45/08/27', HOY)).toMatchObject({ ok: false, sigue: false });
  });

  it('CONTROL: el mes en curso todavía vale', () => {
    expect(mes('1226')).toBe('2026-12');
  });
});

describe('lo que se ve al teclear', () => {
  /** Como lo ve la persona: el campo se vuelve a escribir en cada tecla, y se detiene en la primera fecha completa. */
  const tecleando = (t: string): string | null => {
    let v = '';
    for (const n of t) { v = conDiagonales(v + n); const r = leerFecha(v, HOY); if (r.ok) return r.mes; }
    return null;
  };
  it('⭐ tecla por tecla da lo mismo que de un golpe, con su diagonal y sin el cero', () => {
    expect(['1/2/27', '1/1/27', '8/27', '5/8/27', '08/27', '0827', '15/08/27', '10/08/27', '8/2027'].map(tecleando)).toEqual(
      ['2027-02', '2027-01', '2027-08', '2027-08', '2027-08', '2027-08', '2027-08', '2027-08', '2027-08']);
  });
  it('las diagonales se ponen solas', () => {
    expect(['0', '08', '082', '0827', '082027', '150827', '100827'].map(conDiagonales)).toEqual(['0', '08', '08/2', '08/27', '08/2027', '15/08/27', '10/08/27']);
  });
  it('lo anotado se ve como se teclea', () => {
    expect([mesTecleado('2027-08'), mesTecleado(null), mesTecleado(undefined)]).toEqual(['08/27', '', '']);
  });
});
