import { describe, expect, it } from 'vitest';
import { destinoDelInventario } from './destino-del-inventario';

/**
 * `[ICR.SEG.8]` A dónde entra la persona con trabajo vivo del inventario. El caso que la creó: con una sola puerta y 68
 * productos del seguimiento a su nombre, «Mi trabajo» la mandaba al conteo y nunca veía su lista.
 */
describe('destinoDelInventario', () => {
  const nada = { conteo: null, recuento: null, seguimiento: false };

  it('con el seguimiento a su nombre y nada más, entra a buscar y recontar', () => {
    expect(destinoDelInventario({ ...nada, seguimiento: true })).toEqual(['/almacen/inventory/seguimiento']);
  });

  it('sin nada vivo no decide: la auto-entrada usa su única puerta', () => {
    expect(destinoDelInventario(nada)).toBeNull();
  });

  it('un conteo vivo va antes que el seguimiento, que dura días', () => {
    expect(destinoDelInventario({ conteo: 'INV-1', recuento: null, seguimiento: true })).toEqual(['/almacen/inventory/count']);
  });

  it('el recuento del folio va antes que el seguimiento', () => {
    expect(destinoDelInventario({ conteo: null, recuento: { id: 'f1', recuenta: true }, seguimiento: true })).toEqual(['/almacen/inventory/recuento']);
    expect(destinoDelInventario({ conteo: null, recuento: { id: 'f1', recuenta: false }, seguimiento: true })).toEqual(['/almacen/inventory/sessions', 'f1', 'trece']);
  });
});
