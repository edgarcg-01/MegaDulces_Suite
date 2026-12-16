import { inhabilesBancarios, inhabilesEntreSemana } from './inhabiles-bancarios';

const fechas = (anio: number) => inhabilesBancarios(anio).map((x) => x.fecha);

/** Lo esperado sale de las disposiciones de la CNBV publicadas en el Diario Oficial, no de la función. */
describe('[PU.22] inhábiles bancarios', () => {
  it('2027: lo publicado en el Diario Oficial', () => {
    expect(fechas(2027)).toEqual([
      '2027-01-01', '2027-02-01', '2027-03-15', '2027-03-25', '2027-03-26', '2027-05-01',
      '2027-09-16', '2027-11-02', '2027-11-15', '2027-12-12', '2027-12-25',
    ]);
  });

  it('2026: los cuatro que ya declara la versión sembrada en [PU.13], y la Semana Santa de abril', () => {
    expect(fechas(2026)).toEqual(expect.arrayContaining(['2026-11-02', '2026-11-16', '2026-12-12', '2026-12-25', '2026-04-02', '2026-04-03']));
    expect(fechas(2026)).toHaveLength(11);
  });

  it('entre semana y dentro del rango: enero a abril de 2027 son cinco', () => {
    expect(inhabilesEntreSemana('2027-01-01', '2027-04-30').map((x) => x.fecha))
      .toEqual(['2027-01-01', '2027-02-01', '2027-03-15', '2027-03-25', '2027-03-26']);
  });

  it('un rango que cruza de año trae los de los dos, sin los que caen en fin de semana', () => {
    // 12-dic-2026 es sábado: no cierra ningún día de banco.
    expect(inhabilesEntreSemana('2026-12-01', '2027-01-31').map((x) => x.fecha)).toEqual(['2026-12-25', '2027-01-01']);
  });
});
