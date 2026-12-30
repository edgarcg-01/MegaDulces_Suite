import { hayMasSemestres, mesEnPalabras, paginaDelMes, SEMESTRES_A_LA_VISTA, semestres } from './meses-para-tocar';

/** `[PQ.112.13]` La caducidad se toca. Lo esperado se cuenta con el calendario: desde el 29 de diciembre de 2026. */
const HOY = '2026-12-29';

describe('los meses para tocar', () => {
  it('⭐ empieza en el semestre de hoy; lo que ya pasó no se toca y el mes en curso sí', () => {
    const [s] = semestres(HOY, 0);
    expect(s.anio).toBe('2026');
    expect(s.meses.map((m) => m.texto)).toEqual(['jul', 'ago', 'sep', 'oct', 'nov', 'dic']);
    expect(s.meses.filter((m) => !m.paso).map((m) => m.mes)).toEqual(['2026-12']);
  });

  it('⭐ sin repetir ni saltar ningún mes, y la página siguiente sigue donde acabó la anterior', () => {
    const todos = [...semestres(HOY, 0), ...semestres(HOY, 1)].flatMap((s) => s.meses.map((m) => m.mes));
    expect(todos).toHaveLength(72);
    todos.slice(1).forEach((m, i) => {
      const [a, n] = todos[i].split('-').map(Number);
      expect(m).toBe(n === 12 ? `${a + 1}-01` : `${a}-${String(n + 1).padStart(2, '0')}`);
    });
  });

  it('en la primera mitad del año empieza en enero', () => {
    expect(semestres('2027-06-30', 0)[0].meses[0].mes).toBe('2027-01');
    expect(semestres('2027-07-01', 0)[0].meses[0].mes).toBe('2027-07');
  });

  it('se abre en la página del mes ya anotado, y hay dónde escoger hasta 10 años', () => {
    expect(paginaDelMes(HOY, '2027-08')).toBe(0);
    expect(paginaDelMes(HOY, '2029-07')).toBe(1);
    expect([paginaDelMes(HOY, null), paginaDelMes(HOY, undefined)]).toEqual([0, 0]);
    let ultima = 0;
    while (hayMasSemestres(ultima)) ultima++;
    expect(semestres(HOY, ultima).flatMap((s) => s.meses).some((m) => m.mes === '2036-12')).toBe(true);
    expect(ultima * SEMESTRES_A_LA_VISTA).toBeLessThan(21);
  });

  it('se oye con el mes y el año', () => expect(mesEnPalabras('2027-08')).toBe('agosto de 2027'));
});
