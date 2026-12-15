import { sinSerSociosAlPagar, type Socio } from './padron';

/**
 * `[CAH.1.2b]` — **Registrar la semana frena si el recibo descuenta a quien no es socio.**
 *
 * Lo que defienden estos casos: que nadie entre al libro (y reciba una cuenta inmutable) sin que RH
 * lo haya inscrito. Si la regla deja pasar a alguien sin membresía, a alguien dado de baja o a
 * alguien que entró DESPUÉS del pago, esto se pone rojo.
 */

const socio = (o: Partial<Socio> = {}): Socio => ({
  employeeCode: '0123', memberNo: 1, joinedOn: '2026-12-01',
  leftOn: null, leftReason: null, authority: 'RH', ...o,
});
const asiento = (employeeCode: string, paidOn = '2026-12-11') => ({ employeeCode, paidOn });

describe('[CAH.1.2b] quién del recibo no era socio el día del pago', () => {
  it('todos inscritos desde antes del pago: nadie queda fuera', () => {
    expect(sinSerSociosAlPagar([asiento('0123'), asiento('0456')],
      [socio(), socio({ employeeCode: '0456', memberNo: 2 })])).toEqual([]);
  });

  it('a quien no tiene membresía lo devuelve', () => {
    expect(sinSerSociosAlPagar([asiento('0123'), asiento('0999')], [socio()])).toEqual(['0999']);
  });

  it('⛔ quien se inscribió DESPUÉS del pago no era socio esa semana', () => {
    expect(sinSerSociosAlPagar([asiento('0123', '2026-12-11')], [socio({ joinedOn: '2026-12-12' })])).toEqual(['0123']);
  });

  it('quien se inscribió el MISMO día del pago sí era socio (el día cuenta)', () => {
    expect(sinSerSociosAlPagar([asiento('0123', '2026-12-11')], [socio({ joinedOn: '2026-12-11' })])).toEqual([]);
  });

  it('⛔ quien se dio de baja antes del pago queda fuera; el día de la baja todavía cuenta', () => {
    expect(sinSerSociosAlPagar([asiento('0123', '2026-12-11')], [socio({ leftOn: '2026-12-10' })])).toEqual(['0123']);
    expect(sinSerSociosAlPagar([asiento('0123', '2026-12-11')], [socio({ leftOn: '2026-12-11' })])).toEqual([]);
  });

  it('con dos membresías (salió y volvió) basta con que una cubra el día', () => {
    const dos = [
      socio({ joinedOn: '2025-01-04', leftOn: '2025-06-30', memberNo: 1 }),
      socio({ joinedOn: '2026-12-01', memberNo: 7 }),
    ];
    expect(sinSerSociosAlPagar([asiento('0123', '2026-12-11')], dos)).toEqual([]);
    expect(sinSerSociosAlPagar([asiento('0123', '2025-09-05')], dos)).toEqual(['0123']);
  });

  it('el préstamo y el ahorro de la misma persona la cuentan una vez, y la lista sale ordenada', () => {
    expect(sinSerSociosAlPagar([asiento('0999'), asiento('0999'), asiento('0500')], [])).toEqual(['0500', '0999']);
  });

  it('la membresía de OTRA persona no cubre a nadie más', () => {
    expect(sinSerSociosAlPagar([asiento('0999')], [socio({ employeeCode: '0123' })])).toEqual(['0999']);
  });
});
