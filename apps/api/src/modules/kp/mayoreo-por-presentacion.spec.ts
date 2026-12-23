import type { UnidadPrecioVerificador } from '@megadulces/contracts';
import { type FilaPresentacion, mayoreoPorPresentacion, palabraDeBase } from './mayoreo-por-presentacion';

/**
 * `[VAC.MAY.1]` El mayoreo del verificador, presentación por presentación, con la regla de la etiquetera.
 *
 * Los valores esperados salen de Kepler (prod, sólo lectura, 2026-12-23) y del testigo del dinero, no de
 * este código: el `70500` se cobró a su tramo de paquete, nunca al de la bolsa de 500 g multiplicado.
 * Lo que la vista decide (el nivel de mostrador, el veredicto) llega aquí como dato: el SQL de la vista lo
 * prueban `database/tests/test-newdb-label-mayoreo-nivel-publico.js` y `test-newdb-label-presentations.js`.
 */

const u = (unidad: string, precio: number, factor = 1): UnidadPrecioVerificador =>
  ({ u: unidad, precio_con_iva: precio, precio_sin_iva: precio, factor });
const fila = (unidad: string, precio: number | null, desde: number | null, veredicto = 'ok'): FilaPresentacion =>
  ({ unidad, mayoreo_precio: precio == null ? null : String(precio), mayoreo_desde: desde, mayoreo_veredicto: veredicto });

