import { describe, expect, it } from 'vitest';
import { cajasDeProductos, type FiltroVenta, type SucursalInfo } from './mkt-venta.logic';

/**
 * `[MKT.64]` Las cajas del producto que activa una promoción son TODA su venta (D4-b del anexo de MKT), con el
 * factor de caja de la ficha de CADA sucursal. Lo que no tiene factor no se convierte a ojo: se cuenta aparte.
 */
describe('[MKT.64] cajasDeProductos', () => {
  const sucursales = new Map<string, SucursalInfo>([
    ['01', { nombre: 'Padre Hidalgo', zona: 'LA PIEDAD' }],
    ['07', { nombre: 'Morelia Madero', zona: 'MORELIA' }],
  ]);
  const todo: FiltroVenta = { canal: null, sucursal: null, zona: null };
  const factor = new Map([['01|A', 10], ['07|A', 20]]);
  const ventas = [
    { canal: 'mostrador' as const, warehouse_code: '01', sku: 'A', qty: 100 },
    { canal: 'ruta' as const, warehouse_code: '07', sku: 'A', qty: 40 },
    { canal: 'mostrador' as const, warehouse_code: '07', sku: 'B', qty: 7 },
    { canal: 'mostrador' as const, warehouse_code: '01', sku: 'OTRO', qty: 999 },
  ];

  it('suma la venta de SUS productos, cada sucursal con su propio factor', () => {
    expect(cajasDeProductos(['A'], ventas, factor, todo, sucursales)).toEqual({ cajas: 12, unidades_sin_factor: 0, skus_sin_factor: [] });
  });

  it('lo que no tiene factor en la ficha se declara aparte, no entra a las cajas', () => {
    expect(cajasDeProductos(['A', 'B'], ventas, factor, todo, sucursales)).toEqual({ cajas: 12, unidades_sin_factor: 7, skus_sin_factor: ['B'] });
  });

  it('respeta el filtro del reporte (canal, sucursal, zona)', () => {
    expect(cajasDeProductos(['A'], ventas, factor, { ...todo, canal: 'ruta' }, sucursales)?.cajas).toBe(2);
    expect(cajasDeProductos(['A'], ventas, factor, { ...todo, zona: 'LA PIEDAD' }, sucursales)?.cajas).toBe(10);
  });

  it('sin producto identificado: null (sin dato), nunca cero', () => {
    expect(cajasDeProductos([], ventas, factor, todo, sucursales)).toBeNull();
  });
});
