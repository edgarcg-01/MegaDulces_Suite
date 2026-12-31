/**
 * `[ICR.UM.1]` Qué tipo de número lleva cada unidad: la tabla que leen el servidor y las pantallas.
 *
 * El testigo es la escalera de Kepler en prod (2026-12-27: rótulos de la unidad base y de los dos peldaños, nueve sucursales) y
 * la decisión de Edgar, no este archivo.
 */
import {
  decimalesDeUnidad, esGramajeDeKepler, factorDeLoQueTrae, quienTraeAQuien, redondearCantidad, unidadDeMedida, UNIDADES_DE_MEDIDA, UNIDADES_QUE_SE_OFRECEN, unidadesFueraDeLaFicha,
} from './quantity-unit.contract';

/** Los rótulos que Kepler usaba en cualquiera de los tres peldaños el 2026-12-27. */
const EN_KEPLER = ['PAQ', 'PZA', 'KG', '500', '250', 'CJA', 'SER', '400', 'CUB', 'BTO', 'IND', '2KG'];

describe('[ICR.UM.1] la tabla de unidades', () => {
  it('todo rótulo de Kepler que no es un gramaje está en la tabla, una sola vez', () => {
    const codigos = UNIDADES_DE_MEDIDA.map((u) => u.codigo);
    expect([...codigos].sort()).toEqual(EN_KEPLER.filter((u) => !esGramajeDeKepler(u)).sort());
    expect(new Set(codigos).size).toBe(codigos.length);
  });

  it.each([
    ['KG', 3], ['KGS', 3], ['kilos', 3],
    ['PZA', 0], ['PAQ', 0], ['CJA', 0], ['caja', 0], ['BTO', 0], ['CUB', 0], ['SER', 0], ['IND', 0],
    ['500', 0], ['2KG', 0], // una bolsa de 500 g se cuenta entera
    ['BOLSA', 0], ['', 0], [null, 0], // ⛔ lo que no se conoce no se supone que se pese
  ])('%j admite %i decimales', (u, n) => {
    expect(decimalesDeUnidad(u)).toBe(n);
  });

  it('el tipo y los decimales nunca se contradicen', () => {
    for (const u of UNIDADES_DE_MEDIDA) expect(u.decimales > 0, u.codigo).toBe(u.tipo === 'decimal');
  });

  it('para contar se ofrecen pieza, paquete, caja, kilo, bulto y cubeta; ⛔ un servicio no', () => {
    expect(UNIDADES_QUE_SE_OFRECEN).toEqual(['PZA', 'PAQ', 'CJA', 'KG', 'BTO', 'CUB']);
  });

  it('el nombre sale de la ficha, escrita como sea; una desconocida no tiene ficha', () => {
    expect(unidadDeMedida(' cub ')).toMatchObject({ singular: 'cubeta', plural: 'cubetas' });
    expect(unidadDeMedida('BLT')).toBeNull();
  });

  it('redondea a los decimales de la base y quita el ruido de la coma flotante', () => {
    expect(redondearCantidad(0.1 * 3)).toBe(0.3);
    expect(redondearCantidad(12.3456)).toBe(12.346);
    expect(redondearCantidad(7)).toBe(7);
  });
});

describe('[ICR.SEG.32] cuánto trae una unidad que la ficha no tiene', () => {
  // Lo que se lee en el empaque: cuántas chicas trae la grande, se cuente en la que se cuente.
  it.each([
    ['PZA', 'PAQ', 'PAQ', 'PZA'], ['PAQ', 'PZA', 'PAQ', 'PZA'], ['PAQ', 'CJA', 'CJA', 'PAQ'], ['PZA', 'BTO', 'BTO', 'PZA'],
    ['KG', 'PAQ', 'PAQ', 'KG'], ['PAQ', 'KG', 'PAQ', 'KG'], ['500', 'KG', 'KG', '500'], ['500', 'PAQ', 'PAQ', '500'],
  ])('ficha en %s y se encontró %s: ¿cuántas trae %s de %s?', (base, otra, mayor, menor) => {
    expect(quienTraeAQuien(base, otra)).toEqual({ mayor, menor });
  });

  it('a mano: el paquete trae 12 piezas', () => {
    expect(factorDeLoQueTrae('PZA', 'PAQ', 12)).toBe(12); // un paquete son 12 piezas
    expect(factorDeLoQueTrae('PAQ', 'PZA', 12)! * 6).toBe(0.5); // 6 piezas son medio paquete
    expect(factorDeLoQueTrae('KG', 'PAQ', 0.75)).toBe(0.75); // el paquete pesa 750 g
    expect(factorDeLoQueTrae('500', 'KG', 2)).toBe(2); // el kilo trae dos medios
  });

  it('⛔ cero, negativo, media pieza, texto o un código de barras no son una respuesta', () => {
    for (const n of [0, -1, 1.5, NaN, Infinity, 7501000000000, '12', null, undefined]) expect(factorDeLoQueTrae('PZA', 'PAQ', n), String(n)).toBeNull();
  });

  it('se ofrecen las que la ficha no trae; escritas como sea, no se repiten', () => {
    expect(unidadesFueraDeLaFicha(['PAQ', 'CJA'])).toEqual(['PZA', 'KG', 'BTO', 'CUB']);
    expect(unidadesFueraDeLaFicha([' pza ', 'paq', 'CAJA', 'KGS', 'BTO', 'CUB'])).toEqual([]);
  });
});
