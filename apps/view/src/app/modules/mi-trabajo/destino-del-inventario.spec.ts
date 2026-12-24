import { describe, expect, it } from 'vitest';
import { destinoDelInventario } from './destino-del-inventario';

/**
 * `[ICR.SEG.8]` A dónde entra la persona con trabajo vivo del inventario. El caso que la creó: con una sola puerta y 68
 * productos del seguimiento a su nombre, «Mi trabajo» la mandaba al conteo y nunca veía su lista.
 */
describe('destinoDelInventario', () => {
  const nada = { tarjeta: null, seguimiento: false };

  it('con el seguimiento a su nombre y nada más, entra a buscar y recontar', () => {
    expect(destinoDelInventario({ ...nada, seguimiento: true })).toEqual(['/almacen/inventory/seguimiento']);
  });

  it('sin nada vivo no decide: la auto-entrada usa su única puerta', () => {
    expect(destinoDelInventario(nada)).toBeNull();
  });

  // Qué puerta es la del folio (contar, recontar o el panel) lo prueba `tarjeta-del-inventario.spec.ts`.
  it('la tarjeta del folio vivo va antes que el seguimiento, que dura días', () => {
    expect(destinoDelInventario({ tarjeta: ['/almacen/inventory/recuento'], seguimiento: true })).toEqual(['/almacen/inventory/recuento']);
  });
});
