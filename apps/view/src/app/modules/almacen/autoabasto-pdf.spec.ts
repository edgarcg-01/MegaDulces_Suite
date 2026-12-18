import { fechaLarga, textoPorCajaAutoabasto } from './autoabasto-pdf';

/**
 * `[PQ.196.2]` El reporte de necesidades de Autoabasto publica TODAS sus cifras en cajas (existencia,
 * mínimo, reorden, máximo, falta, falta neta). Sin decir qué trae una caja, ninguna de esas cifras se puede
 * convertir a lo que de verdad se mueve en el piso.
 */
describe('[PQ.196.2] textoPorCajaAutoabasto — qué trae una caja en el reporte de necesidades', () => {
  const r = (factor: number | null, unidad: string | null = 'PZA') => ({ a_pedir: { factor, unidad } });

  it('el factor con su unidad, en minúscula y con separador de miles', () => {
    expect(textoPorCajaAutoabasto(r(50))).toBe('50 pza');
    expect(textoPorCajaAutoabasto(r(14, 'PAQ'))).toBe('14 paq');
    expect(textoPorCajaAutoabasto(r(1850))).toBe('1,850 pza');
  });

  it('⛔ lo que no se sabe dice «sin dato», nunca un número que parezca medido', () => {
    // El propio contrato define `factor: null` como «sin escalera: no hay factor confiable».
    expect(textoPorCajaAutoabasto(r(null))).toBe('sin dato');
    // Y un factor de 1 significa que Kepler no capturó la caja, no que la caja traiga una pieza.
    expect(textoPorCajaAutoabasto(r(1))).toBe('sin dato');
    expect(textoPorCajaAutoabasto(r(0))).toBe('sin dato');
    expect(textoPorCajaAutoabasto(r(-5))).toBe('sin dato');
    // ⛔ Negativa: ninguna de esas respuestas es la celda vacía, que se leería como un olvido.
    for (const f of [null, 1, 0, -5]) expect(textoPorCajaAutoabasto(r(f))).not.toBe('');
  });

  it('no revienta con un renglón al que el servidor no le mandó la unidad', () => {
    expect(textoPorCajaAutoabasto(r(50, null))).toBe('50');
    expect(textoPorCajaAutoabasto({ a_pedir: { factor: null, unidad: null } })).toBe('sin dato');
    expect(textoPorCajaAutoabasto({} as never)).toBe('sin dato');
  });

  it('⭐ control: la fecha larga sigue sin pasar por la zona horaria (regresión de la hoja)', () => {
    expect(fechaLarga('2026-10-07')).toBe('07 oct 2026');
  });
});
