import type { IncomeUploadDay } from '@megadulces/contracts';
import { diasDeLaPlantilla, diasDelMes, periodoDeLaPlantilla, porMes, suma, tramosEnTexto } from './ingresos-versiones';

const dia = (fecha: string, b: number, c: number, tb: number, tc: number, inhabil = false): IncomeUploadDay =>
  ({ fecha, inhabil, estimado: { bancos: b, caja_general: c }, tope: { bancos: tb, caja_general: tc } });

describe('[PU.22] la revisión del estimado', () => {
  const b = { dias: [dia('2027-01-30', 100.1, 10.2, 95, 8), dia('2027-01-31', 0.2, 0, 0.1, 0), dia('2027-02-01', 7, 3, 6, 2, true)] };

  it('por mes suma sus días, y el total de los meses es el de todos los días', () => {
    const m = porMes(b);
    expect(m.map((x) => [x.etiqueta, x.bancos, x.caja, x.total, x.tope])).toEqual([
      ['enero 2027', 100.3, 10.2, 110.5, 103.1], ['febrero 2027', 7, 3, 10, 8],
    ]);
    expect(suma(m)).toEqual({ bancos: 107.3, caja: 13.2, total: 120.5, tope: 111.1 });
  });

  it('los días de un mes llevan su día de la semana y si el banco abre', () => {
    expect(diasDelMes(b, '2027-02').map((x) => [x.etiqueta, x.inhabil])).toEqual([['lunes 1', true]]);
  });

  it('lo que se conserva puede quedar a los dos lados del archivo', () => {
    const t = [{ desde: '2026-11-01', hasta: '2027-01-31' }, { desde: '2027-03-01', hasta: '2027-03-01' }];
    expect(tramosEnTexto(t)).toBe('Del 1-nov-2026 al 31-ene-2027 y el 1-mar-2027');
  });
});

describe('[PU.22] la plantilla', () => {
  it('sigue donde acaba la vigente y completa cuatro meses', () => {
    expect(periodoDeLaPlantilla('2026-12-31', '2026-12-15')).toEqual({ desde: '2027-01-01', hasta: '2027-04-30' });
  });
  it('⛔ nunca propone días que ya pasaron', () => {
    expect(periodoDeLaPlantilla('2026-12-31', '2027-01-10')).toEqual({ desde: '2027-01-10', hasta: '2027-04-30' });
    expect(periodoDeLaPlantilla(null, '2026-11-20')).toEqual({ desde: '2026-11-20', hasta: '2027-02-28' });
  });
  it('trae todos los días, también el domingo, y los inhábiles ya marcados', () => {
    expect(diasDeLaPlantilla('2027-01-01', '2027-01-04', ['2027-01-01'])).toEqual([
      { fecha: '2027-01-01', dia: 'viernes', inhabil: 'Sí' }, { fecha: '2027-01-02', dia: 'sábado', inhabil: '' },
      { fecha: '2027-01-03', dia: 'domingo', inhabil: '' }, { fecha: '2027-01-04', dia: 'lunes', inhabil: '' },
    ]);
  });
});