describe('[VAC.MAY.1] mayoreoPorPresentacion', () => {
  /**
   * El caso que se reportó en el mostrador: base de 500 g, paquete de 2 (1 kg) y caja de 20. La pantalla
   * ponía el precio del paquete en grande y, abajo, el mayoreo de la bolsa con la palabra «piezas»; el
   * tramo del paquete no salía. Kepler además trae un tramo de `KG`, una presentación que el producto
   * no tiene.
   */
  it('70500: cada presentación con SU tramo, el gramaje dice su peso y la presentación fantasma no sale', () => {
    const r = mayoreoPorPresentacion(
      [u('500', 84.48), u('PAQ', 156.42, 2), u('CJA', 1439.11, 20)],
      [
        fila('500', 78.84, 3), fila('PAQ', 138.9, 3), fila('CJA', 1414.08, 3),
        fila('KG', 145.16, 3, 'sin_arbitro'),
      ],
    );
    expect(r.mayoreo).toHaveLength(2);
    expect(r.mayoreo[0]).toMatchObject({
      etiqueta: 'pieza', unidad: '500', desde: 3, palabra: 'de 500 g', precio_con_iva: 78.84,
      unidad_monto: 'c/u', aplica_a: 'base', equivale_a: null,
    });
    expect(r.mayoreo[1]).toMatchObject({
      etiqueta: 'paquete', unidad: 'PAQ', desde: 3, palabra: 'paquetes', precio_con_iva: 138.9,
      unidad_monto: 'por paquete', aplica_a: 'paquete', ahorro_por_unidad: 17.52,
      // 3 paquetes × 2 bolsas × 500 g: se dice en peso, no «6 de 500 g»
      equivale_a: '3 kg',
    });
    expect(r.mayoreo_otras).toEqual([expect.objectContaining({
      etiqueta: 'caja', unidad: 'CJA', desde: 3, palabra: 'cajas', precio_con_iva: 1414.08,
      unidad_monto: 'por caja', aplica_a: 'paquete', equivale_a: '30 kg',
    })]);
    // KG no es una presentación del 70500 en kdii: su tramo no sale en ningún campo.
    expect([...r.mayoreo, ...r.mayoreo_otras].some((t) => t.unidad === 'KG')).toBe(false);
  });

  it('⛔ sólo el veredicto de la etiquetera publica: nivel de cliente, incoherente y sin mayoreo no salen', () => {
    for (const v of ['bajo_nivel_publico', 'incoherente', 'sin_mayoreo']) {
      const r = mayoreoPorPresentacion([u('PAQ', 26.01)], [fila('PAQ', 1.35, 3, v)]);
      expect(r.mayoreo).toEqual([]);
    }
    // control: el mismo producto con un tramo creíble y veredicto ok sí sale
    expect(mayoreoPorPresentacion([u('PAQ', 26.01)], [fila('PAQ', 24.5, 3)]).mayoreo).toHaveLength(1);
  });

  it('el paquete de factor 1 que la vista no arbitra se arbitra contra su precio de Kepler, con la misma banda', () => {
    // 95684: base PZA y un PAQ de factor 1 con precio propio; la vista lo deja `sin_arbitro`.
    const unidades = [u('PZA', 441.6), u('PAQ', 393.6, 1)];
    const dentro = mayoreoPorPresentacion(unidades, [fila('PAQ', 380, 3, 'sin_arbitro')]);
    expect(dentro.mayoreo).toEqual([expect.objectContaining({ etiqueta: 'paquete', unidad: 'PAQ', precio_con_iva: 380, equivale_a: null })]);
    // 0.40 del precio del paquete: debajo del piso de la banda (0.5), no se publica
    expect(mayoreoPorPresentacion(unidades, [fila('PAQ', 157, 3, 'sin_arbitro')]).mayoreo).toEqual([]);
    // sin precio de lista no hay contra qué arbitrar
    expect(mayoreoPorPresentacion([u('PZA', 441.6), u('PAQ', 0, 1)], [fila('PAQ', 380, 3, 'sin_arbitro')]).mayoreo).toEqual([]);
  });

  it('[VAC.PAQ.1] una presentación que Kepler no tiene no tiene mayoreo, aunque la escalera traiga tramo', () => {
    // 18016: pieza y caja en kdii; la escalera trae un PAQ.
    const r = mayoreoPorPresentacion([u('PZA', 145), u('CJA', 1500, 12)], [fila('PZA', 136, 3), fila('PAQ', 136.12, 3, 'sin_arbitro')]);
    expect(r.mayoreo.map((t) => t.unidad)).toEqual(['PZA']);
    expect(r.mayoreo_otras).toEqual([]);
  });

  it('con base KG la equivalencia se dice en kg; con base PZA, en piezas; con base PAQ, en paquetes', () => {
    const kg = mayoreoPorPresentacion([u('KG', 60), u('BTO', 1100, 20)], [fila('BTO', 1050, 2)]);
    expect(kg.mayoreo_otras[0]).toMatchObject({ etiqueta: 'bulto', palabra: 'bultos', unidad_monto: 'por bulto', equivale_a: '40 kg' });
    const pza = mayoreoPorPresentacion([u('PZA', 10), u('CJA', 450, 50)], [fila('CJA', 430, 2)]);
    expect(pza.mayoreo_otras[0].equivale_a).toBe('100 piezas');
    const paq = mayoreoPorPresentacion([u('PAQ', 20), u('CJA', 450, 24)], [fila('PAQ', 19, 3), fila('CJA', 430, 2)]);
    expect(paq.mayoreo.map((t) => [t.etiqueta, t.aplica_a])).toEqual([['paquete', 'base']]);
    expect(paq.mayoreo_otras[0].equivale_a).toBe('48 paquetes');
  });

  it('las guardas de [TDA.4]: umbral real > 1, más barato que su propio precio, realce desde 1 %', () => {
    const base = [u('PZA', 100)];
    expect(mayoreoPorPresentacion(base, [fila('PZA', 90, 1)]).mayoreo).toEqual([]);
    expect(mayoreoPorPresentacion(base, [fila('PZA', 90, null)]).mayoreo).toEqual([]);
    expect(mayoreoPorPresentacion(base, [fila('PZA', 100, 3)]).mayoreo).toEqual([]);
    expect(mayoreoPorPresentacion(base, [fila('PZA', null, 3)]).mayoreo).toEqual([]);
    const casiIgual = mayoreoPorPresentacion(base, [fila('PZA', 99.5, 3)]).mayoreo[0];
    expect(casiIgual.realza).toBe(false);
    const oferta = mayoreoPorPresentacion(base, [fila('PZA', 90, 3.7)]).mayoreo[0];
    expect(oferta).toMatchObject({ desde: 3, realza: true, descuento_pct: 10, ahorro_en_el_minimo: 30 });
  });

  it('sin presentaciones de Kepler o sin filas, no hay mayoreo (y no revienta)', () => {
    expect(mayoreoPorPresentacion([], [fila('PZA', 90, 3)])).toEqual({ mayoreo: [], mayoreo_otras: [] });
    expect(mayoreoPorPresentacion([u('PZA', 100)], [])).toEqual({ mayoreo: [], mayoreo_otras: [] });
  });

  it('palabraDeBase: la palabra con que se cuenta la unidad base', () => {
    expect(palabraDeBase('PZA')).toBe('piezas');
    expect(palabraDeBase('')).toBe('piezas');
    expect(palabraDeBase('SER')).toBe('piezas');
    expect(palabraDeBase('KG')).toBe('kg');
    expect(palabraDeBase('PAQ')).toBe('paquetes');
    expect(palabraDeBase('CJA')).toBe('cajas');
    expect(palabraDeBase('CUB')).toBe('cubetas');
    expect(palabraDeBase('BTO')).toBe('bultos');
    expect(palabraDeBase('500')).toBe('de 500 g');
    expect(palabraDeBase('250')).toBe('de 250 g');
  });
});
