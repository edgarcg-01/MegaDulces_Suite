import { cajasProductoTxt } from './mkt-reporte';

/** `[MKT.64]` Cómo se imprime la venta total del producto en el Reporte MKT: nunca un cero inventado. */
describe('[MKT.64] cajasProductoTxt', () => {
  it('cajas con un decimal', () => {
    expect(cajasProductoTxt({ productos_cajas: { cajas: 1234.56, unidades_sin_factor: 0, skus_sin_factor: [] } })).toBe('1,234.6');
  });
  it('lo que no tiene factor se dice al lado', () => {
    expect(cajasProductoTxt({ productos_cajas: { cajas: 12, unidades_sin_factor: 80, skus_sin_factor: ['B'] } })).toBe('12 + 80 u. sin factor');
  });
  it('sin producto identificado (o API vieja): «sin dato»', () => {
    expect(cajasProductoTxt({ productos_cajas: null })).toBe('sin dato');
    expect(cajasProductoTxt({})).toBe('sin dato');
  });
});
