import { esRellenoDeKepler } from './codigo-de-barras.contract';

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
