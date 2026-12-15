import { esNumeroDeCaja, esRellenoDeKepler, formasEquivalentes, pareceCodigoDeBarras } from './codigo-de-barras.contract';

/**
 * `[VAC.COD.1]` Casos tomados de producción (2026-12-02, sólo lectura): lo que SÍ es un relleno que Kepler
 * escribe solo en una casilla vacía y, con el mismo peso, lo que NO lo es y se tiene que seguir mostrando.
 */
describe('esRellenoDeKepler [VAC.COD.1]', () => {
  it.each([
    ['CB1233252', '33252'],   // 33252 MERENGUES FANY: base, casilla 2
    ['CB2333252', '33252'],   // dos, casilla 3
    ['CB1395', '95'],         // clave corta, como la escribe Kepler
    ['CB1395', '00095'],      // la misma, con la clave como la trae el verificador (LPAD 5)
    ['CB13027112', '027112'], // clave de 6 con cero adelante
    ['CB96921', '96921'],     // sin posición (c85)
    ['CB4296921', '96921'],   // c98
    ['cb2283204', '83204'],   // minúsculas: Kepler no distingue
  ])('%s con la clave %s ES relleno', (codigo, clave) => {
    expect(esRellenoDeKepler(codigo, clave)).toBe(true);
  });

  it.each([
    ['7506174512248', '06001'],  // un EAN real
    ['006001', '06001'],         // el código interno de la pieza del 06001
    ['C06001', '06001'],         // la etiqueta de caja que se imprime al reetiquetar
    ['CB2383139', '83140'],      // termina en OTRA clave: no se puede afirmar que sea relleno
    ['CB12345633252', '33252'],  // más de 2 dígitos de posición
    ['CB', '33252'],
    ['CB1233252', ''],           // sin clave no hay contra qué comparar
    ['CB1233252', null],
    [null, '33252'],
  ])('⛔ [negativa] %s con la clave %s NO es relleno', (codigo, clave) => {
    expect(esRellenoDeKepler(codigo, clave)).toBe(false);
  });
});

/**
 * `[PQ.112.12]` El número de caja de la recepción: 10 dígitos en el rango 4000000001–4999999999, sin rellenar.
 * El rango se midió en prod el 2026-12-15: ningún código de Kepler con núcleo de 10 dígitos empieza con 4 o 5.
 */
describe('esNumeroDeCaja [PQ.112.12]', () => {
  it.each(['4000000001', '4999999999', '4000004716', ' 4000004716 '])('%s ES número de caja', (t) => {
    expect(esNumeroDeCaja(t)).toBe(true);
  });

  it.each([
    ['4000000000', 'el cero del rango no se asigna'],
    ['3999999999', 'abajo del rango'],
    ['5000000000', 'arriba del rango'],
    ['2000004716', 'el 2 de la primera maqueta choca con códigos de Kepler'],
    ['04000004716', 'con un cero adelante ya no es el número que se imprimió'],
    ['400000471', '9 dígitos'],
    ['40000047160', '11 dígitos'],
    ['400000471a', 'con letra'],
    ['C06001', 'la etiqueta de caja de Kepler es otra cosa'],
    ['', 'vacío'],
    [null, 'nulo'],
  ])('⛔ [negativa] %s NO es número de caja (%s)', (t) => {
    expect(esNumeroDeCaja(t)).toBe(false);
  });

  it('un número de caja también tiene forma de código: quien lo resuelva lo mira ANTES que a Kepler', () => {
    expect(pareceCodigoDeBarras('4000004716')).toBe(true);
    // Sus formas equivalentes no alcanzan a ningún código real (medido), pero el número se busca tal cual.
    expect(formasEquivalentes('4000004716')).toContain('4000004716');
  });
});
