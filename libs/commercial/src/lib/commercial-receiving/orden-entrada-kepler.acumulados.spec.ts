import { acumuladosQueNoCuadran } from './orden-entrada-kepler.pasada';

/**
 * `[PQ.112.6]` La red de la sucursal medida sin reinicio (anexo R §3g): un producto cuyo acumulado de entradas ya no es la
 * suma de su kardex manda la OC a mano. Los valores salen de la medición: en la 01, acumulado = kardex en 407 de 407.
 */
describe('acumuladosQueNoCuadran', () => {
  it('acumulado igual a su kardex: cuadra, también con decimales de kilo', () => {
    expect(acumuladosQueNoCuadran([
      { sku: '59223', acumulado: 3048, kardex: 3048 },
      { sku: 'A2', acumulado: 12.5, kardex: 12.5000001 },
      { sku: 'NUEVO', acumulado: 0, kardex: 0 },
    ])).toEqual([]);
  });

  it('un reinicio deja el acumulado por debajo del kardex: ese producto, y sólo ése, no cuadra', () => {
    expect(acumuladosQueNoCuadran([
      { sku: '59223', acumulado: 3048, kardex: 3048 },
      { sku: '70462', acumulado: 80, kardex: 280 },
    ])).toEqual(['70462: sus entradas acumuladas no son la suma de su kardex']);
  });

  it('control negativo: una unidad de diferencia ya no cuadra', () => {
    expect(acumuladosQueNoCuadran([{ sku: 'X', acumulado: 3049, kardex: 3048 }])).toHaveLength(1);
  });

  it('sin ficha de costo (o con dos) no se escribe a ciegas', () => {
    expect(acumuladosQueNoCuadran([{ sku: 'X', acumulado: null, kardex: 0 }])).toEqual(['X: sin ficha de costo en Kepler']);
    expect(acumuladosQueNoCuadran([{ sku: 'Y', acumulado: Number.NaN, kardex: 0 }])).toHaveLength(1);
  });
});
